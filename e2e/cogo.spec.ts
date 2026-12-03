import { expect, test, type Page } from "@playwright/test";

/**
 * Requests to anywhere but this site: COGO makes none. The checker's street map tiles are the one exception
 * some of these tests pass through; they are answered here so no test reaches the real tile server.
 */
function external(page: Page) {
  const seen: string[] = [];
  void page.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ status: 204 }));
  page.on("request", (r) => {
    if (!/^(http:\/\/localhost:4319|data:|blob:|https:\/\/tile\.openstreetmap\.org\/)/.test(r.url())) seen.push(r.url());
  });
  return seen;
}

test("the site nav leads to COGO; two pasted points give an inverse", async ({ page }) => {
  const seen = external(page);
  await page.goto("/");
  await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "COGO" }).click();
  await expect(page).toHaveURL(/\/cogo\/$/);
  await expect(page.getByRole("heading", { name: "COGO check", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Paste points" }).click();
  await page.getByLabel(/^Points to add/).fill("# Projection: UTM zone 19N\nPoint,Northing,Easting,Ellipsoidal height\nP1,5092702.100,682618.200,10\nP2,5092802.100,682718.200,12");
  await page.getByRole("button", { name: "Add these points" }).click();
  await page.getByRole("tab", { name: "Inverse" }).click();
  const inv = page.getByRole("tabpanel", { name: "Inverse" });
  await inv.getByLabel("From", { exact: true }).selectOption("P1");
  await inv.getByLabel("To", { exact: true }).selectOption("P2");
  const results = inv.getByRole("table", { name: "Inverse results" });
  await expect(results.getByRole("row", { name: /Grid distance/ })).toContainText("141.421 m");
  await expect(results.getByRole("row", { name: /Grid bearing/ })).toContainText("45°00′00.0″");
  await expect(results.getByRole("row", { name: /Ground distance/ })).toContainText(/141\.4\d\d m/);
  await expect(inv.getByText(/agree to 0\.\d\d mm/)).toBeVisible();
  expect(seen).toEqual([]);
});

test("the sample traverse closes, adjusts, and its CSV loads into the checker", async ({ page }) => {
  const seen = external(page);
  await page.goto("/cogo/");
  await page.getByLabel("Load a sample").selectOption("traverse");
  const tv = page.getByRole("tabpanel", { name: "Traverse" });
  await expect(tv.getByRole("status")).toContainText(/Precision 1 : 9\d,\d{3}/);
  await expect(tv.getByRole("status")).toContainText("Angular misclosure +3.2″, within the tolerance");
  await tv.getByRole("button", { name: /Balance the angles and adjust/ }).click();
  await expect(tv.getByRole("columnheader", { name: "Adjusted E" })).toBeVisible();
  await page.screenshot({ path: "test-results/cogo-traverse.png", fullPage: true });

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download CSV" }).click()]);
  const text = await (await import("node:fs/promises")).readFile((await download.path())!, "utf8");
  expect(text).toContain("# Note: check computation, not a survey record.");
  expect(text).toMatch(/^T1,7494658\.\d{3},2506937\.\d{3},,,yes$/m);

  await page.goto("/check/");
  await page.getByRole("button", { name: "Paste text" }).click();
  await page.getByLabel("File contents").fill(text);
  await expect(page.getByRole("region", { name: "Report" })).not.toContainText(/R0[1-3]|R12/);
  await page.getByRole("tab", { name: "Label" }).click();
  await expect(page.getByRole("row", { name: /Projection/ }).first()).toContainText("New Brunswick Stereographic");
  expect(seen).toEqual([]);
});

test("the ground-as-grid mistake closes once the label says ground", async ({ page }) => {
  await page.goto("/cogo/");
  await page.getByLabel("Load a sample").selectOption("ground-as-grid");
  const tv = page.getByRole("tabpanel", { name: "Traverse" });
  await expect(tv.getByRole("row", { name: /^Linear misclosure/ })).toContainText(/^Linear misclosure0\.[2-9]\d\d m/);
  await page.getByRole("button", { name: "Change distances" }).click();
  await page.getByLabel(/^Ground horizontal/).check();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(tv.getByRole("row", { name: /^Linear misclosure/ })).toContainText(/^Linear misclosure0\.03\d m/);
});

test("a curved lot gives its area, and the plot draws the curve", async ({ page }) => {
  await page.goto("/cogo/");
  await page.getByLabel("Load a sample").selectOption("curved-lot");
  const tv = page.getByRole("tabpanel", { name: "Traverse" });
  await expect(tv.getByRole("row", { name: /^Area/ })).toContainText(/1302\.\d\d m² on the grid/);
  await expect(page.locator(".localplot path.lp-line")).toHaveCount(1);
});

test("nearby station names fit the plot without covering another label or point", async ({ page }) => {
  await page.goto("/cogo/");
  await page.getByRole("button", { name: "Paste points" }).click();
  await page.getByLabel(/^Points to add/).fill([
    "Point,Northing,Easting",
    "Western monument,5000000,600000",
    "Eastern control monument,5000000,601000",
    "Nearby benchmark,5000001,601001",
    "Reference nail,5000002,601002",
  ].join("\n"));
  await page.getByRole("button", { name: "Add these points" }).click();
  const names = page.locator(".localplot .lp-name:visible");
  await expect(names).toHaveCount(4);
  const collisions = await names.evaluateAll((labels) => {
    const bounds = (node: Element) => (node as SVGGraphicsElement).getBoundingClientRect();
    const plot = bounds(labels[0].closest("svg")!);
    const boxes = labels.map(bounds);
    const points = [...labels[0].closest("svg")!.querySelectorAll(".lp-pt")].map(bounds);
    return boxes.filter((b, i) => b.left < plot.left || b.right > plot.right || b.top < plot.top || b.bottom > plot.bottom ||
      [...boxes.slice(i + 1), ...points].some((a) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)).length;
  });
  expect(collisions).toBe(0);
});

test("a failed transfer keeps the COGO job open and a retry sends its points", async ({ page }) => {
  external(page);
  await page.goto("/cogo/");
  await page.getByLabel("Load a sample").selectOption("traverse");
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage) {
        Storage.prototype.setItem = save;
        throw new DOMException("Storage full", "QuotaExceededError");
      }
      save.call(this, key, value);
    };
  });
  const open = page.getByRole("button", { name: "Open in map mode" });
  await open.click();
  // Next's route announcer is an alert too, so pick ours by its words.
  await expect(page.getByRole("alert").filter({ hasText: "couldn’t transfer these points" })).toBeVisible();
  await expect(page).toHaveURL(/\/cogo\/$/);
  await open.click();
  await expect(page).toHaveURL(/\/map\/$/);
  await expect(page.locator(".mm-item").first()).toBeVisible();
});

test("the checker opens its points in COGO", async ({ page }) => {
  await page.goto("/check/");
  await page.getByLabel(/^(Or try a sample|Sample)$/).selectOption({ label: "Northing and easting swapped" });
  await page.getByRole("tab", { name: "Download" }).click();
  const ex = page.getByRole("region", { name: "Export" });
  await expect(ex.getByRole("button", { name: "Open the points in COGO" })).toBeDisabled();
  await page.getByRole("button", { name: /^Swap/ }).first().click();
  await ex.getByRole("button", { name: "Open the points in COGO" }).click();
  await expect(page).toHaveURL(/\/cogo\/$/);
  await expect(page.getByRole("status").first()).toContainText(/\d+ points from the checker/);
  await expect(page.getByRole("tabpanel", { name: "Inverse" }).getByRole("table", { name: "Inverse results" })).toBeVisible();
});

test("the GNSS sample hands its ellipsoidal column to COGO", async ({ page }) => {
  await page.goto("/check/");
  await page.getByLabel(/^(Or try a sample|Sample)$/).selectOption("gnss-heights");
  await page.getByRole("tab", { name: "Download" }).click();
  await page.getByRole("button", { name: "Open the points in COGO" }).click();
  await expect(page).toHaveURL(/\/cogo\/$/);
  await expect(page.getByRole("row", { name: /^Heights Ellipsoidal/ })).toBeVisible();
  await expect(page.getByLabel("Point 1 height", { exact: true })).toHaveValue("-3.53");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("the traverse fits the screen and legs stack as cards", async ({ page }) => {
    await page.goto("/cogo/");
    await page.getByLabel("Load a sample").selectOption("traverse");
    await expect(page.getByLabel("Leg 1 direction")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.locator(".cogo-legs thead")).toBeHidden();
    const lastActions = page.getByRole("button", { name: /^Actions for leg/ }).last();
    const tableHeight = async () => (await page.locator(".cogo-legs").boundingBox())!.height;
    const before = await tableHeight();
    await lastActions.click();
    // The menu floats over the page: the table keeps its size, and the whole menu is on screen.
    expect(await tableHeight()).toBe(before);
    const menu = (await page.getByRole("menu", { name: /^Actions for leg/ }).boundingBox())!;
    expect(menu.x).toBeGreaterThanOrEqual(0);
    expect(menu.x + menu.width).toBeLessThanOrEqual(390);
    expect(menu.y).toBeGreaterThanOrEqual(0);
    expect(menu.y + menu.height).toBeLessThanOrEqual(844);
    await page.keyboard.press("Escape");
    await expect(lastActions).toBeFocused();
    await page.getByRole("button", { name: "Actions for leg 2" }).click();
    await page.getByRole("menuitem", { name: "Make it a curve" }).click();
    await expect(page.getByLabel("Radius")).toBeVisible();
    await page.screenshot({ path: "test-results/cogo-phone.png", fullPage: true });
  });
});
