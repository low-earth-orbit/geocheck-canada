import { describe, expect, it } from "vitest";
import { limiter } from "./limit";

describe("limiter", () => {
  it("never runs more than n jobs at once, and runs them all", async () => {
    const limit = limiter(3);
    let running = 0, peak = 0;
    const job = (v: number) => limit(async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return v;
    });
    const out = await Promise.all(Array.from({ length: 10 }, (_, i) => job(i)));
    expect(out).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(peak).toBe(3);
  });

  it("keeps going after a job fails", async () => {
    const limit = limiter(1);
    const a = limit(() => Promise.reject(new Error("no")));
    const b = limit(() => Promise.resolve(2));
    await expect(a).rejects.toThrow("no");
    await expect(b).resolves.toBe(2);
  });
});
