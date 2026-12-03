/** Storage can be full or disabled. Callers saving work use the result to report unsaved edits. */
export const browserStorage = {
  get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string): boolean {
    try { localStorage.setItem(key, value); return true; } catch { return false; }
  },
};

/** Open the receiving tool only after its points have been stored in this tab. */
export function transferPoints(key: string, data: string, path: "/map/" | "/cogo/", report: (message: string) => void) {
  try {
    sessionStorage.setItem(key, data);
  } catch {
    report("The browser couldn’t transfer these points. Download the CSV to keep a copy.");
    return;
  }
  window.location.assign(path);
}
