# GeoCheck Canada

Coordinate file checker, map and COGO for Canadian surveyors.

Live at **https://geo.leohong.dev**.

Survey coordinate files often travel without their label: which frame, which version and epoch, which projection and zone, which heights. The numbers look fine, and the mistake shows up later as points that are metres, or hundreds of kilometres, out. This site reads a file, works out what it can about the label, plots the points, and flags what doesn't add up.

- **Checker** (`/check/`): paste or open a file (CSV, TXT, PNEZD or PENZD exports, with or without headers, English or French, decimal degrees or DMS). The checker guesses the columns, pre-fills the label from comments, headers and the file name, plots the points on a map and runs 14 checks. Many findings come with the likely fix drawn on the map and a one-click way to apply it. The checked file downloads as CSV with the label written into comment lines, optionally converted to another projection or with H or h added, and its points can be opened in map mode. Files never leave the browser.
- **Map** (`/map/`): click any point in Canada and read it as a surveyor would: easting and northing in the UTM or MTM zone under the point (or any projection above), CGVD2013 height H from NRCan's elevation model, geoid height N, ellipsoidal height h, scale factor, convergence and combined factor. Drop pins, draw lines and areas, then drag a pin or a corner to move it; right-click adds or removes a corner. See lengths and areas on the ellipsoid, on the grid and at ground level, and export them as CSV (in the checker's format), GeoJSON or KML. Paste coordinates in any of those projections to go there, search a place name, or share pins as a link. On a phone the map fills the screen with the details in a bottom sheet; press and hold drops a pin, and My location can follow you and pin your position with the accuracy the device reports.
- **COGO** (`/cogo/`): check a computation on a real projection. Inverse between two points gives grid, ellipsoidal and ground distances, geodetic azimuth, convergence and the three factors, with each reduction written out as a numbered step. The traverse tab runs a link or loop traverse from angles right, deflections, grid bearings or true azimuths, with ground or grid distances in metres, feet or chains, and a simple curve leg. It shows the angular and linear misclosure and 1 : N, balances the angles and applies the compass rule (with undo), and gives the area of a loop. Each leg is computed on the ellipsoid (GeographicLib) and cross-checked against the textbook chain (elevation factor, line scale factor, T = azimuth − γ, t − T). Points come in from the checker or map mode, and go out as a checker CSV, to map mode, or as a printed report. It is a check computation, not a survey record.
- **Refresher** (`/`): a five-step interactive explainer of why one monument can have several sets of coordinates (shape, frame, epoch, height, and the full label). Each finding links to the step that explains it.

## What it checks

| Rule | Finds |
| --- | --- |
| R01 | Latitudes or longitudes out of range |
| R02 | Swapped latitude/longitude, or northing/easting (PENZD read as PNEZD) |
| R03 | West longitudes missing the minus sign (points land in Asia) |
| R04 | Points outside Canada that nothing else explains |
| R05 | Values that don't fit the declared projection, and which one they do fit |
| R06 | Frame, version or projection missing |
| R07 | Ambiguous frame: plain "NAD83", or "WGS84" for GNSS results |
| R08 | No epoch for a frame that needs one |
| R09 | Heights with no type (h or H), or a header that contradicts the label |
| R10 | Orthometric heights with no vertical datum, or CGVD28 and CGVD2013 mixed |
| R11 | Coordinates in feet labelled as metres |
| R12 | An assumed local grid (N 5000, E 1000), drawn on its own grid |
| R13 | Ellipsoidal minus orthometric height that doesn't match the CGG2013a geoid |
| R14 | Mixed or coarse precision |

Projections: geographic, UTM zones 7 to 22, MTM zones 1 to 17, New Brunswick and Prince Edward Island Stereographic, Alberta 10-TM (Forest and Resource) and Quebec Lambert, all on NAD83 with their EPSG codes.

The "What if" panel reads the values in other projections and previews them on the map, shows the scale factor, convergence and elevation factor where the points are, the geoid height, and an approximate ITRF2020 vs NAD83(CSRS) offset for any epoch.

## Demo in two minutes

1. Pick the sample **Survey export, label in the file name**. The label pre-fills NAD83 and UTM zone 19N from the file name, the columns are read as P, N, E, Z, D, and the points plot near Fredericton. The report asks which NAD83 (R07) and whether the heights are h or H (R09).
2. Set the frame to NAD83(CSRS), version v8, epoch 2010.0 and heights CGVD2013. The findings clear one by one. "Why this matters" opens the matching refresher step.
3. Under **Label**, in **What if**, drag the epoch slider: the arrow shows where the same points sit in ITRF2020, about 1.4 m away and moving with the plate.
4. Pick **Northing and easting swapped**. The points land in the Atlantic, with hollow points and dashed lines showing where they belong. Click "Swap northing and easting".
5. Pick **Label says MTM, values are UTM**. R05 says the values fit UTM zone 19N; click "Use UTM zone 19N".
6. Pick **Coordinates in feet**, then **Ellipsoidal and orthometric heights that disagree**: R11 offers to set the units, and R13 picks out the two points whose heights don't fit the geoid, marked in the points table under the map.
7. Back on **Northing and easting swapped** after the swap, click **Open points in Map**. Click near one: the panel shows its UTM coordinates, H from the terrain model, N and h. Draw an area around a few points to see its area on the grid and at ground level, tick it, and download the CSV. Paste that CSV into the checker: it reads the label from the comment lines.
8. Open **COGO** and load **Ground-as-grid mistake**. The link traverse misses C by 0.33 m (1 : 9,800). Change the label's distances to ground horizontal: it closes to 0.034 m, 1 : 92,000. Click **Balance the angles and adjust**, then open **Inverse** and read the steps from ground to grid for any pair.

All samples are synthetic. No real survey data is used.

## Develop

Next.js (App Router) with TypeScript, exported as a static site.

```
npm install
npm run dev        # local dev server
npm run typecheck
npm test           # Vitest unit and component tests
npm run build      # static export to out/
npm run test:e2e   # browser smoke tests against out/ (build first)
```

The smoke tests use Playwright. If its browsers aren't installed, run them with your installed Chrome: `PW_CHANNEL=chrome npm run test:e2e`.

Where things are:

- `app/`: the four routes (`page.tsx` refresher, `check/`, `map/`, `cogo/`), plus the 404 page and the shared layout.
- `src/components/`: React UI. `Refresher.tsx`, `SiteNav.tsx` and `Figures.tsx` for the refresher and site navigation; `checker/`, `mapmode/` and `cogo/` for the three tools.
- `src/lib/checker/`: parser, column guessing, label extraction, rules (`rules/`, one file per rule), alternative readings (`readings.ts`), fixes (`fix.ts`), points and the synthetic samples.
- `src/lib/geo/`: projection registry (`crs.ts`), scale factor and convergence (`scale.ts`), frame offset (`frames.ts`) and the geoid grid reader (`geoid.ts`).
- `src/lib/mapdata/`: pure functions that turn results into GeoJSON for the map.
- `src/lib/refresher/`: figure geometry for the refresher.
- `src/lib/mapmode/`: map mode's pure parts: what a picked point shows (`point.ts`), pasted-coordinate reading (`goto.ts`), and features, links, storage and export (`features.ts`). Elevation model reads (`geo/dem.ts`) and lengths and areas (`geo/measure.ts`) sit with the other geodesy code.
- `src/lib/cogo/`: COGO's pure parts: angle and bearing parsing (`angles.ts`), units with chains (`units.ts`), the reductions, ellipsoid route and cross-check (`reduce.ts`), the job and its label (`job.ts`), the traverse with balancing, compass rule and area (`traverse.ts`), and the CSV and hand-offs (`output.ts`). `fixtures.json` comes from `scripts/cogo-fixtures.py` (PROJ and GeographicLib through pyproj).
- `src/lib/checker/export.ts`: the checked-file CSV writer, shared by the checker and map mode.
- `src/components/map/MapView.tsx` and `mapmode/MapCanvas.tsx` (terra-draw) are the two map components. They use MapLibre and load only in the browser.
- `public/geoid/cgg2013a-4min.bin.gz`: the committed geoid grid that R13 and map mode read.
- `scripts/copy-data.mjs`: copies map outlines and MapLibre's worker into `public/` before dev and build.
- `scripts/make-geoid.mjs`: rebuilds `public/geoid/cgg2013a-4min.bin.gz` from NRCan's grid (not part of the build).
- `scripts/cogo-fixtures.py`: regenerates `src/lib/cogo/fixtures.json` (needs pyproj).
- `scripts/serve-out.mjs`: a small static server for `out/`, used by the browser tests. `npm start` uses `npx serve out` instead.
- `e2e/`: Playwright browser tests for the smoke run, map mode and COGO.

COGO's tests compare against `src/lib/cogo/fixtures.json`, which comes from an independent implementation (PROJ and GeographicLib through pyproj), not from published worked examples. Checking against a textbook example is still to do.

## Mouse and keyboard

- **Right-click** the checker's map, a row of its points table, or the map in map mode for a short menu: find a point, copy its coordinates, drop or delete a pin. Everything in the menus is also on the page, so nothing is lost on a phone.
- **In map mode** the tools are Select, Point, Line and Area. With Select, a click on the map reads that point, and a click on a pin, line or area selects it: it is marked on the map and in the list. Drag a pin or a single corner to move it; right-click a line or area to add or remove a corner or to delete it.
- **The workspace**: the checker and the map share one layout. A slim header; a list on the left (findings in the checker; pins, lines and areas in the map); the map in the middle with its tools in one floating bar at the bottom; and the details on the right (the label and download options in the checker; the coordinates and heights of the point in hand in the map). On a phone the panels stack, and the map keeps its top card and bottom sheet.
- **Arrow keys** nudge what is in hand in map mode: the selected pin, or the corner of a line or area last clicked or dragged. One press is one pixel on screen, ten with Shift. Esc lets go, and the arrows move the map again.
- **Snapping**: hold Shift while dragging or drawing and the point lands exactly on the nearest pin or corner. A line can snap to its own first corner to close itself.
- **Delete** (or a Mac's delete key) takes back the newest thing while drawing: the last corner of a line or area, or the last pin dropped. With Select it deletes what is selected. Ctrl/⌘+Z undoes either.
- **Light and dark**: the button in the header switches the theme and remembers it in this browser; until it is used the site follows the system setting.
- **Keyboard shortcuts** are the usual ones only: Ctrl/⌘+O opens a file, Ctrl/⌘+S downloads, Ctrl/⌘+V pastes a file's text, Esc backs out, Ctrl/⌘+Z undoes, Delete takes back or deletes, Shift snaps, the arrow keys step through the points table, + and − zoom, / goes to the map search. Press ? or use Shortcuts in the header for the list on the current page; it covers the mouse as well as the keys.

## Privacy

Checker: files are read in the browser and never uploaded. The street map behind the points comes from OpenStreetMap, so its tile server sees which area you view, but never your file. Turn it off under the map's layers button and every request goes to this site; browser tests check both.

Map mode works differently, and says so on the page: base map tiles come from OpenStreetMap (or NRCan if chosen) and heights from NRCan's elevation model on Amazon S3, so those servers see which area you look at. Choose "Outlines only" for a map with no outside requests. A place search sends only the typed text to NRCan's geolocator, and only when you press Search. Pins, lines and areas are kept in the browser's local storage; a shared link carries pins only, in the link itself.

## Accuracy

This is a checker, not a transformation tool. Projections are exact (proj4 on GRS80). The frame offset uses the published ITRF2020 to NAD83(CSRS) v8 parameters and treats WGS84 as ITRF2020, so it is good to a few centimetres and is labelled as an illustration. The geoid grid is CGG2013a resampled to 4′, within 3.6 cm of the full grid for 99% of Canada, so R13 ignores differences under 15 cm. In map mode a picked point is only as good as the web map, about 5 to 10 m, and H comes from NRCan's 30 m elevation model (MRDEM), good to a few metres; the page says this next to the numbers. A typed H or h on a pin replaces the model. For real work, use NRCan's [TRX](https://webapp.csrs-scrs.nrcan-rncan.gc.ca/geod/tools-outils/trx.php) and GPS-H tools.

## Logo, icons and search

The mark is a survey point, a circle with a dot in the middle, with a maple leaf as its north mark. The circle, the point and the north mark nod to the circle, crosshairs and compass points of the UNB Geodesy and Geomatics Engineering crest. On the share banner, a traverse crosses Canada from Vancouver to St. John's, with Fredericton in red.

`npm run brand` (after `npm run build`, which downloads the Inter font) draws everything from `scripts/make-brand.mjs`: the favicon (`app/icon.svg`), the home-screen icons, the share image (`public/og.png`), and logos and banners for other places in `public/brand/` (`logo.svg`, `logo-dark.svg`, `social-1280x640.png` for the GitHub social preview, `banner-1500x500.png` for profile headers). The header draws the same mark from `src/components/Logo.tsx`.

Each page sets its title, description, canonical link and share tags through `pageMeta` in `src/lib/site.ts`. The build also writes `robots.txt`, `sitemap.xml` and `manifest.webmanifest`, and the layout adds schema.org `WebApplication` data.

## Deploy

Every push to `main` runs typecheck, tests and the build, then deploys `out/` to GitHub Pages through `.github/workflows/pages.yml`. `public/CNAME` keeps the custom domain.

## License and credits

Code and text: [MIT](LICENSE). Third-party data and libraries keep their own licences:

- Geoid: CGG2013a from Natural Resources Canada, via the [PROJ data CDN](https://cdn.proj.org/) (`ca_nrc_CGG2013an83.tif`), resampled. Contains information licensed under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).
- Frame offset: EPSG:10415, ITRF2020 to NAD83(CSRS)v8, from the EPSG Dataset.
- Logo: the maple leaf is the one on the national flag (public domain), drawn without its stem.
- Map outlines: [Natural Earth](https://www.naturalearthdata.com/) 1:50m countries (public domain), via the `world-atlas` package (ISC).
- Map tiles: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (the default street map in the checker and in map mode; both can turn it off).
- Map mode, from Natural Resources Canada under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada): the [Canada Basemap – Transportation](https://open.canada.ca/data/en/dataset/296de17c-001c-4435-8f9a-f5acab632e85) raster tiles (CBMT), the [Medium Resolution Digital Elevation Model](https://open.canada.ca/data/en/dataset/18752265-bda3-498c-a4ba-9dfe68cb98da) (MRDEM, 30 m), and the [Geolocator](https://geolocator.api.geo.ca/) place search.
- [MapLibre GL JS](https://maplibre.org/) (BSD-3-Clause), [proj4js](https://github.com/proj4js/proj4js) (MIT), [terra-draw](https://github.com/JamesLMilner/terra-draw) and its MapLibre adapter (MIT), [geotiff.js](https://github.com/geotiffjs/geotiff.js) (MIT) and [GeographicLib](https://geographiclib.sourceforge.io/) geodesic (MIT).
