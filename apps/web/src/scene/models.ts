import { tint, type Box } from "./voxel";

/**
 * Voxel characters, authored in code. Units are voxels (VOX metres each), x centered on 0,
 * y up from the floor, +z faces the player. Each model has a body and a head; the head's
 * boxes are relative to the neck so it can bob and tilt on its own.
 */
export const VOX = 0.06;

export interface Model {
  body: Box[];
  head: Box[];
  /** Neck height in voxels. */
  neck: number;
  /** Height of the top of the head in voxels, for name plates. */
  top: number;
}

interface HumanoidOpts {
  suit: string;
  pants: string;
  shoes: string;
  hands: string;
  shirt?: string;
  tie?: string;
  torso?: [number, number, number];
  legH?: number;
  armsUp?: boolean;
}

/** Legs, torso and arms. Returns boxes and the neck height. */
function humanoid(o: HumanoidOpts): { boxes: Box[]; neck: number } {
  const [tw, th, td] = o.torso ?? [12, 12, 7];
  const legH = o.legH ?? 8;
  const hw = tw / 2;
  const b: Box[] = [];
  // shoes + legs
  b.push([-hw + 1, 0, -2, 4, 2, td - 1, o.shoes], [hw - 5, 0, -2, 4, 2, td - 1, o.shoes]);
  b.push([-hw + 1, 2, -td / 2 + 1, 4, legH - 2, td - 2, o.pants], [hw - 5, 2, -td / 2 + 1, 4, legH - 2, td - 2, o.pants]);
  // torso
  b.push([-hw, legH, -td / 2, tw, th, td, o.suit]);
  b.push([-hw, legH, -td / 2, tw, 1, td, tint(o.suit, -0.08)]); // belt line
  if (o.shirt) b.push([-2, legH + th - 6, td / 2, 4, 6, 0.4, o.shirt]);
  if (o.tie) b.push([-1, legH + th - 7, td / 2 + 0.3, 2, 6, 0.4, o.tie], [-1, legH + th - 2, td / 2 + 0.3, 2, 1, 0.5, tint(o.tie, -0.1)]);
  // arms
  if (o.armsUp) {
    b.push([-hw - 3, legH + th - 3, -2, 3, 10, 4, o.suit], [hw, legH + th - 3, -2, 3, 10, 4, o.suit]);
    b.push([-hw - 3, legH + th + 7, -2, 3, 3, 4, o.hands], [hw, legH + th + 7, -2, 3, 3, 4, o.hands]);
  } else {
    b.push([-hw - 3, legH + 2, -2, 3, th - 2, 4, o.suit], [hw, legH + 2, -2, 3, th - 2, 4, o.suit]);
    b.push([-hw - 3, legH - 1, -2, 3, 3, 4, o.hands], [hw, legH - 1, -2, 3, 3, 4, o.hands]);
  }
  return { boxes: b, neck: legH + th };
}

function eyes(y: number, z: number, spread: number, color = "#111", h = 2): Box[] {
  return [
    [-spread - 1, y, z, 2, h, 0.6, color],
    [spread - 1, y, z, 2, h, 0.6, color],
  ];
}

function bearHead(fur: string, muzzle: string, eyeColor: string, size = 1): Box[] {
  const s = (n: number) => n * size;
  const w = s(10);
  const h = s(9);
  const d = s(9);
  const z0 = -d / 2;
  return [
    [-w / 2, 0, z0, w, h, d, fur],
    [-w / 2 - s(0.5), h - s(1), z0 + s(2), s(3), s(3), s(2), fur],
    [w / 2 - s(2.5), h - s(1), z0 + s(2), s(3), s(3), s(2), fur],
    [-w / 2 + s(0.5), h, z0 + s(2.5), s(2), s(1), s(1), tint(fur, 0.15)],
    [w / 2 - s(2.5), h, z0 + s(2.5), s(2), s(1), s(1), tint(fur, 0.15)],
    [-s(2.5), s(1), d / 2, s(5), s(3.5), s(2.5), muzzle],
    [-s(1), s(3), d / 2 + s(2.5), s(2), s(1.2), s(0.6), "#1a1210"],
    ...eyes(s(5), d / 2, s(2.5), eyeColor, s(2)),
    [-s(4), s(7.5), d / 2, s(3), s(0.8), s(0.6), tint(fur, -0.2)],
    [s(1), s(7.5), d / 2, s(3), s(0.8), s(0.6), tint(fur, -0.2)],
  ];
}

export const MODELS: Record<string, () => Model> = {
  bear_cub: () => {
    const { boxes, neck } = humanoid({ suit: "#7a4a2a", pants: "#5d3920", shoes: "#2a1a10", hands: "#8c5a34", shirt: "#f1ead8", tie: "#e0402f" });
    return { body: boxes, head: bearHead("#8c5a34", "#d9b68c", "#111"), neck, top: neck + 11 };
  },
  great_bear: () => {
    const { boxes, neck } = humanoid({
      suit: "#26202a",
      pants: "#1b161e",
      shoes: "#0d0a0e",
      hands: "#3a2a22",
      shirt: "#c9a227",
      tie: "#9e1b1b",
      torso: [16, 14, 9],
      legH: 9,
    });
    // gold chain
    boxes.push([-6, neck - 4, 4.5, 12, 1, 0.6, "#ffcf3a"], [-1, neck - 7, 4.6, 2, 3, 0.6, "#ffcf3a"]);
    const head = bearHead("#3a2a22", "#8a6a50", "#ff3b2f", 1.25);
    // crown
    head.push([-5, 11.5, -2, 10, 2, 4, "#ffcf3a"], [-5, 13.5, -2, 2, 2, 4, "#ffcf3a"], [-1, 13.5, -2, 2, 3, 4, "#ffcf3a"], [3, 13.5, -2, 2, 2, 4, "#ffcf3a"]);
    head.push([-0.5, 12, 2, 1, 1, 0.5, "#e0402f"]);
    return { body: boxes, head, neck, top: neck + 17 };
  },
  paper_hands: () => {
    const { boxes, neck } = humanoid({ suit: "#cfd8e3", pants: "#8a96a8", shoes: "#3a3f48", hands: "#f7f3e8", shirt: "#ffffff", torso: [10, 11, 6], armsUp: true });
    // sheets of paper in each raised hand
    boxes.push([-11, neck + 8, -0.5, 6, 7, 0.4, "#ffffff"], [5, neck + 9, -0.5, 6, 7, 0.4, "#ffffff"]);
    boxes.push([-10, neck + 12, -0.2, 4, 0.6, 0.5, "#9aa6b8"], [6, neck + 13, -0.2, 4, 0.6, 0.5, "#9aa6b8"]);
    const skin = "#f2d6b0";
    const head: Box[] = [
      [-4, 0, -4, 8, 8, 8, skin],
      [-4, 8, -4, 8, 1, 8, "#e8c547"],
      ...eyes(4, 4, 2, "#ffffff", 2.5),
      [-2.4, 4.6, 4.5, 0.8, 0.8, 0.3, "#111"],
      [1.6, 4.6, 4.5, 0.8, 0.8, 0.3, "#111"],
      [-1.5, 1.5, 4, 3, 1, 0.6, "#7a2a20"],
      [3.5, 5, 3, 1, 2, 1, "#7fd3ff"], // sweat drop
    ];
    return { body: boxes, head, neck, top: neck + 18 };
  },
  panic_seller: () => {
    const { boxes, neck } = humanoid({ suit: "#5b6270", pants: "#3a3f48", shoes: "#1b1d22", hands: "#e7b48f", shirt: "#ffffff", tie: "#2f6fe0" });
    // phone in hand
    boxes.push([7, 10, 1, 2, 4, 1, "#111"], [7.3, 11, 2.01, 1.4, 2.5, 0.2, "#39ff88"]);
    const skin = "#e98a6a";
    const head: Box[] = [
      [-4.5, 0, -4, 9, 9, 8, skin],
      // spiky hair
      [-4.5, 9, -4, 9, 1, 8, "#2a2018"],
      [-4, 10, -3, 2, 3, 2, "#2a2018"],
      [-1, 10, -2, 2, 4, 2, "#2a2018"],
      [2, 10, -3, 2, 3, 2, "#2a2018"],
      ...eyes(5, 4, 2, "#ffffff", 2.5),
      [-2.5, 5.7, 4.5, 1, 1, 0.3, "#111"],
      [1.5, 5.7, 4.5, 1, 1, 0.3, "#111"],
      [-1.5, 1.2, 4, 3, 2.5, 0.6, "#3a0a08"], // screaming mouth
    ];
    return { body: boxes, head, neck, top: neck + 14 };
  },
  fud_spreader: () => {
    const cloak = "#5a3a8a";
    const { boxes, neck } = humanoid({ suit: cloak, pants: tint(cloak, -0.1), shoes: "#1b1424", hands: "#c9a0e0", torso: [12, 12, 8] });
    // robe skirt
    boxes.push([-7, 0, -4.5, 14, 8, 9, tint(cloak, -0.05)]);
    // megaphone
    boxes.push([6, 15, 2, 2, 2, 3, "#ff8c2a"], [5.5, 14.5, 5, 3, 3, 2, "#ff8c2a"], [5, 14, 7, 4, 4, 1, "#ffb35a"]);
    const head: Box[] = [
      [-5, 0, -5, 10, 10, 10, cloak],
      [-5, 10, -4, 10, 2, 8, tint(cloak, 0.05)],
      [-3.5, 1, 4.6, 7, 7, 0.5, "#140c1e"], // hood shadow
      ...eyes(4.5, 5.2, 1.6, "#ff5af0", 1.2),
    ];
    return { body: boxes, head, neck, top: neck + 13 };
  },
  leverage_shark: () => {
    const { boxes, neck } = humanoid({ suit: "#1f2d4a", pants: "#162036", shoes: "#0c111d", hands: "#6f8aa6", shirt: "#ffffff", tie: "#ffcf3a", torso: [14, 13, 8] });
    const skin = "#6f8aa6";
    const head: Box[] = [
      [-5, 0, -5, 10, 9, 12, skin],
      [-4, 1, 7, 8, 6, 3, skin], // snout
      [-4, 0, 6, 8, 2, 4, "#e8eef4"], // pale jaw
      // teeth
      [-3.5, 2, 9.8, 1, 1, 0.5, "#ffffff"],
      [-1.5, 2, 9.8, 1, 1, 0.5, "#ffffff"],
      [0.5, 2, 9.8, 1, 1, 0.5, "#ffffff"],
      [2.5, 2, 9.8, 1, 1, 0.5, "#ffffff"],
      [-5.6, 5, 3, 0.6, 2, 2, "#111"],
      [5, 5, 3, 0.6, 2, 2, "#111"],
      // dorsal fin
      [-1, 9, -3, 2, 3, 5, tint(skin, -0.1)],
      [-1, 12, -2, 2, 3, 3, tint(skin, -0.1)],
      [-1, 15, -1, 2, 2, 1, tint(skin, -0.1)],
    ];
    return { body: boxes, head, neck, top: neck + 18 };
  },
  bull_trap: () => {
    // A bull-shaped crate: looks like a bull market, is a box of springs.
    const wood = "#c58a4a";
    const b: Box[] = [];
    for (let i = 0; i < 4; i++) b.push([-9, i * 5, -5, 18, 4.6, 10, i % 2 ? wood : tint(wood, -0.06)]);
    b.push([-9.2, 0, 5, 1.5, 20, 0.6, tint(wood, -0.2)], [7.7, 0, 5, 1.5, 20, 0.6, tint(wood, -0.2)]);
    b.push([-9.2, 9, 5, 18.4, 1.5, 0.6, tint(wood, -0.2)]);
    b.push([-3, 12, 5.1, 6, 4, 0.4, "#2fb36b"], [-2, 13, 5.5, 4, 2, 0.3, "#ffffff"]); // "UP ONLY" sticker
    const head: Box[] = [
      [-5, 0, -4, 10, 8, 9, tint(wood, 0.05)],
      [-3, 0, 5, 6, 4, 2, tint(wood, 0.15)],
      [-2, 1.5, 7, 4, 1.5, 0.6, "#ffcf3a"], // nose ring
      ...eyes(5, 5, 2.5, "#ff3b2f", 1.5),
      // horns
      [-9, 6, 0, 4, 2, 2, "#ffcf3a"],
      [-10, 8, 0, 2, 3, 2, "#ffcf3a"],
      [5, 6, 0, 4, 2, 2, "#ffcf3a"],
      [8, 8, 0, 2, 3, 2, "#ffcf3a"],
    ];
    return { body: b, head, neck: 20, top: 32 };
  },
  // The player's trader, shown in the lobby.
  bull: () => {
    const { boxes, neck } = humanoid({ suit: "#2a4aa8", pants: "#20387f", shoes: "#141a2a", hands: "#8a5a34", shirt: "#ffffff", tie: "#ffcf3a", torso: [13, 13, 8] });
    const fur = "#9a6238";
    const head: Box[] = [
      [-5, 0, -4.5, 10, 10, 9, fur],
      [-3.5, 0, 4.5, 7, 5, 3, "#d9a77a"],
      [-2.5, 2, 7.5, 1, 1, 0.5, "#3a2010"],
      [1.5, 2, 7.5, 1, 1, 0.5, "#3a2010"],
      [-1.5, -0.5, 7, 3, 1.2, 1.5, "#ffcf3a"], // nose ring
      ...eyes(6, 4.5, 2.5, "#111", 2),
      [-3, 10, -2, 6, 1.5, 4, tint(fur, -0.15)], // tuft
      // horns (one chipped)
      [-9, 7, -1, 4, 2, 2, "#f3e7c8"],
      [-10, 9, -1, 2, 3, 2, "#f3e7c8"],
      [5, 7, -1, 4, 2, 2, "#f3e7c8"],
      [8, 9, -1, 2, 1.5, 2, "#f3e7c8"],
    ];
    return { body: boxes, head, neck, top: neck + 13 };
  },
};

export function modelFor(defId: string): Model {
  return (MODELS[defId] ?? MODELS.bear_cub!)();
}

/** Bosses and elites are bigger. */
export const MODEL_SCALE: Record<string, number> = { great_bear: 1.25, bull_trap: 1.1, leverage_shark: 1.1 };
