import { expect, test, type Page } from "@playwright/test";

test("refresher shows one step at a time", async ({ page }) => {
  await page.goto("/learn/");
  // Visible headings only: catches CSS that overrides hidden content.
  await expect(page.locator("h2:visible")).toHaveCount(1);
  await page.getByRole("button", { name: "4 Height" }).click();
  await expect(page.locator("h2:visible")).toHaveText(/GNSS gives h, maps want H/);
});

test("the home page is the checker, and old links to a refresher step go to Learn", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByLabel(/^(Or try a sample|Sample)$/)).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Site" });
  await expect(nav.getByRole("link", { name: "Checker" })).toHaveAttribute("aria-current", "page");
  await page.goto("/#height");
  await expect(page).toHaveURL(/\/learn\/#height$/);
  await expect(page.locator("h2:visible")).toHaveText(/GNSS gives h, maps want H/);
  await expect(nav.getByRole("link", { name: "Learn" })).toHaveAttribute("aria-current", "page");
  // The old address still opens the checker, which names the home page as the real one.
  await page.goto("/check/");
  await expect(nav.getByRole("link", { name: "Checker" })).toHaveAttribute("aria-current", "page");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/$/);
  expect(await page.locator('link[rel="canonical"]').getAttribute("href")).not.toMatch(/check/);
});

test("a wrong address gets a 404 page that leads back to the four parts", async ({ page }) => {
  const res = await page.goto("/no-such-page/");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Map" }).click();
  await expect(page).toHaveURL(/\/map\/$/);
  await expect(page.getByRole("heading", { name: "Map", level: 1 })).toBeVisible();
});

/** Requests that leave this site, apart from the street map's tiles, which are answered here and counted. */
async function watch(page: Page) {
  const seen = { tiles: [] as string[], other: [] as string[] };
  await page.route("https://tile.openstreetmap.org/**", (r) => {
    seen.tiles.push(r.request().url());
    return r.fulfill({ status: 204 });
  });
  page.on("request", (r) => {
    if (!/^(http:\/\/localhost:4319|data:|blob:|https:\/\/tile\.openstreetmap\.org\/)/.test(r.url())) seen.other.push(r.url());
  });
  return seen;
}

test("checker plots a sample and flags swapped columns", async ({ page }) => {
  const seen = await watch(page);
  await page.goto("/check/");
  await page.getByLabel(/^(Or try a sample|Sample)$/).selectOption({ label: "Northing and easting swapped" });
  await expect(page.getByRole("region", { name: "Report" }).getByText("R02")).toBeVisible();
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "test-results/checker-penzd.png", fullPage: true });
  // Privacy promise: the street map's tiles are the only thing asked of another server.
  expect(seen.other).toEqual([]);
});

test("the street map is on from the start; turned off, nothing leaves this site", async ({ page }) => {
  const seen = await watch(page);
  await page.goto("/check/");
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await expect.poll(() => seen.tiles.length).toBeGreaterThan(0);
  await expect(page.getByText("OpenStreetMap contributors")).toBeAttached();
  await page.getByRole("button", { name: "Map layers" }).click();
  await page.getByLabel(/Street map background/).uncheck();
  await page.waitForTimeout(800); // requests already on their way
  const before = seen.tiles.length;
  await page.getByLabel(/^(Or try a sample|Sample)$/).selectOption({ label: "Fully labelled file" });
  await page.waitForTimeout(1500); // the map zooms to the points: new tiles would be asked for here
  expect(seen.tiles.length).toBe(before);
  expect(seen.other).toEqual([]);
});

test("loads the geoid grid and checks h against H", async ({ page }) => {
  await page.goto("/check/");
  await page.getByLabel(/^(Or try a sample|Sample)$/).selectOption({ label: "Ellipsoidal and orthometric heights that disagree" });
  const report = page.getByRole("region", { name: "Report" });
  await expect(report.getByText(/doesn't match the geoid like the rest do \(line 5, 10\)/)).toBeVisible();
  await page.getByRole("tab", { name: "Label" }).click();
  await expect(page.getByRole("region", { name: "What if" }).getByText(/N = -21\.9\d m/)).toBeVisible();
});

test("downloads the checked file, which loads back clean", async ({ page }) => {
  const seen = await watch(page);
  await page.goto("/check/");
  await page.getByLabel(/^(Or try a sample|Sample)$/).selectOption({ label: "Label says MTM, values are UTM" });
  await page.getByRole("button", { name: "Use UTM zone 19N" }).click();
  await page.getByRole("tab", { name: "Download" }).click();
  const ex = page.getByRole("region", { name: "Export" });
  await ex.getByLabel("Convert coordinates to").selectOption({ label: "Geographic latitude and longitude" });
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download checked CSV" }).click()]);
  expect(download.suggestedFilename()).toBe("job-2041-mtm-checked.csv");
  const text = await (await import("node:fs/promises")).readFile((await download.path())!, "utf8");
  expect(text).toContain("Point,Latitude,Longitude,Orthometric height,Code");
  // Load it back in: the label comes from the comment lines and nothing is flagged.
  await page.getByRole("button", { name: "Rename the file" }).click();
  await page.getByLabel("File name").fill(download.suggestedFilename());
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Edit the text" }).click();
  await page.getByLabel("File contents").fill(text);
  await expect(page.getByRole("region", { name: "Report" }).getByText(/No problems found/)).toBeVisible();
  expect(seen.other).toEqual([]);
});
