// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadTestGeoid } from "@/lib/geo/geoid.fixture";
import { emptyJob, JOB_KEY, type Job } from "@/lib/cogo/job";
import { COGO_IMPORT_KEY, cogoCsv, type CogoImport } from "@/lib/cogo/output";
import { COGO_SAMPLES } from "@/lib/cogo/samples";

vi.mock("@/lib/geo/geoid", async (orig) => ({ ...(await orig<object>()), loadGeoid: () => Promise.resolve(loadTestGeoid()) }));

import { Cogo } from "./Cogo";

const sample = (id: string) => COGO_SAMPLES.find((s) => s.id === id)!.make();
const withJob = (j: Job) => localStorage.setItem(JOB_KEY, JSON.stringify(j));

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("COGO page", () => {
  it("opens a blank job without errors and asks for what's missing once a leg is typed", () => {
    const { container } = render(<Cogo />);
    expect(container.querySelectorAll(".field-error, .needed, [aria-invalid=true]")).toHaveLength(0);
    // A new point's blank fields wait until they're left, rather than going red as soon as the name is typed.
    fireEvent.click(screen.getByRole("button", { name: "Add a point" }));
    fireEvent.change(screen.getByLabelText("Point 1 name"), { target: { value: "A" } });
    expect(container.querySelectorAll(".field-error")).toHaveLength(0);
    fireEvent.blur(screen.getByLabelText("Point 1 easting"));
    expect(screen.getByText("Enter an easting.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Leg 1 distance"), { target: { value: "100" } });
    expect(screen.getByText("Choose the start point.")).toBeTruthy();
    expect(container.querySelectorAll(".lf-table .needed").length).toBeGreaterThan(0);
  });

  it("keeps the job open after a failed save and clears the warning when saving works", () => {
    const save = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("full"); });
    try {
      render(<Cogo />);
      expect(screen.getByRole("alert").textContent).toContain("couldn’t save this job");
      fireEvent.change(screen.getByLabelText("Load a sample"), { target: { value: "traverse" } });
      expect(screen.queryByText(/couldn’t save this job/)).toBeNull();
      expect(JSON.parse(localStorage.getItem(JOB_KEY)!).points).toHaveLength(4);
    } finally { save.mockRestore(); }
  });

  it("runs the sample traverse, echoes angles as d°m′s″ and adjusts with undo", async () => {
    render(<Cogo />);
    fireEvent.change(screen.getByLabelText("Load a sample"), { target: { value: "traverse" } });
    const tv = screen.getByRole("tabpanel", { name: "Traverse" });
    expect(within(tv).getByText("= 235°00′02″")).toBeTruthy();
    expect(within(tv).getByText(/\+3\.23″/)).toBeTruthy();
    expect(within(tv).getByText(/Precision 1 : 9\d,\d{3}/)).toBeTruthy();
    fireEvent.click(within(tv).getByRole("button", { name: /Balance the angles and adjust/ }));
    expect(within(tv).getByText(/Each of the 5 angles corrected by −0\.65″/)).toBeTruthy();
    expect(within(tv).getAllByText("Adjusted E").length).toBe(1);
    fireEvent.click(within(tv).getByRole("button", { name: "Undo the adjustment" }));
    expect(within(tv).queryByText("Adjusted E")).toBeNull();
    // Saved for next time.
    await waitFor(() => expect(JSON.parse(localStorage.getItem(JOB_KEY)!).points).toHaveLength(4));
  });

  it("puts a leg's Delete last and in red, and offers Clear for the only leg", () => {
    render(<Cogo />);
    fireEvent.click(screen.getByRole("button", { name: "Actions for leg 1" }));
    const clear = screen.getByRole("menuitem", { name: "Clear leg 1" });
    expect(clear.className).toBe("danger");
    fireEvent.click(clear);
    fireEvent.change(screen.getByLabelText("Load a sample"), { target: { value: "traverse" } });
    fireEvent.click(screen.getByRole("button", { name: "Actions for leg 2" }));
    const items = screen.getAllByRole("menuitem");
    expect(items.at(-1)!.getAttribute("aria-label")).toBe("Delete leg 2");
    expect(items.filter((b) => b.className === "danger")).toHaveLength(1);
    fireEvent.click(screen.getByRole("menuitem", { name: "Insert a leg below" }));
    expect(screen.getByLabelText("Leg 3 distance")).toHaveProperty("value", "");
  });

  it("marks a computed point copied as known without a warning, and warns once the station moves away from it", () => {
    const { container } = render(<Cogo />);
    fireEvent.change(screen.getByLabelText("Load a sample"), { target: { value: "traverse" } });
    const copy = screen.getAllByRole("button", { name: /^Copy .+ as a known point$/ })[0];
    const name = copy.getAttribute("aria-label")!.replace(/^Copy (.+) as a known point$/, "$1");
    fireEvent.click(copy);
    const row = () => [...container.querySelectorAll<HTMLTableRowElement>(".cogo-computed tbody tr")].find((r) => r.cells[0].firstChild?.textContent?.trim() === name)!;
    expect(within(row()).getByText("Copied to known points.")).toBeTruthy();
    expect(within(row()).queryByRole("button")).toBeNull();
    expect(container.querySelectorAll(".cogo-computed .field-error")).toHaveLength(0);
    // The first leg changes, the station moves, and the known copy no longer matches it.
    const dist = screen.getByLabelText("Leg 1 distance") as HTMLInputElement;
    fireEvent.change(dist, { target: { value: String(+dist.value + 1) } });
    expect(within(row()).getByText(`The known point ${name} has other coordinates; the known one is used.`)).toBeTruthy();
  });

  it("shows the ground-as-grid mistake as a large misclosure that clears when the label is fixed", () => {
    withJob(sample("ground-as-grid"));
    render(<Cogo />);
    const tv = screen.getByRole("tabpanel", { name: "Traverse" });
    const big = within(tv).getByText(/^0\.[2-9]\d\d m toward/);
    expect(big).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change distances" }));
    fireEvent.click(screen.getByLabelText(/Ground horizontal/));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(within(tv).getByText(/^0\.03\d m toward/)).toBeTruthy();
  });

  it("warns when the coordinates and distances use different feet", () => {
    const j = emptyJob();
    j.label = { ...j.label, coordUnits: "ft", distUnits: "usft" };
    withJob(j);
    render(<Cogo />);
    expect(screen.getByText(/Coordinates are in international feet but distances are in US survey feet/)).toBeTruthy();
  });

  it("blocks ground work when the height type is unknown", () => {
    const j = sample("traverse");
    j.label = { ...j.label, heights: "" };
    withJob(j);
    render(<Cogo />);
    const tv = screen.getByRole("tabpanel", { name: "Traverse" });
    expect(within(tv).getByText(/The height type isn't given/)).toBeTruthy();
  });

  it("turns CGVD2013 heights into h with CGG2013a and prints the convergence sign rule", async () => {
    const j = sample("traverse");
    j.label = { ...j.label, heights: "CGVD2013" };
    withJob(j);
    render(<Cogo />);
    fireEvent.click(screen.getByRole("tab", { name: "Inverse" }));
    const inv = screen.getByRole("tabpanel", { name: "Inverse" });
    await waitFor(() => expect(within(inv).getByText(/^A: h = H \+ N = 96\.200 \+ \(/)).toBeTruthy());
    expect(within(inv).getAllByText(/CGG2013a/).length).toBeGreaterThan(0);
    expect(within(inv).getByText(/Convergence γ is positive when grid north is east of true north/)).toBeTruthy();
  });

  it("restores a label-only job and closes its editor when a sample is loaded", () => {
    const j = emptyJob();
    j.label.epoch = "2010.0";
    withJob(j);
    render(<Cogo />);
    fireEvent.click(screen.getByRole("button", { name: "Change frame" }));
    fireEvent.change(screen.getByLabelText("Epoch"), { target: { value: "2020.0" } });
    fireEvent.change(screen.getByLabelText("Load a sample"), { target: { value: "traverse" } });
    expect(screen.queryByLabelText("Epoch")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Restore the previous job" }));
    expect(JSON.parse(localStorage.getItem(JOB_KEY)!).label.epoch).toBe("2010.0");
  });

  it("keeps a conflicting paste available to correct and preserves traverse units on a matching paste", () => {
    const j = sample("traverse");
    j.label.distUnits = "ch";
    withJob(j);
    render(<Cogo />);
    fireEvent.click(screen.getByRole("button", { name: "Paste points" }));
    const input = screen.getByLabelText(/Points to add/);
    const point = { name: "NEW", code: "", en: [2506200, 7494400] as [number, number], computed: false };
    const csv = cogoCsv({ ...j, label: { ...j.label, coordUnits: "ft" } }, [point]);
    fireEvent.change(input, { target: { value: csv } });
    fireEvent.click(screen.getByRole("button", { name: "Add these points" }));
    expect(screen.getByRole("alert").textContent).toContain("Check the coordinate units");
    expect(input).toHaveProperty("value", csv);
    expect(JSON.parse(localStorage.getItem(JOB_KEY)!)).toEqual(j);

    fireEvent.change(input, { target: { value: cogoCsv(j, [point]) } });
    fireEvent.click(screen.getByRole("button", { name: "Add these points" }));
    const saved: Job = JSON.parse(localStorage.getItem(JOB_KEY)!);
    expect(saved.points.at(-1)?.name).toBe("NEW");
    expect(saved.label.distUnits).toBe("ch");
  });

  it("takes points handed over by the checker once, and can restore the job they replaced", async () => {
    withJob(sample("curved-lot"));
    const imp: CogoImport = {
      source: "the checker (job.csv)",
      label: { projection: "utm19n", frame: "NAD83(CSRS)", coordUnits: "m", heights: "h" },
      points: [{ name: "1", e: 682618.2, n: 5092702.1, h: 10 }, { name: "2", e: 682718.2, n: 5092802.1, h: 12 }],
    };
    sessionStorage.setItem(COGO_IMPORT_KEY, JSON.stringify(imp));
    render(<Cogo />, { reactStrictMode: true });
    expect(await screen.findByText(/2 points from the checker \(job\.csv\)/)).toBeTruthy();
    expect(sessionStorage.getItem(COGO_IMPORT_KEY)).toBeNull();
    const inv = screen.getByRole("tabpanel", { name: "Inverse" });
    expect(within(inv).getByText("141.421 m")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restore the previous job" }));
    expect(screen.getByLabelText("Point 1 name")).toHaveProperty("value", "100");
  });
});
