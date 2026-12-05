import { describe, expect, it } from "vitest";
import { FLOORS_PER_ACT, generateMap, NEUTRAL_MODIFIERS, startNodes } from "../src/index.js";

describe("map", () => {
  for (const seed of ["a", "b", "c", "d", "e", "f"]) {
    it(`is well formed for seed ${seed}`, () => {
      const map = generateMap(seed, 1, NEUTRAL_MODIFIERS, 0);
      const nodes = Object.values(map.nodes);
      expect(nodes.filter((n) => n.floor === FLOORS_PER_ACT).map((n) => n.type)).toEqual(["boss"]);
      expect(nodes.filter((n) => n.floor === 1).every((n) => n.type === "fight")).toBe(true);
      expect(nodes.filter((n) => n.floor === 8).every((n) => n.type === "treasure")).toBe(true);
      expect(nodes.filter((n) => n.floor === 14).every((n) => n.type === "rest")).toBe(true);
      expect(nodes.filter((n) => n.floor < 5).some((n) => n.type === "elite")).toBe(false);

      // Every node is reachable from floor 1, and every node except the boss has an exit to the next floor.
      const reached = new Set(startNodes(map).map((n) => n.id));
      for (let f = 1; f < FLOORS_PER_ACT; f++) {
        for (const n of nodes.filter((x) => x.floor === f)) {
          expect(n.next.length).toBeGreaterThan(0);
          for (const id of n.next) {
            expect(map.nodes[id]!.floor).toBe(f + 1);
            if (reached.has(n.id)) reached.add(id);
          }
        }
      }
      expect(reached.size).toBe(nodes.length);
    });
  }

  it("is deterministic and adds a Market Event room on a big-mover day", () => {
    const a = generateMap("same", 1, NEUTRAL_MODIFIERS, 0);
    expect(generateMap("same", 1, NEUTRAL_MODIFIERS, 0)).toEqual(a);
    const big = generateMap("same", 1, { ...NEUTRAL_MODIFIERS, bigMover: { symbol: "NVDA", changePct: 9 } }, 0);
    expect(Object.values(big.nodes).filter((n) => n.type === "market_event")).toHaveLength(1);
  });
});
