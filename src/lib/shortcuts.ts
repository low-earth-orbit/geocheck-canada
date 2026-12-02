/**
 * Keyboard shortcuts: how a key press is matched to a registered shortcut, and how a shortcut is written for people.
 * Only keys people already know from other software are used: Ctrl or ⌘ with a letter, Esc, the arrows, + and −,
 * / for search and ? for the list.
 *
 * `keys` is one of:
 *   "?", "/", "+"             a single key, ignored while typing in a field
 *   "mod+s"                   Ctrl on Windows and Linux, ⌘ on a Mac; works while typing too
 *   "Escape", "Delete", …     a named key, ignored while typing in a field
 */
export type Shortcut = {
  keys: string;
  label: string;
  /** Heading it is listed under in the help window. */
  group: string;
  /** Left out for keys that something else already handles (the browser, the map, a focused control): listed only. */
  run?: (e: KeyPress) => void;
  /** Runs even while the map has the focus, where the arrows and + − otherwise belong to the map. */
  onMap?: boolean;
  /** False keeps it out of the help window (one listed line can stand for several keys). */
  list?: boolean;
  /** False hides and disables the shortcut, for example before a file is open. */
  when?: boolean;
};

export type KeyPress = { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean };

export type MatchOptions = {
  /** The focus is in a text field, select or other form control. */
  typing?: boolean;
  /** Single-character shortcuts are switched on (they can be turned off in the help window). */
  singleKeys?: boolean;
  /** The focus is on the map itself, which already zooms and pans with the keyboard. */
  onMap?: boolean;
};

const MAP_KEYS = new Set(["+", "-", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

/**
 * The key as shortcuts name it: letters in lower case, "=" as "+" and "_" as "-" so zoom works with or without Shift,
 * and Backspace as Delete, because that is the key a Mac keyboard labels "delete".
 */
export function keyName(e: KeyPress): string {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  return k === "=" ? "+" : k === "_" ? "-" : k === "Backspace" ? "Delete" : k;
}

/** The shortcut a key press means, if any. */
export function matchShortcut(list: Shortcut[], e: KeyPress, o: MatchOptions = {}): Shortcut | undefined {
  const active = list.filter((s) => s.run && s.when !== false);
  const k = keyName(e);
  if (e.altKey) return undefined;
  if (e.ctrlKey || e.metaKey) return active.find((s) => s.keys === `mod+${k}`);
  if (o.typing) return undefined;
  // WCAG 2.1.4: shortcuts made of a printable character alone must be possible to turn off.
  if (k.length === 1 && o.singleKeys === false) return undefined;
  if (o.onMap && MAP_KEYS.has(k)) return active.find((s) => s.keys === k && s.onMap);
  return active.find((s) => s.keys === k);
}

const NAMES: Record<string, string> = {
  Escape: "Esc", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Enter: "Enter", Delete: "Delete", "-": "−", Arrows: "← ↑ ↓ →",
};

/** The key caps to show for a shortcut: ["⌘", "S"], ["←"], ["Esc"]. */
export function keyCaps(keys: string, mac: boolean): string[] {
  const cap = (k: string) => NAMES[k] ?? (k.length === 1 ? k.toUpperCase() : k);
  return keys.startsWith("mod+") ? [mac ? "⌘" : "Ctrl", cap(keys.slice(4))] : [cap(keys)];
}
