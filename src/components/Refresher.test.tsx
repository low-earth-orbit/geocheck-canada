// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Refresher } from "./Refresher";

afterEach(() => {
  cleanup();
  location.hash = "";
});

describe("Refresher", () => {
  it("shows exactly one step at a time", () => {
    render(<Refresher />);
    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toMatch(/ellipsoid is just the shape/);
  });

  it("moves to the next step and updates the readout", async () => {
    render(<Refresher />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "2 Frame" }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(await screen.findByRole("heading", { level: 2, name: /frame is where you pin/ })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(1);
  });

  it("moving the offset slider switches the frame to the NAD83 origin", async () => {
    location.hash = "#frame";
    render(<Refresher />);
    const slider = await screen.findByLabelText("Size of NAD83 offset (exaggerated)");
    expect(screen.getByRole("button", { name: "Centre of mass" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(slider, { target: { value: "90" } });
    expect(screen.getByRole("button", { name: "NAD83 origin" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/exaggerated\)$/, { selector: "b" })).toBeTruthy();
  });

  it("opens the step named in the URL hash", async () => {
    location.hash = "#height";
    render(<Refresher />);
    expect(await screen.findByRole("heading", { level: 2, name: /GNSS gives h, maps want H/ })).toBeTruthy();
    expect(screen.getByText("H, orthometric height = h − N")).toBeTruthy();
  });
});
