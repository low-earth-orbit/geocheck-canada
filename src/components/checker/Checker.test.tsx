// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// MapLibre needs WebGL, which jsdom lacks. The map is tested through its data builders.
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="map" /> }));

import { analyze, check } from "@/lib/checker/check";
import { loadTestGeoid } from "@/lib/geo/geoid.fixture";
import { geoidAt } from "@/lib/geo/geoid";
import { WhatIf } from "./WhatIf";
import { Checker } from "./Checker";

afterEach(cleanup);

/** Load a sample by its title from the sample picker. */
function pick(title: string) {
  const sel = screen.getByLabelText(/^(Or try a sample|Sample)$/) as HTMLSelectElement;
  const opt = [...sel.options].find((o) => o.text === title)!;
  fireEvent.change(sel, { target: { value: opt.value } });
}

const openTab = (name: RegExp) => fireEvent.click(screen.getByRole("tab", { name }));
/** The label form, after switching the panel to its Label view. */
const labelBox = () => {
  openTab(/^Label$/);
  return screen.getByRole("region", { name: "Label" });
};
const points = () => screen.getByRole("region", { name: "Points" });
/** The label's row for one part, e.g. "Projection UTM zone 19N File name: …". */
const labelRow = (name: string) => within(labelBox()).getByRole("row", { name: new RegExp(`^${name}\\b`) });
/** Change one part of the label through its Change button, select and Done. */
function changeLabel(name: string, value: string) {
  fireEvent.click(within(labelBox()).getByRole("button", { name: new RegExp(`^(Change|Add) ${name.toLowerCase()}$`) }));
  fireEvent.change(within(labelBox()).getByLabelText(name), { target: { value } });
  fireEvent.click(within(labelBox()).getByRole("button", { name: "Done" }));
}
describe("Checker", () => {
  it("starts empty with a sample picker and a privacy note", () => {
    render(<Checker />);
    expect(screen.getByText(/Your file stays in this browser tab/)).toBeTruthy();
    expect(screen.getByText("Drop a coordinate file here or on the map")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open a file" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    expect(screen.getByLabelText("File contents")).toBeTruthy();
    // The map shows Canada from the start, ready for a dropped file; the points table waits for one.
    expect(screen.getByTestId("map")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Points" })).toBeNull();
  });

  it("flags swapped northing and easting from the sample", () => {
    render(<Checker />);
    pick("Northing and easting swapped");
    const report = screen.getByRole("region", { name: "Report" });
    expect(within(report).getByText("R02")).toBeTruthy();
    expect(within(report).getByText(/E, N order \(PENZD\)/)).toBeTruthy();
    expect(screen.getByTestId("map")).toBeTruthy();
    // The panel sums the file up in two lines above the findings.
    expect(screen.getByText("12 points")).toBeTruthy();
    expect(screen.getByText("NAD83 (unspecified) · UTM zone 19N · heights not stated")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "To check (3)" })).toBeTruthy();
    // The label and the download options sit in their own panel, with the label showing first.
    expect(screen.getByRole("tab", { name: "Label" }).getAttribute("aria-selected")).toBe("true");
  });

  it("answers the label questions from the findings list with one tap", () => {
    render(<Checker />);
    pick("Survey export, label in the file name");
    const report = screen.getByRole("region", { name: "Report" });
    fireEvent.click(within(report).getByRole("button", { name: "H, CGVD2013" }));
    fireEvent.click(within(report).getByRole("button", { name: "NAD83 (original, 1986)" }));
    expect(within(report).queryByText("R09")).toBeNull();
    expect(within(report).queryByText("R07")).toBeNull();
    expect(labelRow("Frame").textContent).toContain("NAD83 (original)");
    expect(labelRow("Heights").textContent).toContain("CGVD2013");
  });

  it("pre-fills the label from the file name and clears findings once completed", () => {
    render(<Checker />);
    pick("Survey export, label in the file name");
    const report = screen.getByRole("region", { name: "Report" });
    expect(labelRow("Projection").textContent).toContain("UTM zone 19N");
    expect(labelRow("Projection").textContent).toContain('File name: "UTM19N"');
    expect(within(report).getByText("R07")).toBeTruthy();
    expect(within(report).getByText("R09")).toBeTruthy();
    // The two gaps are asked once, in the findings list; the label only shows them as not given.
    expect(within(labelBox()).queryAllByRole("radio")).toHaveLength(0);
    expect(labelRow("Heights").textContent).toContain("Not given");
    fireEvent.click(within(report).getByRole("button", { name: "H, CGVD2013" }));
    fireEvent.click(within(report).getByRole("button", { name: "NAD83 (original, 1986)" }));
    expect(labelRow("Heights").textContent).toContain("You set it");
    expect(within(report).queryByText("R09")).toBeNull();
    expect(within(report).queryByText("R07")).toBeNull();
    expect(within(report).getByText(/No problems found/)).toBeTruthy();
  });

  it("lets the user fix swapped columns by relabelling them", () => {
    render(<Checker />);
    pick("Northing and easting swapped");
    const selects = within(points()).getAllByRole("combobox") as HTMLSelectElement[];
    fireEvent.change(selects[1], { target: { value: "easting" } });
    fireEvent.change(selects[2], { target: { value: "northing" } });
    const report = screen.getByRole("region", { name: "Report" });
    expect(within(report).queryByText("R02")).toBeNull();
  });

  it("swaps northing and easting with one button", () => {
    render(<Checker />);
    pick("Northing and easting swapped");
    fireEvent.click(within(points()).getByRole("button", { name: "Swap northing and easting" }));
    const report = screen.getByRole("region", { name: "Report" });
    expect(within(report).queryByText("R02")).toBeNull();
  });

  it("groups projections by kind", () => {
    render(<Checker />);
    pick("Survey export, label in the file name");
    fireEvent.click(within(labelBox()).getByRole("button", { name: "Change projection" }));
    const groups = [...within(labelBox()).getByLabelText("Projection").querySelectorAll("optgroup")].map((g) => g.label);
    expect(groups).toEqual(["Geographic", "UTM", "MTM", "Provincial"]);
  });

  it("lets the user confirm which foot the job used after applying the feet finding", async () => {
    render(<Checker />);
    pick("Coordinates in feet");
    fireEvent.click(screen.getByRole("button", { name: /^Set units to / }));
    openTab(/^Download/);
    const conversion = () => screen.getByLabelText("Convert coordinates to") as HTMLSelectElement;
    expect(conversion().disabled).toBe(true);

    fireEvent.click(within(labelBox()).getByRole("button", { name: "Change units" }));
    const international = within(labelBox()).getByLabelText(/International ft/) as HTMLInputElement;
    expect(international.checked).toBe(false);
    fireEvent.click(international);
    fireEvent.click(within(labelBox()).getByRole("button", { name: "Done" }));
    openTab(/^Download/);
    expect(conversion().disabled).toBe(false);
    expect(screen.queryByLabelText("Export preview")).toBeNull();
    fireEvent.click(screen.getByText("Preview", { selector: "summary" }));
    expect((await screen.findByLabelText("Export preview")).textContent).toContain("# Units: international ft");
  });

  it("applies a finding's fix with one click", () => {
    render(<Checker />);
    pick("Label says MTM, values are UTM");
    const report = screen.getByRole("region", { name: "Report" });
    fireEvent.click(within(report).getByRole("button", { name: "Use UTM zone 19N" }));
    expect(labelRow("Projection").textContent).toContain("UTM zone 19N");
    expect(within(report).getByText(/No problems found/)).toBeTruthy();
  });

  it("groups findings by severity", () => {
    render(<Checker />);
    pick("Northing and easting swapped");
    const report = screen.getByRole("region", { name: "Report" });
    const severities = [...report.querySelectorAll(".fl-row:not(.fl-ok) .fl-title .sr-only")].map((s) => s.textContent!.replace(": ", ""));
    expect(severities[0]).toBe("Error");
    expect(severities).toEqual([...severities].sort((a, b) => ["Error", "Warning", "Note"].indexOf(a!) - ["Error", "Warning", "Note"].indexOf(b!)));
    expect(severities).toContain("Warning");
  });

  it("asks which NAD83 in the findings and offers version and epoch for NAD83(CSRS)", () => {
    render(<Checker />);
    pick("Northing and easting swapped");
    expect(within(labelBox()).queryByRole("row", { name: /Version, epoch/ })).toBeNull();
    fireEvent.click(within(screen.getByRole("region", { name: "Report" })).getByRole("button", { name: "NAD83(CSRS)" }));
    expect(labelRow("Frame").textContent).toContain("NAD83(CSRS)");
    expect(labelRow("Version, epoch").textContent).toContain("Not given");
    fireEvent.click(within(labelBox()).getByRole("button", { name: "Add version, epoch" }));
    fireEvent.change(within(labelBox()).getByLabelText("Version"), { target: { value: "v8" } });
    fireEvent.change(within(labelBox()).getByLabelText("Epoch"), { target: { value: "2010.0" } });
    fireEvent.click(within(labelBox()).getByRole("button", { name: "Done" }));
    expect(labelRow("Version, epoch").textContent).toContain("v8, 2010.0");
  });

  it("names the file in place and keeps the text out of the way", () => {
    render(<Checker />);
    pick("Northing and easting swapped");
    expect(screen.getByText("job-2041_NAD83_UTM19N_v2.csv")).toBeTruthy();
    expect(screen.queryByLabelText("File contents")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Rename the file" }));
    fireEvent.change(screen.getByLabelText("File name"), { target: { value: "job-2041.csv" } });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByText("job-2041.csv")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit the text" }));
    expect((screen.getByLabelText("File contents") as HTMLTextAreaElement).value).toMatch(/^101,/m);
  });

  it("keeps corrections and refreshes filename hints only when a rename is submitted", () => {
    render(<Checker />);
    pick("Northing and easting swapped");
    fireEvent.click(within(points()).getByRole("button", { name: "Swap northing and easting" }));
    changeLabel("Frame", "NAD83 (original)");
    fireEvent.click(screen.getByRole("button", { name: "Rename the file" }));
    fireEvent.change(screen.getByLabelText("File name"), { target: { value: "WGS84_UTM20N.csv" } });
    expect(labelRow("Projection").textContent).toContain("UTM zone 19N");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(labelRow("Frame").textContent).toContain("NAD83 (original)");
    expect(labelRow("Projection").textContent).toContain("UTM zone 20N");
    const roles = within(points()).getAllByRole("combobox") as HTMLSelectElement[];
    expect(roles[1].value).toBe("easting");
    expect(roles[2].value).toBe("northing");
  });

  it("keeps a field explicitly cleared by the user across a rename", () => {
    render(<Checker />);
    pick("Northing and easting swapped");
    changeLabel("Projection", "");
    fireEvent.click(screen.getByRole("button", { name: "Rename the file" }));
    fireEvent.change(screen.getByLabelText("File name"), { target: { value: "revised_UTM19N.csv" } });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(labelRow("Projection").textContent).toContain("Not given");
  });

  it("draws an assumed local grid on its own grid instead of the map", () => {
    render(<Checker />);
    pick("Assumed local grid");
    expect(screen.queryByTestId("map")).toBeNull();
    expect(screen.getByRole("img", { name: /12 points drawn on the file's own grid/ })).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Report" })).queryByRole("button", { name: "Show on map" })).toBeNull();
  });

  it("uses a measured ellipsoidal height ahead of H and converts a labelled generic height", () => {
    const geoid = loadTestGeoid();
    const preview = (columns: string, heights: string) => {
      const a = analyze(`# NAD83(CSRS) v8 epoch 2010.0 UTM 19N CGVD2013\nPoint,Northing,Easting,${columns}\nP1,5092704.8,682618.2,${heights}`);
      const result = check(a, { geoid });
      const input = { ...a, points: result.points, geoid };
      return <WhatIf input={input} result={result} preview={null} onPreview={() => {}} onAccept={() => {}} />;
    };
    const { rerender } = render(preview("Orthometric height,Ellipsoidal height", "90,70"));
    expect(screen.getByText(/at 70 m$/)).toBeTruthy();
    rerender(preview("Height", "90"));
    const h = (90 + geoidAt(geoid, -66.6431, 45.9636)!).toFixed(0);
    expect(screen.getByText(new RegExp(`at ${h} m$`))).toBeTruthy();
    expect(screen.getByText(/turned into ellipsoidal heights/)).toBeTruthy();
  });

  it("keeps projection scale available for CGVD28 without printing a ground distance", () => {
    render(<Checker />);
    pick("New Brunswick Stereographic by EPSG code");
    const wi = screen.getByRole("region", { name: "What if" });
    expect(within(wi).getByText("Scale factor, k")).toBeTruthy();
    expect(within(wi).queryByText("Combined factor")).toBeNull();
  });

  it("previews another projection and accepts it", () => {
    render(<Checker />);
    pick("Survey export, label in the file name");
    openTab(/^Label$/);
    const wi = screen.getByRole("region", { name: "What if" });
    expect(within(wi).getByText(/Scale factor, k/)).toBeTruthy();
    expect(within(wi).getByText(/ground distance needs an ellipsoidal height/)).toBeTruthy();
    fireEvent.change(within(wi).getByLabelText(/another projection/), { target: { value: "utm20n" } });
    fireEvent.click(within(wi).getByRole("button", { name: "Use UTM zone 20N" }));
    expect(labelRow("Projection").textContent).toContain("UTM zone 20N");
  });

  it("makes rows beyond the first 500 reachable and resets the page for a new file", () => {
    render(<Checker />);
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    const rows = Array.from({ length: 501 }, (_, i) => `P${i + 1},5091234,681234`);
    fireEvent.change(screen.getByLabelText("File contents"), { target: { value: ["# NAD83(CSRS) UTM zone 20N metres", "Point,Northing,Easting", ...rows].join("\n") } });
    fireEvent.click(screen.getByRole("button", { name: "Next rows" }));
    expect(within(points()).getByText("P501")).toBeTruthy();
    expect(within(points()).getByText("Row 501 of 501")).toBeTruthy();
    fireEvent.keyDown(within(points()).getByRole("group", { name: "Rows of the file" }), { key: "ArrowDown" });
    expect(within(points()).getByText("P501").closest("tr")?.className).toContain("sel");
    fireEvent.click(screen.getByRole("button", { name: "Previous rows" }));
    expect(within(points()).getByText("P1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next rows" }));
    pick("Some points rounded");
    expect(within(points()).queryByRole("button", { name: "Next rows" })).toBeNull();
  });

  it("lists flagged rows and zooms the map to one", () => {
    render(<Checker />);
    pick("Some points rounded");
    const rows = points();
    // Every row is listed; the filter narrows it to the two with findings.
    expect(within(rows).getAllByRole("row")).toHaveLength(13);
    fireEvent.click(within(rows).getByLabelText(/Only rows with findings \(2 of 12\)/));
    expect(within(rows).getAllByRole("row")).toHaveLength(3);
    fireEvent.click(within(rows).getByRole("button", { name: /Show line 7 on the map/ }));
    expect(within(rows).getAllByRole("row")[1].className).toContain("sel");
  });

  it("keeps the latest selection when a previous file finishes loading", async () => {
    render(<Checker />);
    let finish!: (text: string) => void;
    const pending = new Promise<string>((resolve) => { finish = resolve; });
    const file = { name: "old.csv", text: () => pending };
    fireEvent.change(screen.getByLabelText("Open a file"), { target: { files: [file] } });
    pick("Some points rounded");
    await act(async () => finish("Point,Northing,Easting\nOLD,5091234,681234"));
    expect(screen.queryByText("old.csv")).toBeNull();
    expect(screen.getByText("12 points")).toBeTruthy();
  });

  it("reports an unreadable or empty file and preserves the open points", async () => {
    render(<Checker />);
    pick("Some points rounded");
    const input = screen.getByLabelText("Open a file");
    const read = vi.fn().mockRejectedValueOnce(new Error("unavailable")).mockResolvedValueOnce("  ");
    const file = { name: "field.csv", text: read };
    fireEvent.change(input, { target: { files: [file] } });
    expect((await screen.findByRole("alert")).textContent).toContain("field.csv");
    expect(screen.getByText("12 points")).toBeTruthy();
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText(/field.csv is empty/)).toBeTruthy();
    pick("Northing and easting swapped");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("checks text pasted anywhere on the page, but leaves pasting into a field alone", () => {
    render(<Checker />);
    const paste = (target: Element, text: string) => {
      const e = new Event("paste", { bubbles: true, cancelable: true });
      Object.assign(e, { clipboardData: { files: [], getData: () => text } });
      act(() => { target.dispatchEvent(e); });
      return e;
    };
    expect(paste(document.body, "  ").defaultPrevented).toBe(false);
    paste(document.body, "1,5091234.123,681234.567,12.300,IP\n2,5091240.001,681250.112,12.950,CP");
    expect(screen.getByText("Pasted text")).toBeTruthy();
    expect(within(points()).getAllByRole("row")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Edit the text" }));
    expect(paste(screen.getByLabelText("File contents"), "9,1,2").defaultPrevented).toBe(false);
    expect(within(points()).getAllByRole("row")).toHaveLength(3);
  });

  it("steps through the points with the arrow keys and offers a right-click menu on a row", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<Checker />);
    pick("Some points rounded");
    const table = within(points()).getByRole("group", { name: "Rows of the file" });
    const row = (i: number) => within(points()).getAllByRole("row")[i];
    fireEvent.keyDown(table, { key: "ArrowDown" });
    expect(row(1).className).toContain("sel");
    fireEvent.keyDown(table, { key: "ArrowDown" });
    expect(row(1).className).not.toContain("sel");
    expect(row(2).className).toContain("sel");
    fireEvent.keyDown(table, { key: "ArrowUp" });
    expect(row(1).className).toContain("sel");

    fireEvent.contextMenu(row(3), { clientX: 120, clientY: 300 });
    const menu = screen.getByRole("menu", { name: /^Line \d+$/ });
    // The first item has the focus, and the arrow keys move through the rest.
    expect(document.activeElement?.textContent).toBe("Find on the map");
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("Copy the row as in the file");
    fireEvent.click(document.activeElement!);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/^\S+,[\d.]+,[\d.]+/));
    expect(await screen.findByText(/^Copied the row: /)).toBeTruthy();

    fireEvent.contextMenu(row(3), { clientX: 120, clientY: 300 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Find on the map" }));
    expect(row(3).className).toContain("sel");
    fireEvent.contextMenu(row(2), { clientX: 120, clientY: 300 });
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("copies the original record with its delimiters, quotes and spacing", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const source = 'P01, 5091234.100,681234.500,"iron, 3"" cap"';
    render(<Checker />);
    fireEvent.click(screen.getByRole("button", { name: "Paste text" }));
    fireEvent.change(screen.getByLabelText("File contents"), { target: { value: `# survey\nPoint,Northing,Easting,Code\n${source}` } });
    fireEvent.contextMenu(within(points()).getAllByRole("row")[1]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy the row as in the file" }));
    expect(writeText).toHaveBeenCalledWith(source);
    expect(await screen.findByText(/^Copied the row/)).toBeTruthy();
  });

  it("blocks conversion until misplaced points are fixed, then downloads the converted file", async () => {
    render(<Checker />);
    pick("Northing and easting swapped");
    openTab(/^Download/);
    const ex = screen.getByRole("region", { name: "Export" });
    const target = within(ex).getByLabelText("Convert coordinates to") as HTMLSelectElement;
    expect(target.disabled).toBe(true);
    expect(within(ex).getByText(/R02 says the points may be misplaced/)).toBeTruthy();
    fireEvent.click(within(screen.getByRole("region", { name: "Report" })).getByRole("button", { name: "Swap northing and easting" }));
    openTab(/^Download/);
    expect(target.disabled).toBe(false);
    fireEvent.change(target, { target: { value: "geographic" } });
    fireEvent.click(within(ex).getByText("Preview", { selector: "summary" }));
    expect((await within(ex).findByLabelText("Export preview")).textContent).toContain("Point,Latitude,Longitude,Height,Code");

    const blobs: Blob[] = [];
    const create = vi.fn((b: Blob) => { blobs.push(b); return "blob:x"; });
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Download checked CSV" }));
    expect(click).toHaveBeenCalled();
    const text = await blobs[0].text();
    expect(text).toMatch(/^# Coordinate file checked with geo\.leohong\.dev on \d{4}-\d\d-\d\d\n/);
    expect(text).toContain("# Projection: geographic (latitude and longitude, degrees)");
    expect(text).toMatch(/\n101,45\.95810\d{4},-66\.65\d{7},/);
    click.mockRestore();
  });

  it("drops a chosen conversion once it becomes blocked again", async () => {
    render(<Checker />);
    pick("Northing and easting swapped");
    openTab(/^Download/);
    const ex = screen.getByRole("region", { name: "Export" });
    const swap = () => fireEvent.click(within(points()).getByRole("button", { name: "Swap northing and easting" }));
    swap();
    fireEvent.change(within(ex).getByLabelText("Convert coordinates to"), { target: { value: "geographic" } });
    // Converting to latitude and longitude already gives them, so the extra column isn't offered.
    expect(within(ex).queryByLabelText("Add decimal latitude and longitude")).toBeNull();
    swap(); // swapped back: R02 blocks conversion, so the file keeps its own grid values
    expect((within(ex).getByLabelText("Convert coordinates to") as HTMLSelectElement).value).toBe("");
    expect(within(ex).getByLabelText("Add decimal latitude and longitude")).toBeTruthy();
    fireEvent.click(within(ex).getByText("Preview", { selector: "summary" }));
    expect((await within(ex).findByLabelText("Export preview")).textContent).not.toContain("Latitude");
  });
});
