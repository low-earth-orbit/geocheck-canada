import { expect, test, type Page } from "@playwright/test";

// Keyboard shortcuts, right-click menus and direct dragging. Tile and terrain requests are answered locally.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
async function quiet(page: Page) {
  for (const host of ["https://tile.openstreetmap.org/**", "https://maps-cartes.services.geo.ca/**"]) {
    await page.route(host, (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG, headers: { "access-control-allow-origin": "*" } }));
  }
  await page.route("https://canelevation-dem.s3.ca-central-1.amazonaws.com/**", (r) => r.fulfill({ status: 404 }));
}
const sample = (page: Page, label: string) => page.getByLabel(/^(Or try a sample|Sample)$/).selectOption({ label });
async function mapCentre(page: Page, dx = 0, dy = 0): Promise<[number, number]> {
  const c = (await page.locator("canvas.maplibregl-canvas").boundingBox())!;
  return [c.x + c.width / 2 + dx, c.y + c.height / 2 + dy];
}

const STORE = "geo.map.features.v1";

test.use({ viewport: { width: 1400, height: 1000 } });

test("the checker's shortcuts are the familiar ones: listed with ?, quiet while typing, and ? can be switched off", async ({ page }) => {
  await quiet(page);
  await page.goto("/check/");
  await expect(page.locator(".maplibregl-canvas")).toBeVisible(); // the page is live
  await page.keyboard.press("?");
  const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(help).toBeVisible();
  await expect(help.getByText("Open a file")).toBeVisible();
  await expect(help.getByText("Download the checked CSV")).toHaveCount(0); // nothing to download yet
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();

  await sample(page, "Label says MTM, values are UTM");
  const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  expect(download.suggestedFilename()).toBe("job-2041-mtm-checked.csv");

  // The arrow keys step through the points while the table has the focus; Esc goes back to all of them.
  const table = page.getByRole("region", { name: "Points" });
  const rows = table.getByRole("row");
  await table.getByRole("group", { name: "Rows of the file" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toHaveClass(/sel/);
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(2)).toHaveClass(/sel/);
  await page.keyboard.press("ArrowUp");
  await expect(rows.nth(1)).toHaveClass(/sel/);
  await page.keyboard.press("Escape");
  await expect(rows.nth(1)).not.toHaveClass(/sel/);

  // Typing in a field is never a shortcut.
  await page.getByRole("button", { name: "Edit the text" }).click();
  await page.getByLabel("File contents").focus();
  await page.keyboard.type("?");
  await expect(help).toBeHidden();

  // The one-character keys can be switched off, and the choice is remembered.
  await page.getByRole("button", { name: "Shortcuts" }).click();
  await help.getByRole("checkbox", { name: /Single-key shortcuts/ }).uncheck();
  await help.getByRole("button", { name: "Close" }).click();
  await page.locator(".sitebar").click({ position: { x: 600, y: 10 } });
  await page.keyboard.press("?");
  await expect(help).toBeHidden();
  await page.reload();
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await page.keyboard.press("?");
  await expect(help).toBeHidden();
});

test("Learn steps with the arrow keys; in map mode / goes to search and Esc leaves a drawing tool", async ({ page }) => {
  await quiet(page);
  await page.goto("/learn/");
  await expect(page.locator("h2:visible")).toHaveCount(1);
  await page.locator("h1").click(); // the page is live and the focus is on no control
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/#frame$/);
  await expect(page.getByRole("button", { name: "2 Frame" })).toHaveAttribute("aria-current", "step");
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(/#shape$/);

  await page.goto("/map/");
  await expect(page.locator(".mm-map[data-ready]")).toBeAttached({ timeout: 15000 });
  await expect(page.getByRole("button", { name: "Select", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Point", exact: true }).click();
  await page.locator(".mm-inspect h2").first().click(); // away from the toolbar
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Select", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("/");
  await expect(page.locator("#mm-find")).toBeFocused();
});

test("right-click on the checker's map offers actions for the point under the pointer", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await quiet(page);
  await page.goto("/check/");
  await sample(page, "Fully labelled file");
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await page.waitForTimeout(1200);

  // Open map: nothing under the pointer in the corner.
  const box = (await page.locator("canvas.maplibregl-canvas").boundingBox())!;
  await page.mouse.click(box.x + 30, box.y + box.height - 60, { button: "right" });
  const mapMenu = page.getByRole("menu", { name: "Map" });
  await expect(mapMenu.getByRole("menuitem", { name: "Zoom to points" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(mapMenu).toBeHidden();

  // Zoom to one point, which puts it at the middle of the map, then right-click it.
  await page.getByRole("button", { name: "Show line 4 on the map" }).click();
  await page.waitForTimeout(1200);
  await page.mouse.click(...(await mapCentre(page)), { button: "right" });
  const menu = page.getByRole("menu", { name: /^Point / });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Copy latitude, longitude" }).click();
  await expect(page.getByText(/^Copied latitude, longitude: 4\d\.\d{7}, -6\d\.\d{7}$/)).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^4\d\.\d{7}, -6\d\.\d{7}$/);

  // The button under the zoom buttons brings every point back into view.
  await expect(page.getByText("Showing 1 point")).toBeVisible();
  await page.getByRole("button", { name: "Zoom to points" }).click();
  await expect(page.getByText("Showing 1 point")).toBeHidden();
});

test("map mode opens on Canada; a right-click drops a pin, which can be dragged, zoomed to and deleted", async ({ page }) => {
  await quiet(page);
  await page.goto("/map/");
  await expect(page.locator(".mm-map[data-ready]")).toBeAttached({ timeout: 15000 });
  const view = async () => JSON.parse((await page.evaluate(() => localStorage.getItem("geo.map.view.v2"))) ?? "null") as { lon: number; lat: number; zoom: number } | null;
  await expect.poll(async () => (await view())?.zoom ?? 0).toBeGreaterThan(2.5); // the old, wider opening view was about 2.4 at this window size
  const v = (await view())!;
  expect(v.lat).toBeGreaterThan(52);
  expect(v.lat).toBeLessThan(63);
  expect(v.lon).toBeGreaterThan(-125);
  expect(v.lon).toBeLessThan(-96);

  const at = await mapCentre(page, 150, 0);
  await page.mouse.click(...at, { button: "right" });
  await page.getByRole("menu", { name: "Map" }).getByRole("menuitem", { name: "Drop a pin here" }).click();
  await expect(page.locator(".mm-item")).toHaveCount(1);
  const pin = async () => JSON.parse((await page.evaluate((k) => localStorage.getItem(k), STORE)) ?? "[]")[0].coords[0] as [number, number];
  const before = await pin();

  // A click on the pin shows it in the panel; pressing it and dragging moves it.
  await page.mouse.click(...at);
  await expect(page.locator(".mm-item.mm-selected")).toHaveCount(1);
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.mouse.move(at[0] + 40, at[1] + 30, { steps: 6 });
  await page.keyboard.press("Escape");
  await page.mouse.move(at[0] + 80, at[1] + 60);
  await page.mouse.up();
  expect(await pin()).toEqual(before);
  await expect(page.locator(".mm-item.mm-selected")).toHaveCount(1);

  // The next drag starts normally and commits on release.
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.mouse.move(at[0] + 120, at[1] + 90, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await pin())[0]).toBeGreaterThan(before[0] + 1); // east by some degrees at this zoom
  expect((await pin())[1]).toBeLessThan(before[1] - 0.5); // and south

  // Zoom to what is drawn: from all of Canada down to the one pin, in the middle of the map (the panel is docked beside it).
  await page.getByRole("button", { name: "Zoom to pins, lines and areas" }).click();
  await expect.poll(async () => (await view())?.zoom ?? 0).toBeGreaterThan(14);
  await page.waitForTimeout(700);
  const c = (await page.locator("canvas.maplibregl-canvas").boundingBox())!;
  const pinAt: [number, number] = [c.x + c.width / 2, c.y + c.height / 2];
  await page.mouse.click(...pinAt, { button: "right" });
  const menu = page.getByRole("menu", { name: /^Pin / });
  await menu.getByRole("menuitem", { name: /^Delete pin / }).click();
  await expect(page.locator(".mm-item")).toHaveCount(0);
});

test("the header switches between light and dark, and the choice is kept", async ({ page }) => {
  await quiet(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/check/");
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await ground();
  await page.getByRole("button", { name: "Dark mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await ground()).not.toBe(light);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Light mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await ground()).toBe(light);
});

test("the arrow keys nudge the selected pin, Shift takes bigger steps, Esc lets go, and the list of shortcuts says so", async ({ page }) => {
  await quiet(page);
  await page.goto("/map/#v=-66.6431,45.9636,15");
  await expect(page.locator(".mm-map[data-ready]")).toBeAttached({ timeout: 15000 });
  const pin = async () => (JSON.parse((await page.evaluate((k) => localStorage.getItem(k), STORE)) ?? "[]")[0]?.coords[0] ?? null) as [number, number] | null;
  await page.getByRole("button", { name: "Point", exact: true }).click();
  await page.mouse.click(...(await mapCentre(page, 60, -40)));
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.mouse.click(...(await mapCentre(page, 60, -40)));
  await expect(page.locator(".mm-item.mm-selected")).toHaveCount(1);
  const start = (await pin())!;
  const mapView = () => page.evaluate(() => localStorage.getItem("geo.map.view.v2"));
  const viewBefore = await mapView();

  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await pin())![0]).toBeGreaterThan(start[0]);
  const one = (await pin())![0] - start[0];
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(async () => ((await pin())![0] - start[0]) / one).toBeGreaterThan(10.5);
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => (await pin())![1]).toBeGreaterThan(start[1]);
  // The map itself stayed where it was.
  expect(await mapView()).toBe(viewBefore);

  await page.keyboard.press("?");
  const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(help.getByText(/Nudge the selected pin/)).toBeVisible();
  await expect(help.getByText(/Hold while dragging or drawing to snap/)).toBeVisible();
  await expect(help.getByRole("heading", { name: "Mouse" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();

  await page.keyboard.press("Escape");
  await expect(page.locator(".mm-item.mm-selected")).toHaveCount(0);
  const kept = (await pin())!;
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(300);
  expect(await pin()).toEqual(kept);
});
