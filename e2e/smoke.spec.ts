import { expect, test } from "@playwright/test";

test("refresher shows one step at a time", async ({ page }) => {
  await page.goto("/");
  // Visible headings only: catches CSS that overrides hidden content.
  await expect(page.locator("h2:visible")).toHaveCount(1);
  await page.getByRole("button", { name: "4 Height" }).click();
  await expect(page.locator("h2:visible")).toHaveText(/GNSS gives h, maps want H/);
});

test("a wrong address gets a 404 page that leads back to the four parts", async ({ page }) => {
  const res = await page.goto("/no-such-page/");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Map" }).click();
  await expect(page).toHaveURL(/\/map\/$/);
  await expect(page.getByRole("heading", { name: "Map", level: 1 })).toBeVisible();
});

test("checker plots a sample and flags swapped columns", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (r) => {
    if (!r.url().startsWith("http://localhost:4319") && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) external.push(r.url());
  });
  await page.goto("/check/");
  await page.getByLabel(/^(Or try a sample|Sample)$/).selectOption({ label: "Northing and easting swapped" });
  await expect(page.getByRole("region", { name: "Report" }).getByText("R02")).toBeVisible();
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "test-results/checker-penzd.png", fullPage: true });
  // Privacy promise: nothing is requested from anywhere but this site.
  expect(external).toEqual([]);
});

test("street map tiles load only when turned on", async ({ page }) => {
  const tiles: string[] = [];
  // Answer tile requests locally so the test never hits the real OpenStreetMap servers.
  await page.route("https://tile.openstreetmap.org/**", (r) => {
    tiles.push(r.request().url());
    return r.fulfill({ status: 204 });
  });
  await page.goto("/check/");
  await page.getByLabel(/^(Or try a sample|Sample)$/).selectOption({ label: "Fully labelled file" });
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await page.waitForTimeout(1000);
  expect(tiles).toEqual([]);
  await page.getByLabel(/Street map background/).check();
  await expect.poll(() => tiles.length).toBeGreaterThan(0);
  await expect(page.getByText("OpenStreetMap contributors")).toBeAttached();
});

test("loads the geoid grid and checks h against H", async ({ page }) => {
  await page.goto("/check/");
  await page.getByLabel(/^(Or try a sample|Sample)$/).selectOption({ label: "Ellipsoidal and orthometric heights that disagree" });
  const report = page.getByRole("region", { name: "Report" });
  await expect(report.getByText(/doesn't match the geoid like the rest do \(line 5, 10\)/)).toBeVisible();
  await page.getByRole("tab", { name: "What if" }).click();
  await expect(page.getByRole("region", { name: "What if" }).getByText(/N = -21\.9\d m/)).toBeVisible();
});

test("downloads the checked file, which loads back clean", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (r) => {
    if (!r.url().startsWith("http://localhost:4319") && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) external.push(r.url());
  });
  await page.goto("/check/");
  await page.getByLabel(/^(Or try a sample|Sample)$/).selectOption({ label: "Label says MTM, values are UTM" });
  await page.getByRole("button", { name: "Use UTM zone 19N" }).click();
  await page.getByRole("tab", { name: "Download" }).click();
  const ex = page.getByRole("region", { name: "Export" });
  await ex.getByText("Options").click();
  await ex.getByLabel("Convert coordinates to").selectOption({ label: "Geographic latitude and longitude" });
  const [download] = await Promise.all([page.waitForEvent("download"), ex.getByRole("button", { name: /^Download / }).click()]);
  expect(download.suggestedFilename()).toBe("job-2041-mtm-checked.csv");
  const text = await (await import("node:fs/promises")).readFile((await download.path())!, "utf8");
  expect(text).toContain("Point,Latitude,Longitude,Orthometric height,Code");
  // Load it back in: the label comes from the comment lines and nothing is flagged.
  await page.getByRole("button", { name: "Rename the file" }).click();
  await page.getByLabel("File name").fill(download.suggestedFilename());
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Edit the text" }).click();
  await page.getByLabel("File contents").fill(text);
  await page.getByRole("tab", { name: /^Findings/ }).click();
  await expect(page.getByRole("region", { name: "Report" }).getByText(/No problems found/)).toBeVisible();
  expect(external).toEqual([]);
});
