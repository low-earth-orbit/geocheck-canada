# Geodesy refresher

An interactive, single-page refresher on why one survey monument can have several sets of coordinates. Live at **https://geo.leohong.dev**.

Five steps, each with its own control:

1. **Shape**: the ellipsoid (GRS80 vs. WGS84) and its flattening
2. **Frame**: geocentric frames vs. the offset NAD83 origin
3. **Epoch**: plate motion, ITRF2020, NAD83(CSRS) and NATRF2022 over time
4. **Height**: ellipsoidal height (h), geoid height (N) and elevation (H = h − N)
5. **Full label**: the five parts a coordinate needs, checked against common file labels

The drawings explain ideas: offsets are exaggerated, directions are illustrative, and heights are made up. For real values, use [NRCan's geodetic tools](https://natural-resources.canada.ca/maps-tools-publications/data).

## Deploy

`site/` is plain HTML with no build step. Every push to `main` deploys it to GitHub Pages through `.github/workflows/pages.yml`.
