import { describe, expect, it } from "vitest";
import { hashHex, nextInt, sample, seedRng, shuffle } from "../src/index.js";

describe("rng", () => {
  it("is deterministic per seed and stream", () => {
    const a = seedRng("abc", "x");
    const b = seedRng("abc", "x");
    const c = seedRng("abc", "y");
    const seqA = Array.from({ length: 20 }, () => nextInt(a, 0, 1000));
    const seqB = Array.from({ length: 20 }, () => nextInt(b, 0, 1000));
    const seqC = Array.from({ length: 20 }, () => nextInt(c, 0, 1000));
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
  });

  it("has a stable known output (guards against accidental algorithm changes)", () => {
    const s = seedRng("degen", "golden");
    expect(Array.from({ length: 5 }, () => nextInt(s, 0, 99))).toMatchInlineSnapshot(`
      [
        0,
        95,
        16,
        2,
        81,
      ]
    `);
    expect(hashHex("degen")).toMatchInlineSnapshot(`"2408864e3777b9c72a3e595f7360c960"`);
  });

  it("stays in range and covers it", () => {
    const s = seedRng("range", "r");
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const n = nextInt(s, 3, 7);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(7);
      seen.add(n);
    }
    expect([...seen].sort()).toEqual([3, 4, 5, 6, 7]);
  });

  it("shuffles into a permutation and samples distinct items", () => {
    const s = seedRng("shuffle", "s");
    const arr = shuffle(s, Array.from({ length: 30 }, (_, i) => i));
    expect([...arr].sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i));
    const picked = sample(s, ["a", "b", "c", "d"], 3);
    expect(new Set(picked).size).toBe(3);
  });
});
