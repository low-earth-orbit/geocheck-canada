import { describe, expect, it } from "vitest";
import { keyCaps, matchShortcut, type Shortcut } from "./shortcuts";

const run = () => {};
const list: Shortcut[] = [
  { keys: "?", label: "Help", group: "Anywhere", run },
  { keys: "/", label: "Search", group: "Map", run },
  { keys: "+", label: "Zoom in", group: "Map", run },
  { keys: "mod+s", label: "Download", group: "Checker", run },
  { keys: "mod+o", label: "Open", group: "Checker", run, when: false },
  { keys: "Escape", label: "Show all points", group: "Checker", run },
  { keys: "Enter", label: "Read the centre", group: "Map" }, // listed only
];
const hit = (...a: Parameters<typeof matchShortcut>) => matchShortcut(...a)?.label;

describe("matchShortcut", () => {
  it("matches single keys, with or without Shift for zoom", () => {
    expect(hit(list, { key: "/" })).toBe("Search");
    expect(hit(list, { key: "?" })).toBe("Help");
    expect(hit(list, { key: "=" })).toBe("Zoom in");
    expect(hit(list, { key: "+" })).toBe("Zoom in");
    expect(hit(list, { key: "x" })).toBeUndefined();
  });

  it("takes a Mac's delete key (Backspace) as Delete, and neither while typing", () => {
    const del: Shortcut[] = [{ keys: "Delete", label: "Delete", group: "Map", run }];
    expect(hit(del, { key: "Delete" })).toBe("Delete");
    expect(hit(del, { key: "Backspace" })).toBe("Delete");
    expect(hit(del, { key: "Backspace" }, { typing: true })).toBeUndefined();
  });

  it("gives the arrows to the map when it has the focus, unless a shortcut asks for them there", () => {
    const nudge: Shortcut[] = [{ keys: "ArrowLeft", label: "Nudge", group: "Map", run, onMap: true }, { keys: "ArrowRight", label: "Step", group: "Map", run }];
    expect(hit(nudge, { key: "ArrowLeft" }, { onMap: true })).toBe("Nudge");
    expect(hit(nudge, { key: "ArrowRight" }, { onMap: true })).toBeUndefined();
    expect(hit(nudge, { key: "ArrowRight" })).toBe("Step");
  });

  it("leaves typing alone, but Ctrl or ⌘ shortcuts still work in a field", () => {
    expect(hit(list, { key: "/" }, { typing: true })).toBeUndefined();
    expect(hit(list, { key: "Escape" }, { typing: true })).toBeUndefined();
    expect(hit(list, { key: "s", ctrlKey: true }, { typing: true })).toBe("Download");
    expect(hit(list, { key: "S", metaKey: true })).toBe("Download");
    // A plain S is just a letter, and Alt combinations belong to the browser.
    expect(hit(list, { key: "s" })).toBeUndefined();
    expect(hit(list, { key: "s", ctrlKey: true, altKey: true })).toBeUndefined();
  });

  it("skips shortcuts that are switched off, hidden or only listed", () => {
    expect(hit(list, { key: "o", ctrlKey: true })).toBeUndefined();
    expect(hit(list, { key: "Enter" })).toBeUndefined();
    // Single characters can be turned off; named keys and Ctrl shortcuts stay.
    expect(hit(list, { key: "/" }, { singleKeys: false })).toBeUndefined();
    expect(hit(list, { key: "Escape" }, { singleKeys: false })).toBe("Show all points");
    expect(hit(list, { key: "s", ctrlKey: true }, { singleKeys: false })).toBe("Download");
  });

  it("lets the map handle its own zoom and arrow keys when it has the focus", () => {
    expect(hit(list, { key: "+" }, { onMap: true })).toBeUndefined();
    expect(hit(list, { key: "/" }, { onMap: true })).toBe("Search");
  });
});

describe("keyCaps", () => {
  it("writes shortcuts the way the keyboard shows them", () => {
    expect(keyCaps("mod+s", true)).toEqual(["⌘", "S"]);
    expect(keyCaps("mod+s", false)).toEqual(["Ctrl", "S"]);
    expect(keyCaps("ArrowLeft", false)).toEqual(["←"]);
    expect(keyCaps("Escape", false)).toEqual(["Esc"]);
    expect(keyCaps("-", false)).toEqual(["−"]);
    expect(keyCaps("?", false)).toEqual(["?"]);
  });
});
