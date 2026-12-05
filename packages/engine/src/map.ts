import { nextFloat, nextInt, pickWeighted, seedRng, type RngState } from "./rng.js";
import type { ActMap, MapNode, MarketModifiers, RoomType } from "./types.js";

export const FLOORS_PER_ACT = 15;

/**
 * Generate an act map: a web of paths, floor by floor.
 * Floor 1 is all fights, floor 8 is treasure, floor 14 is rest, floor 15 is the boss.
 * The map depends only on the seed and act, so every player on a seed sees the same map.
 */
export function generateMap(seed: string, act: number, modifiers: MarketModifiers, ascension: number): ActMap {
  const rng = seedRng(seed, `map:${act}`);
  const nodes: Record<string, MapNode> = {};
  const floors: MapNode[][] = [];

  for (let floor = 1; floor <= FLOORS_PER_ACT; floor++) {
    const width = floor === FLOORS_PER_ACT ? 1 : nextInt(rng, 2, 4);
    const row: MapNode[] = [];
    for (let lane = 0; lane < width; lane++) {
      const node: MapNode = { id: `${act}-${floor}-${lane}`, floor, lane, type: roomFor(rng, floor, ascension), next: [] };
      row.push(node);
      nodes[node.id] = node;
    }
    floors.push(row);
  }

  // Connect each floor to the next. Every node gets at least one exit and every
  // node on the next floor gets at least one entrance.
  for (let f = 0; f < floors.length - 1; f++) {
    const cur = floors[f]!;
    const nxt = floors[f + 1]!;
    for (const node of cur) {
      const j = scaleLane(node.lane, cur.length, nxt.length);
      addEdge(node, nxt[j]!);
      if (nxt.length > 1 && nextFloat(rng) < 0.4) {
        const k = Math.min(nxt.length - 1, Math.max(0, j + (nextFloat(rng) < 0.5 ? -1 : 1)));
        addEdge(node, nxt[k]!);
      }
    }
    for (const target of nxt) {
      if (!cur.some((n) => n.next.includes(target.id))) {
        const from = cur[scaleLane(target.lane, nxt.length, cur.length)]!;
        addEdge(from, target);
      }
    }
  }

  // A big market move puts one Market Event room mid-act.
  if (modifiers.bigMover) {
    const row = floors[6]!; // floor 7
    const node = row[nextInt(rng, 0, row.length - 1)]!;
    node.type = "market_event";
  }

  for (const n of Object.values(nodes)) n.next.sort();
  return { act, floors: FLOORS_PER_ACT, nodes };
}

function roomFor(rng: RngState, floor: number, ascension: number): RoomType {
  if (floor === 1) return "fight";
  if (floor === 8) return "treasure";
  if (floor === FLOORS_PER_ACT - 1) return "rest";
  if (floor === FLOORS_PER_ACT) return "boss";
  const early = floor < 5;
  const eliteWeight = early ? 0 : ascension >= 1 ? 18 : 12;
  return pickWeighted<RoomType>(rng, [
    { item: "fight", weight: 45 },
    { item: "event", weight: 20 },
    { item: "elite", weight: eliteWeight },
    { item: "shop", weight: floor < 3 ? 0 : 10 },
    { item: "rest", weight: early ? 0 : 12 },
  ]);
}

function scaleLane(lane: number, from: number, to: number): number {
  if (from <= 1 || to <= 1) return 0;
  return Math.round((lane * (to - 1)) / (from - 1));
}

function addEdge(a: MapNode, b: MapNode): void {
  if (!a.next.includes(b.id)) a.next.push(b.id);
}

export function startNodes(map: ActMap): MapNode[] {
  return Object.values(map.nodes)
    .filter((n) => n.floor === 1)
    .sort((a, b) => a.lane - b.lane);
}
