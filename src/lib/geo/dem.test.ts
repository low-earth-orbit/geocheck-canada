import { describe, expect, it } from "vitest";
import { fromArrayBuffer, writeArrayBuffer } from "geotiff";
import proj4 from "proj4";
import { ATLAS_LAMBERT, bilinear, cellsAround, demAt, rasterFromImage, type Raster } from "./dem";

// A small synthetic raster in EPSG:3979: 30 m cells, height = 100 + column + 10 × row.
const W = 8, H = 6, RES = 30;
const [cx, cy] = proj4("+proj=longlat +ellps=GRS80", ATLAS_LAMBERT, [-66.64, 45.96]);
const ORIGIN: [number, number] = [Math.round(cx) - 60, Math.round(cy) + 60];
const values = Array.from({ length: W * H }, (_, i) => 100 + (i % W) + 10 * Math.floor(i / W));

const memory: Raster = {
  originX: ORIGIN[0], originY: ORIGIN[1], resX: RES, resY: -RES, width: W, height: H, nodata: -32767, proj: ATLAS_LAMBERT,
  read: async (x0, y0, x1, y1) => {
    const out: number[] = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) out.push(values[y * W + x]);
    return out;
  },
};
const toLonLat = (x: number, y: number) => proj4(ATLAS_LAMBERT, "+proj=longlat +ellps=GRS80", [x, y]) as [number, number];

describe("cellsAround and bilinear", () => {
  it("puts a cell centre exactly on its value", () => {
    const c = cellsAround(memory, ORIGIN[0] + 2.5 * RES, ORIGIN[1] - 1.5 * RES);
    expect(c).toEqual({ x0: 2, y0: 1, fx: 0, fy: 0 });
  });

  it("drops missing cells and renormalises", () => {
    expect(bilinear([10, 20, 30, 40], 0.5, 0.5)).toBe(25);
    expect(bilinear([10, -32767, 30, 40], 0, 0, -32767)).toBe(10);
    expect(bilinear([-32767, -32767, -32767, -32767], 0.5, 0.5, -32767)).toBeUndefined();
  });
});

describe("demAt", () => {
  it("interpolates between cell centres", async () => {
    // Halfway between columns 2 and 3 and rows 1 and 2: 100 + 2.5 + 15.
    const h = await demAt(memory, ...toLonLat(ORIGIN[0] + 3 * RES, ORIGIN[1] - 2 * RES));
    expect(h).toBeCloseTo(117.5, 6);
  });

  it("returns undefined outside the raster", async () => {
    expect(await demAt(memory, ...toLonLat(ORIGIN[0] - 100, ORIGIN[1]))).toBeUndefined();
  });

  it("reads a real GeoTIFF through geotiff.js the same way", async () => {
    const buf = writeArrayBuffer(new Float32Array(values), {
      width: W, height: H, ModelPixelScale: [RES, RES, 0], ModelTiepoint: [0, 0, 0, ORIGIN[0], ORIGIN[1], 0],
      ProjectedCSTypeGeoKey: 3979, GDAL_NODATA: "-32767",
    } as never);
    const img = await (await fromArrayBuffer(buf)).getImage();
    const r = rasterFromImage(img as never);
    expect(r.originX).toBe(ORIGIN[0]);
    expect(r.resY).toBe(-RES);
    const h = await demAt(r, ...toLonLat(ORIGIN[0] + 3 * RES, ORIGIN[1] - 2 * RES));
    expect(h).toBeCloseTo(117.5, 4);
  });
});
