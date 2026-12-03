// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCrs } from "@/lib/geo/crs";
import { loadTestGeoid } from "@/lib/geo/geoid.fixture";
import { IMPORT_KEY, STORAGE_KEY, type MapFeature } from "@/lib/mapmode/features";

// MapLibre needs WebGL, which jsdom lacks; the map itself is covered by the browser tests.
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="map" /> }));
// Nothing here may reach NRCan: the geoid and elevation model are stubbed.
vi.mock("@/lib/geo/geoid", async (orig) => ({ ...(await orig<object>()), loadGeoid: () => Promise.resolve(loadTestGeoid()) }));
vi.mock("@/lib/geo/dem", async (orig) => ({ ...(await orig<object>()), openDem: () => Promise.reject(new Error("offline")) }));

import { PointPanel } from "./PointPanel";
import { FeatureList } from "./FeatureList";
import { FindBox } from "./FindBox";
import { MapMode } from "./MapMode";

const utm19 = getCrs("utm19n")!;
const FREDERICTON: [number, number] = [-66.6431, 45.9636];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/map/");
});

describe("PointPanel", () => {
  it("shows grid coordinates, the three heights and the factors", () => {
    render(
      <PointPanel title="Picked point" lonLat={FREDERICTON} crs={utm19} geoid={loadTestGeoid()} heights={{ N: -21.9, H: 8.2, h: -13.7, source: "terrain" }} epoch={2026.9} demKind="dtm" onPin={() => undefined} />,
    );
    expect(screen.getByText("682 618.2 m")).toBeTruthy();
    expect(screen.getByText(/^5 092 70\d\.\d m$/)).toBeTruthy();
    expect(screen.getByText(/45°57′49\.0″ N/)).toBeTruthy();
    expect(screen.getByText("Scale factor")).toBeTruthy();
    expect(screen.getByText(/terrain model, NRCan MRDEM, 30 m/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pin this point" })).toBeTruthy();
  });

  it("warns outside the zone and takes a typed height on a pin", () => {
    const onTyped = vi.fn();
    render(<PointPanel title="Pin P1" lonLat={FREDERICTON} crs={getCrs("utm17n")!} heights={{ loading: true }} epoch={2026.9} demKind="dtm" onTyped={onTyped} />);
    expect(screen.getByText(/outside UTM zone 17N's usual area/)).toBeTruthy();
    expect(screen.getAllByText("loading…", { exact: false }).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Known H (m)"), { target: { value: "12.345" } });
    expect(onTyped).toHaveBeenCalledWith({ H: 12.345 });
    expect(screen.queryByRole("button", { name: "Pin this point" })).toBeNull();
  });
});

describe("FeatureList", () => {
  const line: MapFeature = { id: "a", kind: "line", name: "L1", code: "", coords: [[-66.65, 45.96], [-66.64, 45.96], [-66.64, 45.97]] };
  const shape: MapFeature = { id: "b", kind: "shape", name: "A1", code: "", coords: [[-66.65, 45.96], [-66.64, 45.96], [-66.64, 45.97]] };
  const props = { crs: utm19, selectedId: null, checked: new Set(["a"]), onSelect: vi.fn(), onCheck: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), onShow: vi.fn() };

  it("measures lines and shapes, with ground distances once heights are known", () => {
    const { rerender } = render(<FeatureList {...props} features={[line, shape]} hAt={() => undefined} />);
    expect(screen.getByText(/Length: \d+\.\d\d m on the ellipsoid, \d+\.\d\d m on the grid, ground distance needs heights at 3 more vertices/)).toBeTruthy();
    expect(screen.getByText(/Area: \d+\.\d{4} ha on the ellipsoid, \d+\.\d{4} ha on the grid/)).toBeTruthy();
    rerender(<FeatureList {...props} features={[line, shape]} hAt={() => 1000} />);
    expect(screen.getByText(/Length: .* m at ground level/)).toBeTruthy();
    // Two segments for the line, three for the closed shape.
    expect(screen.getAllByRole("table")[0].querySelectorAll("tbody tr")).toHaveLength(2);
    expect(screen.getAllByRole("table")[1].querySelectorAll("tbody tr")).toHaveLength(3);
  });

  it("counts an area’s missing vertices once and explains the lookup limit", () => {
    const coords: MapFeature["coords"] = Array.from({ length: 201 }, (_, i) => [-66.64 + i / 10000, 45.96]);
    render(<FeatureList {...props} features={[{ ...shape, coords }]} hAt={(_, i) => i === 0 || i === 200 ? undefined : 0} />);
    expect(screen.getByText(/ground distance needs heights at 2 more vertices/)).toBeTruthy();
    expect(screen.getByText(/requests heights for the first 200 vertices/)).toBeTruthy();
  });

  it("renames, ticks and deletes", () => {
    render(<FeatureList {...props} features={[line]} hAt={() => undefined} />);
    // Names are text until Rename opens the fields.
    expect(screen.queryByLabelText("Code")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Rename L1" }));
    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "FENCE" } });
    expect(props.onRename).toHaveBeenCalledWith("a", { code: "FENCE" });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByLabelText("Code")).toBeNull();
    fireEvent.click(screen.getByLabelText("Include L1 in export"));
    expect(props.onCheck).toHaveBeenCalledWith("a", false);
    fireEvent.click(screen.getByRole("button", { name: "Delete L1" }));
    expect(props.onDelete).toHaveBeenCalledWith("a");
  });

  it("puts a row's actions in one menu on phones", () => {
    const onDelete = vi.fn();
    render(<FeatureList {...props} onDelete={onDelete} compact features={[line]} hAt={() => undefined} />);
    expect(screen.queryByRole("button", { name: "Delete L1" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Actions for L1" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename…" }));
    expect(screen.getByLabelText("Name")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Actions for L1" }));
    const del = screen.getByRole("menuitem", { name: "Delete L1" });
    expect(del.className).toBe("danger");
    fireEvent.click(del);
    expect(onDelete).toHaveBeenCalledWith("a");
  });
});

describe("FindBox", () => {
  it("reads pasted coordinates locally and offers every reading", () => {
    const onGo = vi.fn();
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(<FindBox center={FREDERICTON} onGo={onGo} />);
    fireEvent.change(screen.getByLabelText("Go to coordinates or a place"), { target: { value: "682618.2 5092704.8" } });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(onGo).toHaveBeenCalledTimes(1);
    const [lon, lat] = onGo.mock.calls[0][0];
    expect(lon).toBeCloseTo(-66.6431, 4);
    expect(lat).toBeCloseTo(45.9636, 4);
    expect(screen.getByText(/UTM zone 19N/)).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("ignores a late place result after new coordinates have been chosen", async () => {
    let finish!: (result: object) => void;
    vi.stubGlobal("fetch", () => new Promise((resolve) => { finish = resolve; }));
    const onGo = vi.fn();
    render(<FindBox center={FREDERICTON} onGo={onGo} />);
    const field = screen.getByLabelText("Go to coordinates or a place");
    fireEvent.change(field, { target: { value: "Moncton" } });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    fireEvent.click(screen.getByRole("button", { name: /^Search places/ }));
    fireEvent.change(field, { target: { value: "682618.2 5092704.8" } });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    await act(async () => finish({ ok: true, json: async () => [{ title: "Moncton", geometry: { coordinates: [-64.8, 46.13] } }] }));
    expect(onGo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Places from NRCan")).toBeNull();
  });

  it("sends a place name to NRCan only on Search places", async () => {
    const onGo = vi.fn();
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, json: async () => [{ title: "Moncton", geometry: { coordinates: [-64.8, 46.13] } }] });
    vi.stubGlobal("fetch", fetchSpy);
    render(<FindBox center={FREDERICTON} onGo={onGo} />);
    fireEvent.change(screen.getByLabelText("Go to coordinates or a place"), { target: { value: "Moncton" } });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(screen.getByText(/Those aren't coordinates, so nothing was read here/)).toBeTruthy();
    expect(onGo).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Search places (sends “Moncton” to NRCan)" }));
    await waitFor(() => expect(onGo).toHaveBeenCalledWith([-64.8, 46.13], undefined));
    expect(fetchSpy).toHaveBeenCalledWith("https://geolocator.api.geo.ca/geolocation/en/locate?q=Moncton", { signal: expect.any(AbortSignal) });
    expect(screen.getByRole("heading", { name: "Places from NRCan" })).toBeTruthy();
  });
});

describe("MapMode", () => {
  it("shows each tool's tip for its first few uses, then keeps it behind the ? button", async () => {
    render(<MapMode />);
    const tip = () => document.getElementById("mm-hint")!;
    const help = await screen.findByRole("button", { name: "Tips for the Select tool" });
    expect(tip().hidden).toBe(false);
    expect(tip().textContent).toMatch(/Shift snaps/);
    fireEvent.click(help);
    expect(tip().hidden).toBe(true);
    expect(help.getAttribute("aria-expanded")).toBe("false");
    cleanup();

    // Three uses of the Select tool later, the tip waits to be asked for.
    localStorage.setItem("geo.map.tips.v1", JSON.stringify({ select: 3 }));
    render(<MapMode />);
    await screen.findByRole("button", { name: "Tips for the Select tool" });
    expect(tip().hidden).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Point" }));
    expect(tip().textContent).toMatch(/drop a pin/);
  });

  it("keeps map features available to export when the browser cannot save", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: "f", name: "P1", kind: "pin", code: "", coords: [FREDERICTON], typed: { H: 12 } }]));
    // Only the first save of the map's features fails; other settings (such as which tips were seen) still save.
    const realSet = Storage.prototype.setItem;
    let failed = false;
    const save = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === STORAGE_KEY && !failed) { failed = true; throw new Error("full"); }
      realSet.call(this, k, v);
    });
    try {
      render(<MapMode />);
      expect(await screen.findByText(/couldn’t save this map/)).toBeTruthy();
      expect((screen.getByRole("button", { name: "CSV" }) as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "Rename P1" }));
      fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Survey pin" } });
      expect(screen.queryByText(/couldn’t save this map/)).toBeNull();
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)[0].name).toBe("Survey pin");
    } finally { save.mockRestore(); }
  });

  it("brings back stored work and points sent from the checker", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: "x", kind: "pin", name: "P1", code: "IP", coords: [FREDERICTON] }]));
    sessionStorage.setItem(IMPORT_KEY, JSON.stringify({ name: "job.csv", points: [{ id: "101", code: "BM", lonLat: [-66.64, 45.96] }] }));
    render(<MapMode />, { reactStrictMode: true });
    const list = await screen.findByRole("region", { name: "Pins, lines and areas" });
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(2));
    expect(within(list).getAllByRole("listitem").map((li) => li.querySelector(".mm-item-name")?.textContent)).toEqual(["P1", "101"]);
    expect(sessionStorage.getItem(IMPORT_KEY)).toBeNull(); // read once
    expect(screen.getByTestId("map")).toBeTruthy();
  });

  it("reads pins from a shared link and keeps them in this browser", async () => {
    history.replaceState(null, "", "/map/#v=-66.6,45.9,12&pins=-66.64,45.96,BM1,CTRL");
    render(<MapMode />);
    await waitFor(() => expect(screen.getByLabelText("Include BM1 in export")).toBeTruthy());
    await waitFor(() => expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toHaveLength(1));
    // Stored now, so the hash comes off and a reload won't bring back a pin deleted meanwhile.
    expect(location.hash).toBe("");
  });

  it("leaves a shareable address when copying is unavailable", async () => {
    render(<MapMode />);
    fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    expect(await screen.findByText(/Copy the link from your address bar/)).toBeTruthy();
    expect(location.hash).toContain("v=");
  });

  it("shows a selected pin's point and says when the elevation model can't be reached", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: "x", kind: "pin", name: "P1", code: "", coords: [FREDERICTON] }]));
    render(<MapMode />);
    await waitFor(() => screen.getByLabelText("Include P1 in export"));
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.queryByText(/Pin the point to enter a known height/)).toBeNull();
    const point = screen.getByRole("region", { name: "Point" });
    expect(within(point).getByRole("heading", { name: "Pin P1" })).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/elevation model didn't answer/)).toBeTruthy());
    // A typed height stands in for the model.
    fireEvent.change(within(point).getByLabelText("Known H (m)"), { target: { value: "10" } });
    await waitFor(() => expect(within(point).getByText(/^10\.0 m$/)).toBeTruthy());
  });

  it("keeps Base map and Heights from in a Settings pop-up that Esc closes", async () => {
    render(<MapMode />);
    const settings = await screen.findByRole("button", { name: "Settings" });
    expect(screen.getByLabelText("Coordinates in")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Map settings" })).toBeNull();
    fireEvent.click(settings);
    const pop = screen.getByRole("group", { name: "Map settings" });
    fireEvent.click(within(pop).getByLabelText("Surface: trees, buildings (DSM)"));
    expect((within(pop).getByLabelText("Surface: trees, buildings (DSM)") as HTMLInputElement).checked).toBe(true);
    fireEvent.keyDown(pop, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "Map settings" })).toBeNull();
    expect(document.activeElement).toBe(settings);
  });

  it("exports everything until items are unticked", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: "x", kind: "pin", name: "P1", code: "", coords: [FREDERICTON] }]));
    render(<MapMode />);
    await waitFor(() => screen.getByLabelText("Include P1 in export"));
    const ex = screen.getByRole("region", { name: "Export" });
    expect((within(ex).getByRole("button", { name: "CSV" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByLabelText("Include P1 in export"));
    expect((within(ex).getByRole("button", { name: "CSV" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(ex).getByText(/Tick items in the list/)).toBeTruthy();
  });
});
