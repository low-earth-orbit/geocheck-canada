// Terrain heights from NRCan's Medium Resolution Digital Elevation Model (MRDEM, 30 m).
//
// MRDEM is published as cloud-optimised GeoTIFFs on NRCan's public bucket, in
// EPSG:3979 (NAD83(CSRS) / Canada Atlas Lambert) with orthometric heights on CGVD2013.
// The bucket answers range requests and allows any origin, so the browser reads only
// the 512 × 512 tile it needs for a point. Open Government Licence - Canada.
// Checked 2026-12-01: Edmonton 666.9 m, near Mount Logan's summit 5793 m.
import proj4 from "proj4";

const BUCKET = "https://canelevation-dem.s3.ca-central-1.amazonaws.com/mrdem-30";
export const DEM_URLS = {
  dtm: `${BUCKET}/mrdem-30-dtm.tif`, // bare earth
  dsm: `${BUCKET}/mrdem-30-dsm.tif`, // surface: tops of trees and buildings
} as const;
export type DemKind = keyof typeof DEM_URLS;
export const DEM_NAME = "NRCan MRDEM, 30 m";

/** EPSG:3979, NAD83(CSRS) / Canada Atlas Lambert. */
export const ATLAS_LAMBERT = "+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs";
const GEO = "+proj=longlat +ellps=GRS80 +no_defs";

/** What the reader needs from a raster: its grid and a way to read a window of cells. */
export type Raster = {
  originX: number; // left edge of the first cell
  originY: number; // top edge of the first cell
  resX: number; // cell width, positive
  resY: number; // cell height, negative (rows go south)
  width: number;
  height: number;
  nodata?: number;
  proj: string;
  /** Cells in the window [x0, y0, x1, y1), row by row. */
  read: (x0: number, y0: number, x1: number, y1: number) => Promise<ArrayLike<number>>;
};

/** Cell coordinates of a projected position: the four cell centres around it and the weights. */
export function cellsAround(r: Raster, x: number, y: number) {
  // Cell centres sit half a cell in from the edges.
  const cx = (x - r.originX) / r.resX - 0.5, cy = (y - r.originY) / r.resY - 0.5;
  const x0 = Math.floor(cx), y0 = Math.floor(cy);
  return { x0, y0, fx: cx - x0, fy: cy - y0 };
}

/** Bilinear interpolation of [top-left, top-right, bottom-left, bottom-right]; missing cells drop out. */
export function bilinear(v: ArrayLike<number>, fx: number, fy: number, nodata?: number): number | undefined {
  const w = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
  let sum = 0, wsum = 0;
  for (let i = 0; i < 4; i++) {
    const c = v[i];
    if (c === undefined || !Number.isFinite(c) || c === nodata || c < -1000) continue;
    sum += c * w[i];
    wsum += w[i];
  }
  return wsum > 1e-9 ? sum / wsum : undefined;
}

/** Height at a position in degrees, or undefined outside the model. */
export async function demAt(r: Raster, lon: number, lat: number): Promise<number | undefined> {
  const [x, y] = proj4(GEO, r.proj, [lon, lat]);
  const { x0, y0, fx, fy } = cellsAround(r, x, y);
  if (x0 < 0 || y0 < 0 || x0 + 1 >= r.width || y0 + 1 >= r.height) return undefined;
  const v = await r.read(x0, y0, x0 + 2, y0 + 2);
  return bilinear(v, fx, fy, r.nodata);
}

type TiffImage = {
  getOrigin(): number[];
  getResolution(): number[];
  getWidth(): number;
  getHeight(): number;
  getGDALNoData(): number | null;
  readRasters(o: { window: number[] }): Promise<ArrayLike<ArrayLike<number>> | ArrayLike<number>>;
};

/** Wrap a GeoTIFF image (from geotiff.js) as a Raster. */
export function rasterFromImage(img: TiffImage, proj = ATLAS_LAMBERT): Raster {
  const [originX, originY] = img.getOrigin();
  const [resX, resY] = img.getResolution();
  return {
    originX, originY, resX, resY, proj,
    width: img.getWidth(), height: img.getHeight(), nodata: img.getGDALNoData() ?? undefined,
    read: async (x0, y0, x1, y1) => {
      const bands = (await img.readRasters({ window: [x0, y0, x1, y1] })) as ArrayLike<ArrayLike<number>>;
      return bands[0];
    },
  };
}

const opened = new Map<string, Promise<Raster>>();

/** Open a remote cloud-optimised GeoTIFF once; geotiff.js is loaded only when first needed. */
export function openDem(kind: DemKind = "dtm"): Promise<Raster> {
  const url = DEM_URLS[kind];
  let p = opened.get(url);
  if (!p) {
    p = import("geotiff")
      .then(({ fromUrl }) => fromUrl(url))
      .then((t) => t.getImage())
      .then((img) => rasterFromImage(img as unknown as TiffImage));
    p.catch(() => opened.delete(url)); // let a later click retry
    opened.set(url, p);
  }
  return p;
}
