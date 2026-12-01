// Build the small Canada geoid grid the checker loads for R13.
//
// Source: CGG2013a (the geoid that defines CGVD2013), relative to NAD83(CSRS), from Natural
// Resources Canada, as converted for PROJ: https://cdn.proj.org/ca_nrc_CGG2013an83.tif
// Licence: Open Government Licence - Canada. This script keeps every second node (4′ spacing)
// over 41°N-84°N, 142°W-52°W and stores geoid heights in whole centimetres.
//
// Usage (not part of the build):
//   npm i --no-save geotiff
//   curl -LO https://cdn.proj.org/ca_nrc_CGG2013an83.tif
//   node scripts/make-geoid.mjs ca_nrc_CGG2013an83.tif public/geoid/cgg2013a-4min.bin.gz
//
// Output format (little-endian), gzip-compressed:
//   "CGG1" magic, float64 west lon, float64 north lat, float64 step (degrees),
//   uint32 cols, uint32 rows, then int16 geoid height in cm per node, row by row from the north.
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fromFile } from "geotiff";

const [src, out] = process.argv.slice(2);
const img = await (await fromFile(src)).getImage();
const [X0, Y0] = img.getOrigin(); // pixel-is-point: first node
const R = Math.round(1 / img.getResolution()[0]); // nodes per degree (30 = 2′)
const scale = 0.001; // the grid stores millimetres (GDAL SCALE item)
const STEP = 2; // keep every second node
const W = -142, E = -52, S = 41, N = 84;
const x0 = Math.ceil((W - X0) * R - 1e-9), x1 = Math.floor((E - X0) * R + 1e-9);
const y0 = Math.ceil((Y0 - N) * R - 1e-9), y1 = Math.floor((Y0 - S) * R + 1e-9);
const raw = (await img.readRasters({ window: [x0, y0, x1 + 1, y1 + 1] }))[0];
const w = x1 - x0 + 1, h = y1 - y0 + 1;
const cols = Math.floor((w - 1) / STEP) + 1, rows = Math.floor((h - 1) / STEP) + 1;
const head = Buffer.alloc(4 + 8 * 3 + 4 * 2);
head.write("CGG1", 0, "ascii");
head.writeDoubleLE(X0 + x0 / R, 4);
head.writeDoubleLE(Y0 - y0 / R, 12);
head.writeDoubleLE(STEP / R, 20);
head.writeUInt32LE(cols, 28);
head.writeUInt32LE(rows, 32);
const body = Buffer.alloc(cols * rows * 2);
for (let j = 0; j < rows; j++)
  for (let i = 0; i < cols; i++) body.writeInt16LE(Math.round((raw[j * STEP * w + i * STEP] * scale) * 100), (j * cols + i) * 2);
writeFileSync(out, gzipSync(Buffer.concat([head, body]), { level: 9 }));
console.log(`${cols} x ${rows} nodes, step ${(STEP / R) * 60}′, from ${X0 + x0 / R}, ${Y0 - y0 / R}`);
