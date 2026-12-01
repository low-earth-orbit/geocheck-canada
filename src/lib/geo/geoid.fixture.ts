// Test helper: load the shipped geoid grid from disk (Node only).
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parseGeoid } from "./geoid";

export const loadTestGeoid = () => {
  const b = gunzipSync(readFileSync("public/geoid/cgg2013a-4min.bin.gz"));
  return parseGeoid(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
