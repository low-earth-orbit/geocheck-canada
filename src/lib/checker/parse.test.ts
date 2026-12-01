import { describe, expect, it } from "vitest";
import { parseText, splitLine, toNumber } from "./parse";

describe("toNumber", () => {
  it("reads plain, signed and decimal-comma numbers", () => {
    expect(toNumber("12.5")).toBe(12.5);
    expect(toNumber("-66.64")).toBe(-66.64);
    expect(toNumber("+3")).toBe(3);
    expect(toNumber("45,25")).toBe(45.25);
  });
  it("rejects text", () => {
    expect(toNumber("CP1")).toBeUndefined();
    expect(toNumber("")).toBeUndefined();
    expect(toNumber("1.2.3")).toBeUndefined();
  });
});

describe("parseText", () => {
  it("parses a headerless comma PNEZD file", () => {
    const d = parseText("1,5091234.123,681234.567,12.3,IP\n2,5091240.000,681250.000,12.9,CP\n");
    expect(d.delimiter).toBe(",");
    expect(d.headers).toBeNull();
    expect(d.rows).toHaveLength(2);
    expect(d.rows[0]).toEqual(["1", "5091234.123", "681234.567", "12.3", "IP"]);
    expect(d.lines).toEqual([1, 2]);
  });
  it("detects a header row and comment lines", () => {
    const d = parseText("# NAD83(CSRS) UTM 19N\nPoint,Northing,Easting\nA,5091234.1,681234.5\n");
    expect(d.headers).toEqual(["Point", "Northing", "Easting"]);
    expect(d.comments).toEqual(["NAD83(CSRS) UTM 19N"]);
    expect(d.rows).toEqual([["A", "5091234.1", "681234.5"]]);
    expect(d.lines).toEqual([3]);
  });
  it("handles tabs, whitespace and quoted fields", () => {
    expect(parseText("1\t45.1\t-66.2\n2\t45.2\t-66.3").delimiter).toBe("\t");
    expect(parseText("1   45.1   -66.2\n2  45.2  -66.3").rows[1]).toEqual(["2", "45.2", "-66.3"]);
    expect(parseText('1,"Pin, iron",45.1\n2,"Rod",45.2').rows[0][1]).toBe("Pin, iron");
  });
  it("prefers semicolons for European exports with decimal commas", () => {
    const d = parseText("1;45,1;-66,2\n2;45,2;-66,3");
    expect(d.delimiter).toBe(";");
    expect(d.rows[0]).toEqual(["1", "45,1", "-66,2"]);
  });
});

describe("quotes inside cells", () => {
  it("keeps seconds marks in DMS cells", () => {
    expect(splitLine(`101;46°48'50.04"N;71°12'28.8"W`, ";")).toEqual(["101", `46°48'50.04"N`, `71°12'28.8"W`]);
  });
});
