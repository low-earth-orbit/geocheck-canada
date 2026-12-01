// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadTestGeoid } from "@/lib/geo/geoid.fixture";
import { emptyJob, JOB_KEY, type Job } from "@/lib/cogo/job";
import { COGO_IMPORT_KEY, type CogoImport } from "@/lib/cogo/output";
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

  it("takes points handed over by the checker once, and can restore the job they replaced", async () => {
    withJob(sample("curved-lot"));
    const imp: CogoImport = {
      source: "the checker (job.csv)",
      label: { projection: "utm19n", frame: "NAD83(CSRS)", coordUnits: "m", heights: "h" },
      points: [{ name: "1", e: 682618.2, n: 5092702.1, h: 10 }, { name: "2", e: 682718.2, n: 5092802.1, h: 12 }],
    };
    sessionStorage.setItem(COGO_IMPORT_KEY, JSON.stringify(imp));
    render(<Cogo />);
    expect(await screen.findByText(/2 points from the checker \(job\.csv\)/)).toBeTruthy();
    expect(sessionStorage.getItem(COGO_IMPORT_KEY)).toBeNull();
    const inv = screen.getByRole("tabpanel", { name: "Inverse" });
    expect(within(inv).getByText("141.421 m")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restore the previous job" }));
    expect(screen.getByLabelText("Point 1 name")).toHaveProperty("value", "100");
  });
});
