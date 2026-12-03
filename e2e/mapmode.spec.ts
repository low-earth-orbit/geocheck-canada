import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { writeArrayBuffer } from "geotiff";
import proj4 from "proj4";

// Map mode talks to OpenStreetMap's tile server and three NRCan services. Every test answers them locally so it never
// hits the real servers: base map tiles, the MRDEM elevation model (a small GeoTIFF served with range requests), and the geolocator.

const ATLAS_LAMBERT = "+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs";
const FREDERICTON = [-66.6431, 45.9636];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

/** A flat 6 km square of terrain around Fredericton, in EPSG:3979 like MRDEM. */
function demTiff(height: number): Buffer {
  const N = 200, RES = 30;
  const [cx, cy] = proj4("+proj=longlat +ellps=GRS80", ATLAS_LAMBERT, FREDERICTON);
  const origin = [Math.round(cx) - (N / 2) * RES, Math.round(cy) + (N / 2) * RES];
  const buf = writeArrayBuffer(new Float32Array(N * N).fill(height), {
    width: N, height: N, ModelPixelScale: [RES, RES, 0], ModelTiepoint: [0, 0, 0, origin[0], origin[1], 0],
    ProjectedCSTypeGeoKey: 3979, GDAL_NODATA: "-32767",
  } as never);
  return Buffer.from(buf);
}

async function mockNrcan(page: Page) {
  const seen = { tiles: 0, dem: 0, places: [] as string[], other: [] as string[], problems: [] as string[] };
  // Features terra-draw refused to draw, and uncaught errors, fail the test at the end.
  page.on("console", (m) => { if (m.text().startsWith("Map: features not drawn")) seen.problems.push(m.text()); });
  page.on("pageerror", (e) => seen.problems.push(e.message));
  const tiffs = { dtm: demTiff(12.5), dsm: demTiff(20) };
  // Base map tiles: OpenStreetMap by default, NRCan's Canada Base Map when chosen.
  for (const host of ["https://tile.openstreetmap.org/**", "https://maps-cartes.services.geo.ca/**"]) {
    await page.route(host, (r) => {
      seen.tiles++;
      return r.fulfill({ status: 200, contentType: "image/png", body: PNG, headers: { "access-control-allow-origin": "*" } });
    });
  }
  await page.route("https://canelevation-dem.s3.ca-central-1.amazonaws.com/**", (r) => {
    seen.dem++;
    const body = r.request().url().includes("dsm") ? tiffs.dsm : tiffs.dtm;
    const m = /bytes=(\d+)-(\d+)/.exec(r.request().headers()["range"] ?? "");
    const headers = { "access-control-allow-origin": "*", "accept-ranges": "bytes" };
    if (!m) return r.fulfill({ status: 200, body, headers });
    const a = Number(m[1]), b = Math.min(Number(m[2]), body.length - 1);
    return r.fulfill({ status: 206, body: body.subarray(a, b + 1), headers: { ...headers, "content-range": `bytes ${a}-${b}/${body.length}` } });
  });
  await page.route("https://geolocator.api.geo.ca/**", (r) => {
    seen.places.push(r.request().url());
    return r.fulfill({
      status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify([{ title: "Moncton", geometry: { type: "Point", coordinates: [-64.8032, 46.1253] } }]),
    });
  });
  page.on("request", (r) => {
    const u = r.url();
    if (!/^(http:\/\/localhost:4319|data:|blob:|https:\/\/(tile\.openstreetmap\.org|maps-cartes\.services\.geo\.ca|canelevation-dem\.s3|geolocator\.api\.geo\.ca))/.test(u)) seen.other.push(u);
  });
  return seen;
}

test.use({ viewport: { width: 1400, height: 1000 } });

async function mapReady(page: Page) {
  await expect(page.locator(".mm-map[data-ready]")).toBeAttached({ timeout: 15000 });
}

async function mapPoint(page: Page, dx = 0, dy = 0): Promise<[number, number]> {
  const c = (await page.locator("canvas.maplibregl-canvas").boundingBox())!;
  return [c.x + c.width / 2 + dx, c.y + c.height / 2 + dy];
}

/** Select only selects: a point is read from the right-click menu. */
async function readPoint(page: Page, dx = 0, dy = 0) {
  await page.mouse.click(...(await mapPoint(page, dx, dy)), { button: "right" });
  await page.getByRole("menu", { name: "Map" }).getByRole("menuitem", { name: "Read this point" }).click();
}

test("Outlines only keeps map picks and saved pins local across reloads", async ({ page }) => {
  const seen = await mockNrcan(page);
  await page.goto(`/map/#v=${FREDERICTON.join(",")},15`);
  await mapReady(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("Outlines only (no requests)").check();
  await page.keyboard.press("Escape");
  await readPoint(page);
  await expect(page.getByText(/terrain lookups are off in Outlines only/)).toBeVisible();
  await page.getByRole("button", { name: "Pin this point" }).click();
  expect(seen.dem).toBe(0);
  const tiles = seen.tiles;
  await page.reload();
  await mapReady(page);
  await expect(page.locator(".mm-item")).toHaveCount(1);
  expect(seen.tiles).toBe(tiles);
  expect(seen.dem).toBe(0);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("OpenStreetMap", { exact: true }).check();
  await expect.poll(() => seen.dem).toBeGreaterThan(0);
});

test("map mode reads a clicked point, pins it and exports a file the checker reads", async ({ page }) => {
  const seen = await mockNrcan(page);
  await page.goto(`/map/#v=${FREDERICTON.join(",")},15`);
  await mapReady(page);
  // A left click on empty map reads nothing: Select only selects.
  await page.mouse.click(...(await mapPoint(page)));
  await expect(page.getByRole("region", { name: "Point" }).getByRole("heading", { name: "Picked point" })).toHaveCount(0);
  await readPoint(page);

  const point = page.getByRole("region", { name: "Point" });
  await expect(point.getByText("UTM zone 19N, NAD83(CSRS)")).toBeVisible();
  await expect(point.getByText("45°57′49.0″ N")).toBeVisible();
  const row = (re: RegExp) => expect(point.getByRole("row").filter({ hasText: re })).toBeVisible();
  await row(/^H\s*12\.5 m\s*Orthometric, CGVD2013; terrain model/); // from the mocked MRDEM tile
  await row(/^N\s*[-−]21\.9\d m\s*Geoid height/); // from the bundled geoid grid
  await row(/^h\s*[-−]9\.4 m\s*Ellipsoidal/); // h = H + N
  // Base map and heights live in the Settings pop-up; Esc closes it and returns focus.
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("Surface: trees, buildings (DSM)").check();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("group", { name: "Map settings" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Settings" })).toBeFocused();
  await row(/^H\s*20\.0 m\s*Orthometric, CGVD2013; surface model/);

  await point.getByRole("button", { name: "Pin this point" }).click();
  await page.getByRole("button", { name: "Line", exact: true }).click();
  for (const d of [[-150, 60], [0, 90], [120, 20]]) await page.mouse.click(...(await mapPoint(page, d[0], d[1])));
  await page.keyboard.press("Enter");
  await expect(page.locator(".mm-item")).toHaveCount(2);
  await expect(page.getByText(/Length: [\d.]+ m on the ellipsoid, [\d.]+ m on the grid, [\d.]+ m at ground level/)).toBeVisible();

  const ex = page.getByRole("region", { name: "Export" });
  const [download] = await Promise.all([page.waitForEvent("download"), ex.getByRole("button", { name: "CSV", exact: true }).click()]);
  const text = await readFile((await download.path())!, "utf8");
  expect(text).toContain("# Projection: UTM zone 19N");
  expect(text).toContain("Point,Northing,Easting,Orthometric height,Ellipsoidal height,Code");
  expect(text).toMatch(/^P1,509\d{4}\.\d,68\d{4}\.\d,20\.0,-1\.9,$/m);
  expect(text).toMatch(/^L1\.3,/m);

  // The checker reads the label from the comments and finds nothing misplaced.
  await page.goto("/check/");
  await page.getByRole("button", { name: "Paste text" }).click();
  await page.getByLabel("File contents").fill(text);
  await page.getByRole("button", { name: "Name the file" }).click();
  await page.getByLabel("File name").fill(download.suggestedFilename());
  const report = page.getByRole("region", { name: "Report" });
  await expect(report.getByText("R08")).toBeVisible(); // epoch honestly unknown
  for (const r of ["R01", "R02", "R03", "R04", "R05", "R11", "R12", "R13"]) await expect(report.getByText(r, { exact: true })).toHaveCount(0);

  expect(seen.tiles).toBeGreaterThan(0);
  expect(seen.dem).toBeGreaterThan(0);
  expect(seen.places).toEqual([]);
  expect(seen.other).toEqual([]);
  expect(seen.problems).toEqual([]);
});

test("the keyboard can read the point at the map centre", async ({ page }) => {
  await mockNrcan(page);
  await page.goto(`/map/#v=${FREDERICTON.join(",")},15`);
  await mapReady(page);
  await page.locator("canvas.maplibregl-canvas").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Point" }).getByText("45°57′49.0″ N", { exact: false })).toBeVisible();
});

test("the map fills the window; the details panel hides, stays hidden after a reload, and comes back", async ({ page }) => {
  await mockNrcan(page);
  await page.goto(`/map/#v=${FREDERICTON.join(",")},15`);
  await mapReady(page);
  // Three parts: the list on the left, the details on the right, the map between them with its tools floating on it.
  const win = page.viewportSize()!;
  const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
  const canvas = await box("canvas.maplibregl-canvas"), side = await box(".mm-side"), inspect = await box(".mm-inspect"), dock = await box(".mm-dock");
  expect(Math.abs(canvas.x - (side.x + side.width))).toBeLessThanOrEqual(1);
  expect(Math.abs(canvas.x + canvas.width - inspect.x)).toBeLessThanOrEqual(1);
  // No footer on the tool pages: the map runs to the bottom of the window.
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
  expect(Math.abs(canvas.y + canvas.height - win.height)).toBeLessThanOrEqual(1);
  // The tools sit at the bottom of the map, in its middle, with the hint above them.
  expect(Math.abs(dock.x + dock.width / 2 - (canvas.x + canvas.width / 2))).toBeLessThanOrEqual(1);
  expect(dock.y + dock.height).toBeLessThan(canvas.y + canvas.height);
  expect((await box(".mm-hint")).y).toBeLessThan(dock.y);

  const panel = page.getByRole("complementary", { name: "Details" });
  await expect(panel).toBeVisible();
  await expect(page.locator(".mm-side #mm-find")).toBeVisible();
  await page.getByRole("button", { name: "Hide details" }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole("button", { name: "Show details" })).toBeFocused();
  // Hidden, both panels give their room to the map, and the tools stay in its middle.
  await expect.poll(async () => (await box("canvas.maplibregl-canvas")).width).toBeGreaterThanOrEqual(win.width - 1);
  expect(Math.abs((await box(".mm-dock")).x + dock.width / 2 - win.width / 2)).toBeLessThanOrEqual(1);
  await page.reload();
  await mapReady(page);
  await expect(panel).toBeHidden();
  await page.getByRole("button", { name: "Show details" }).click();
  await expect(panel).toBeVisible();
});

test("Select drags a corner; the right-click menu adds and removes corners and deletes; Ctrl+Z undoes", async ({ page }) => {
  const seen = await mockNrcan(page);
  await page.goto(`/map/#v=${FREDERICTON.join(",")},15`);
  await mapReady(page);
  await page.getByRole("button", { name: "Area", exact: true }).click();
  // Kept above the map's centre: the bottom of the map is below the fold.
  for (const d of [[-150, -160], [100, -160], [100, 40], [-150, 40]]) await page.mouse.click(...(await mapPoint(page, d[0], d[1])));
  await page.keyboard.press("Enter");
  const rows = page.locator(".mm-seg tbody tr");
  await expect(rows).toHaveCount(4);
  const corners = async () => JSON.parse((await page.evaluate(() => localStorage.getItem("geo.map.features.v1"))) ?? "[]")[0]?.coords as [number, number][] | undefined;

  await page.getByRole("button", { name: "Select", exact: true }).click();
  // A click inside the area lets go of the selection and reads nothing; the area itself is not selected or moved.
  await page.mouse.click(...(await mapPoint(page, -20, -60)));
  await expect(page.locator(".mm-item.mm-selected")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Point" }).getByRole("heading", { name: "Picked point" })).toHaveCount(0);
  const before = (await corners())!;

  // Press a corner and drag it: only that corner moves.
  const [cx, cy] = await mapPoint(page, 100, 40);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 30, cy + 20, { steps: 4 });
  await page.mouse.move(cx + 60, cy + 40, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await corners())![2][0]).toBeGreaterThan(before[2][0]);
  const after = (await corners())!;
  expect(after[0]).toEqual(before[0]);
  expect(after[1]).toEqual(before[1]);
  expect(after[3]).toEqual(before[3]);
  await expect(page.getByText(/^Moved a corner of area A1\. Undo with /)).toBeVisible();

  await page.mouse.click(cx + 60, cy + 40, { button: "right" });
  await page.getByRole("menu", { name: "Corner of area A1" }).getByRole("menuitem", { name: "Remove this corner" }).click();
  await expect(rows).toHaveCount(3);
  await page.mouse.click(...(await mapPoint(page, -25, -160)), { button: "right" }); // on the top edge
  await page.getByRole("menu", { name: "Area A1" }).getByRole("menuitem", { name: "Add a corner here" }).click();
  await expect(rows).toHaveCount(4);

  await page.mouse.click(...(await mapPoint(page, -25, -160)), { button: "right" });
  await page.getByRole("menu", { name: "Corner of area A1" }).getByRole("menuitem", { name: "Delete area A1" }).click();
  await expect(page.locator(".mm-item")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".mm-item")).toHaveCount(1);
  await expect(rows).toHaveCount(4);
  await page.keyboard.press("Control+z"); // the added corner
  await expect(rows).toHaveCount(3);

  await page.mouse.click(...(await mapPoint(page, -150, -160)), { button: "right" });
  await page.getByRole("menu", { name: "Corner of area A1" }).getByRole("menuitem", { name: "Delete area A1" }).click();
  await expect(page.locator(".mm-item")).toHaveCount(0);
  await page.reload();
  await mapReady(page);
  await expect(page.locator(".mm-item")).toHaveCount(0);
  expect(seen.problems).toEqual([]);
});

test("a shared link brings its pins; place search asks NRCan only when used", async ({ page }) => {
  const seen = await mockNrcan(page);
  await page.goto(`/map/#v=${FREDERICTON.join(",")},14&p=auto-mtm&pins=-66.64,45.96,BM1,CTRL`);
  await mapReady(page);
  await expect(page.locator(".mm-item")).toHaveCount(1);
  await expect(page.locator(".mm-item-name")).toHaveText("BM1");
  await expect(page.locator(".mm-item-code")).toHaveText("CTRL");
  await expect(page.getByLabel("Coordinates in")).toHaveValue("auto-mtm");

  const find = page.getByLabel("Go to coordinates or a place");
  await find.fill("681234.5 5091234.1 UTM 19");
  await page.getByRole("button", { name: "Go", exact: true }).click();
  await expect(page.getByRole("region", { name: "Point" }).getByText("MTM zone 6, NAD83(CSRS)")).toBeVisible();
  expect(seen.places).toEqual([]);

  await find.fill("Moncton");
  await page.getByRole("button", { name: "Go", exact: true }).click();
  await expect(page.getByText("Those aren't coordinates, so nothing was read here.")).toBeVisible();
  expect(seen.places).toEqual([]);
  await page.getByRole("button", { name: "Search places (sends “Moncton” to NRCan)" }).click();
  await expect(page.getByRole("region", { name: "Point" }).getByText("46°07′31.1″ N")).toBeVisible();
  expect(seen.places).toEqual(["https://geolocator.api.geo.ca/geolocation/en/locate?q=Moncton"]);
  expect(seen.other).toEqual([]);
});

test("the checker opens its points in map mode", async ({ page }) => {
  const seen = await mockNrcan(page);
  await page.goto("/check/");
  await page.getByLabel(/^(Or try a sample|Sample)$/).selectOption({ label: "Northing and easting swapped" });
  await page.getByRole("tab", { name: "Download" }).click();
  const ex = page.getByRole("region", { name: "Export" });
  await expect(ex.getByRole("button", { name: "Open the points in map mode" })).toBeDisabled();
  await page.getByRole("button", { name: /^Swap/ }).first().click();
  await ex.getByRole("button", { name: "Open the points in map mode" }).click();
  await expect(page).toHaveURL(/\/map\/$/);
  await expect(page.locator(".mm-item").first()).toBeVisible();
  expect(await page.locator(".mm-item").count()).toBeGreaterThan(3);
  await mapReady(page);
  await page.waitForTimeout(300);
  expect(seen.problems).toEqual([]); // converted coordinates are drawn, not refused
  await expect(page.locator(".map-label").first()).toHaveText(/^\S+ \S+$/); // name and code on the map
  expect(await page.locator(".map-label").count()).toBe(await page.locator(".mm-item").count());
  await page.screenshot({ path: "test-results/mapmode-import.png" });
});

test("Delete takes back the last corner or pin while drawing; a selected line is marked on the map; Shift snaps a dragged pin", async ({ page }) => {
  await mockNrcan(page);
  await page.goto(`/map/#v=${FREDERICTON.join(",")},15`);
  await mapReady(page);
  type Stored = { kind: string; coords: [number, number][] };
  const stored = async () => JSON.parse((await page.evaluate(() => localStorage.getItem("geo.map.features.v1"))) ?? "[]") as Stored[];
  const click = async (dx: number, dy: number) => page.mouse.click(...(await mapPoint(page, dx, dy)));

  // A line of four corners loses its last two, one with Delete and one with a Mac's delete key (Backspace).
  await page.getByRole("button", { name: "Line", exact: true }).click();
  for (const d of [[-200, -100], [-100, -100], [0, -100], [100, -100]]) await click(d[0], d[1]);
  await page.keyboard.press("Delete");
  await expect(page.getByText("Removed the last corner.")).toBeVisible();
  await page.keyboard.press("Backspace");
  await page.mouse.move(...(await mapPoint(page, -50, -60)));
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await stored()).map((f) => `${f.kind} ${f.coords.length}`)).toEqual(["line 2"]);
  // With only one corner down, Delete takes the whole start back, and once more does nothing.
  await click(150, 150);
  await page.keyboard.press("Delete");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Enter");

  // Point: Delete takes back the pins just dropped, newest first, and stops there.
  await page.getByRole("button", { name: "Point", exact: true }).click();
  await click(-200, 100);
  await click(-100, 100);
  await expect(page.locator(".mm-item")).toHaveCount(3);
  await page.keyboard.press("Delete");
  await expect(page.locator(".mm-item")).toHaveCount(2);
  await page.keyboard.press("Delete");
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await stored()).map((f) => f.kind)).toEqual(["line"]);

  // Select: a click on the line selects it, in the list and on the map.
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await click(-150, -100);
  await expect(page.locator(".mm-item.mm-selected")).toHaveCount(1);
  await expect(page.locator(".map-label-sel")).toHaveText("L1");

  // A pin dragged close to the line's end with Shift held lands exactly on it; without Shift it stays where it is let go.
  await page.getByRole("button", { name: "Point", exact: true }).click();
  await click(-100, 60);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  const drag = async (from: [number, number], to: [number, number]) => {
    const [fx, fy] = await mapPoint(page, ...from), [tx, ty] = await mapPoint(page, ...to);
    await page.mouse.move(fx, fy);
    await page.mouse.down();
    await page.mouse.move((fx + tx) / 2, (fy + ty) / 2, { steps: 4 });
    await page.mouse.move(tx, ty, { steps: 4 });
    await page.mouse.up();
  };
  await drag([-100, 60], [-92, -94]);
  const loose = await stored();
  expect(loose[1].coords[0]).not.toEqual(loose[0].coords[1]);
  await page.keyboard.down("Shift");
  await drag([-92, -94], [-108, -92]);
  await page.keyboard.up("Shift");
  await expect.poll(async () => (await stored())[1].coords[0]).toEqual(loose[0].coords[1]);

  // A line can snap to its own corners: with Shift, the fourth click lands on the first corner and closes the line.
  await page.getByRole("button", { name: "Line", exact: true }).click();
  for (const d of [[150, 150], [300, 150], [300, 300]]) await click(d[0], d[1]);
  await page.keyboard.down("Shift");
  await page.mouse.move(...(await mapPoint(page, 200, 200)));
  await click(158, 156);
  await page.keyboard.up("Shift");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await stored()).length).toBe(3);
  const closed = (await stored())[2];
  expect(closed.coords).toHaveLength(4);
  expect(closed.coords[3]).toEqual(closed.coords[0]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("a tap only selects; press and hold drops a pin and shows it in the bottom sheet", async ({ page }) => {
    const seen = await mockNrcan(page);
    await page.goto(`/map/#v=${FREDERICTON.join(",")},15`);
    await mapReady(page);
    await expect(page.getByText("Tap a pin, line or area to select it. Drag a pin or a corner to move it. Press and hold to drop a pin.")).toBeVisible();
    // The settings fold away on a phone.
    await expect(page.getByLabel("Coordinates in")).toBeHidden();
    await page.getByRole("button", { name: "Settings" }).tap();
    await expect(page.getByLabel("Coordinates in")).toBeVisible();
    await page.getByRole("button", { name: "Settings" }).tap();

    const [x, y] = await mapPoint(page, 0, -60); // inside the map strip between the toolbar and the sheet
    await page.touchscreen.tap(x, y);
    const sheet = page.getByRole("complementary", { name: "Details" });
    await expect(sheet.getByRole("heading", { name: "Picked point" })).toHaveCount(0);

    // Press and hold, through the browser's own touch events.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x + 40, y: y + 40 }] });
    await page.waitForTimeout(800);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(sheet.getByRole("heading", { name: "Pin P1" })).toBeVisible();
    await expect(sheet.getByText("UTM zone 19N, NAD83(CSRS)")).toBeVisible();

    // The handle steps peek, half, full.
    await sheet.getByRole("button", { name: /^More/ }).tap();
    await sheet.getByRole("button", { name: /^More/ }).tap();
    await expect(sheet.locator(".mm-item")).toHaveCount(1);
    await expect(sheet.getByRole("button", { name: "Show the map" })).toBeVisible();
    expect(seen.problems).toEqual([]);
    await page.screenshot({ path: "test-results/mapmode-phone.png" });
  });
});

test.describe("the phone sheet", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("dragging the handle moves the sheet to the nearest height, and it is remembered", async ({ page }) => {
    await mockNrcan(page);
    await page.goto(`/map/#v=${FREDERICTON.join(",")},15`);
    await mapReady(page);
    const sheet = page.getByRole("complementary", { name: "Details" });
    const height = async () => (await sheet.boundingBox())!.height;
    expect(Math.round(await height())).toBe(150); // peek
    const grab = (await sheet.getByRole("button", { name: /^More/ }).boundingBox())!;
    const x = grab.x + grab.width / 2, y = grab.y + grab.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 120, { steps: 5 });
    await page.mouse.move(x, y - 250, { steps: 5 });
    await page.mouse.up();
    await expect.poll(height).toBeGreaterThan(300); // half is about 46% of the map
    expect(await height()).toBeLessThan(450);
    await page.reload();
    await mapReady(page);
    await expect.poll(height).toBeGreaterThan(300);
  });
});

test.describe("the phone search", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the results are not clipped by the top card, and the toolbar comes before the map in the tab order", async ({ page }) => {
    await mockNrcan(page);
    await page.goto(`/map/#v=${FREDERICTON.join(",")},15`);
    await mapReady(page);
    await page.getByRole("searchbox").fill("Moncton");
    await page.getByRole("button", { name: "Go", exact: true }).tap();
    const btn = page.getByRole("button", { name: /^Search places/ });
    await expect(btn).toBeVisible();
    const box = (await btn.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    // Tab order: the tools come before the map canvas.
    const order = await page.evaluate(() => {
      const bar = document.querySelector(".mm-bar")!, canvas = document.querySelector("canvas.maplibregl-canvas")!;
      return !!(bar.compareDocumentPosition(canvas) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(order).toBe(true);
  });
});

test.describe("with the device's location", () => {
  test.use({ geolocation: { latitude: 45.9636, longitude: -66.6431, accuracy: 25 }, permissions: ["geolocation"] });

  test("My location reads the device position, and a pin keeps its accuracy", async ({ page, context }) => {
    const seen = await mockNrcan(page);
    await page.goto("/map/");
    await mapReady(page);
    await page.getByRole("button", { name: "My location" }).click();
    const point = page.getByRole("region", { name: "Point" });
    await expect(point.getByText(/about ±25 m as the device reports it/)).toBeVisible();
    await expect(point.getByText("45°57′49.0″ N", { exact: false })).toBeVisible();
    await point.getByRole("button", { name: "Pin this point" }).click();
    await expect(point.getByRole("heading", { name: "Pin P1" })).toBeVisible();
    await expect(point.getByText(/about ±25 m/)).toBeVisible();

    const ex = page.getByRole("region", { name: "Export" });
    const [download] = await Promise.all([page.waitForEvent("download"), ex.getByRole("button", { name: "GeoJSON" }).click()]);
    const gj = JSON.parse(await readFile((await download.path())!, "utf8"));
    expect(gj.features[0].properties.device_accuracy_m).toBe(25);

    // Follow keeps the picked point on the device until the map is dragged. (The device "moves"
    // first: Chrome's emulation doesn't reliably push a later change to a running watch.)
    await context.setGeolocation({ latitude: 46.1253, longitude: -64.8032, accuracy: 10 });
    await page.getByRole("button", { name: "Follow" }).click();
    await expect(page.getByRole("button", { name: "Follow" })).toHaveAttribute("aria-pressed", "true");
    await expect(point.getByText("46°07′31.1″ N", { exact: false })).toBeVisible();
    await expect(page.getByText(/About ±10 m/)).toBeVisible();
    const [x, y] = await mapPoint(page, -160, -140); // on open map, clear of the pin near the middle
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 120, y + 60, { steps: 6 });
    await page.mouse.up();
    await expect(page.getByRole("button", { name: "Follow" })).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByText(/Stopped following/)).toBeVisible();
    expect(seen.problems).toEqual([]);
  });
});
