import * as THREE from "three";
import { Sculpt, type V3 } from "./facet";
import { tint } from "./voxel";

/**
 * The cast, sculpted in code in a hand-cut low-poly style (see facet.ts). Every character is a
 * little rig of six parts (body, head, two arms, two legs), each meshed separately around its own
 * pivot so the scene can animate idles, wind-ups, lunges, flinches and getaways.
 *
 * Coordinates are the old voxel units: x centred on 0, y up from the floor, +z faces the player.
 */
export const UNIT = 0.03;

export type PartName = "body" | "head" | "armL" | "armR" | "legL" | "legR";
export const PART_NAMES: PartName[] = ["body", "head", "armL", "armR", "legL", "legR"];

interface PartSrc {
  s: Sculpt;
  /** The joint, in the part's own coordinates. */
  pivot: V3;
  /** Where the joint sits on the body. Defaults to the pivot. */
  at?: V3;
}

export type Gait = "walk" | "hop" | "float";

interface CharSrc {
  parts: Partial<Record<PartName, PartSrc>>;
  /** Top of the head, for name plates. */
  top: number;
  gait?: Gait;
  /** Resting rotation for parts (arms raised, arm forward…), in radians [x, y, z]. */
  rest?: Partial<Record<PartName, [number, number, number]>>;
}

export interface Part {
  geometry: THREE.BufferGeometry;
  /** Joint position in metres, relative to the character's feet. */
  at: THREE.Vector3;
  rest: THREE.Euler;
}

export interface Character {
  parts: Partial<Record<PartName, Part>>;
  top: number;
  gait: Gait;
  debris: string[];
}

// ---------------------------------------------------------------------------------------------
// Shared bits

let SEED = 1;
const S = () => new Sculpt(SEED++);

const INK = "#1a0f0a";
const EYE = "#fffaf2";
const GOLD = "#ffc93a";
const SPARK = "#ffffff";
const R90 = Math.PI / 2;

interface Fit {
  top: string;
  pants: string;
  shoes: string;
  hands: string;
  shirt?: string;
  tie?: string;
  kind?: "suit" | "hoodie" | "tank" | "robe" | "vest" | "armor" | "shirt";
  /** Accent for trims (pinstripe suits use it on lapels and cuffs). */
  trim?: string;
  sole?: string;
  W?: number;
  H?: number;
  D?: number;
  legH?: number;
  legW?: number;
  armW?: number;
  armLen?: number;
}

interface Humanoid {
  body: PartSrc;
  armL: PartSrc;
  armR: PartSrc;
  legL?: PartSrc;
  legR?: PartSrc;
  neck: number;
  /** Centre of each hand (armL is at -x), for props. */
  hand: (side: -1 | 1) => V3;
  W: number;
  D: number;
  /** Front of the torso at height y. */
  front: (y: number) => number;
  fit: Required<Pick<Fit, "W" | "H" | "D" | "legH" | "armW" | "armLen">>;
}

function humanoid(o: Fit): Humanoid {
  const W = o.W ?? 20;
  const H = o.H ?? 20;
  const D = o.D ?? 12;
  const legH = o.legH ?? 14;
  const legW = o.legW ?? 7;
  const armW = o.armW ?? 6;
  const armLen = o.armLen ?? 17;
  const neck = legH + H;
  const kind = o.kind ?? "suit";
  const trim = o.trim ?? tint(o.top, -0.1);

  // --- torso: a barrel, wider at the chest
  const body = S();
  const rings = [
    { y: legH - 1, rx: W * 0.42, rz: D * 0.45 },
    { y: legH + H * 0.55, rx: W * 0.52, rz: D * 0.55 },
    { y: neck - 1, rx: W * 0.36, rz: D * 0.4 },
  ];
  const front = (y: number) => {
    const [a, b, c] = rings as [typeof rings[0], typeof rings[0], typeof rings[0]];
    if (y <= b.y) return a.rz + ((b.rz - a.rz) * (y - a.y)) / (b.y - a.y);
    return b.rz + ((c.rz - b.rz) * (y - b.y)) / (c.y - b.y);
  };
  body.loft([0, 0, 0], rings, o.top);
  body.ball([0, neck, 0], [4, 2.6, 4], o.hands);
  // shoulders
  for (const sx of [-1, 1]) body.ball([sx * W * 0.45, neck - 3, 0], [armW * 0.95, armW * 0.8, armW * 0.9], kind === "tank" ? o.hands : o.top);

  if (kind === "robe") {
    body.prism([0, legH / 2 - 0.5, 0], W * 0.58, legH + 1, 9, o.pants, { r2: W * 0.43, rz: D / W + 0.1 });
  } else {
    body.prism([0, legH, 0], W * 0.44, 2.2, 10, tint(o.pants, -0.2), { rz: (D * 0.47) / (W * 0.44) });
  }
  if (kind === "suit" || kind === "vest" || kind === "armor") {
    body.box([0, legH, front(legH) + 0.6], [3, 2, 1], GOLD); // buckle
  }

  if (kind === "suit") {
    const zf = front(neck - 6);
    if (o.shirt) body.ball([0, neck - 5, zf - 2.2], [W * 0.17, 6, 2.6], o.shirt, { jit: 0.02 });
    if (o.tie) {
      body.box([0, neck - 2.2, front(neck - 2) + 1.2], [2.6, 2.2, 1.6], o.tie, { bevel: 0.35 });
      body.box([0.4, neck - 8, front(neck - 8) + 0.9], [2.8, 9.5, 1], o.tie, { rot: [-0.12, 0.1, 0.08], bevel: 0.3 });
    }
    for (const sx of [-1, 1]) {
      body.box([sx * W * 0.17, neck - 6, front(neck - 6) + 0.3], [2.6, 10, 1.2], trim, { rot: [-0.1, 0, sx * -0.38], bevel: 0.3 });
    }
    for (const y of [legH + 4, legH + 8]) body.ball([W * 0.08, y, front(y) + 0.2], 0.7, GOLD, { seg: 6, ring: 4, jit: 0 });
    body.box([-W * 0.28, neck - 7, front(neck - 7) + 0.2], [3, 1.2, 1], "#ffffff", { rot: [0, 0, -0.2] });
  }
  if (kind === "hoodie") {
    body.box([0, legH + 4, front(legH + 4) + 0.3], [W * 0.5, 5, 1.6], trim, { bevel: 0.3 });
    for (const sx of [-1, 1]) {
      body.box([sx * 1.8, neck - 5, front(neck - 5) + 0.6], [0.6, 6, 0.6], "#fff4e6", { bevel: 0 });
      body.ball([sx * 1.8, neck - 8.2, front(neck - 8) + 0.6], 0.6, GOLD, { jit: 0 });
    }
    body.ball([0, neck - 1, -D * 0.35], [W * 0.38, 3.6, 3.4], o.top); // hood bunched at the back
  }
  if (kind === "shirt" && o.shirt) {
    body.ball([0, neck - 2, front(neck - 2) - 0.6], [W * 0.15, 2.5, 1.6], o.shirt);
  }
  if (kind === "vest" || kind === "armor") {
    const plate = o.shirt ?? tint(o.top, 0.12);
    body.box([0, legH + H * 0.55, front(legH + H * 0.55) - 0.4], [W * 0.75, H * 0.55, 2.2], plate, { bevel: 0.25 });
    for (const sx of [-1, 1]) body.box([sx * W * 0.22, legH + H * 0.3, front(legH + H * 0.3) + 0.2], [W * 0.2, 4, 1.6], tint(plate, -0.1));
  }

  // --- legs
  let legL: PartSrc | undefined;
  let legR: PartSrc | undefined;
  if (kind !== "robe") {
    const leg = (sx: number): PartSrc => {
      const g = S();
      const x = sx * W * 0.22;
      g.limb([x, legH + 1, 0], [x * 1.08, legH * 0.48, 0.6], legW * 0.56, legW * 0.48, o.pants);
      g.limb([x * 1.08, legH * 0.48, 0.6], [x, 3.2, 0], legW * 0.48, legW * 0.42, o.pants);
      g.box([x, 2.2, 1.8], [legW * 1.15, 4.2, legW + 5], o.shoes, { bevel: 0.38 });
      g.box([x, 0.45, 1.8], [legW * 1.2, 0.9, legW + 5.4], o.sole ?? tint(o.shoes, 0.55), { bevel: 0.3 });
      return { s: g, pivot: [x, legH, 0] };
    };
    legL = leg(-1);
    legR = leg(1);
  }

  // --- arms hang straight down; the rig swings them
  const shY = neck - 3;
  const ax = W * 0.5 + armW * 0.3;
  const hand = (sx: number): V3 => [sx * (ax + 0.8), shY - armLen - armW * 0.45, 0.3];
  const arm = (sx: number): PartSrc => {
    const g = S();
    const sleeve = kind === "tank" ? o.hands : o.top;
    const el: V3 = [sx * (ax + 0.6), shY - armLen * 0.5, -0.4];
    const wr: V3 = [sx * (ax + 0.8), shY - armLen + 0.5, 0.3];
    g.limb([sx * ax, shY, 0], el, armW * 0.55, armW * 0.5, sleeve);
    g.limb(el, wr, armW * 0.5, armW * 0.46, sleeve);
    if (kind !== "tank") g.torus([wr[0], wr[1] + 0.2, wr[2]], armW * 0.48, 0.55, o.shirt ?? trim);
    g.ball(hand(sx), [armW * 0.62, armW * 0.6, armW * 0.62], o.hands);
    return { s: g, pivot: [sx * ax, shY + 1, 0] };
  };
  return {
    body: { s: body, pivot: [0, legH, 0] },
    armL: arm(-1),
    armR: arm(1),
    legL,
    legR,
    neck,
    hand: (sx) => hand(sx),
    W,
    D,
    front,
    fit: { W, H, D, legH, armW, armLen },
  };
}

type Mood = "angry" | "worried" | "calm" | "smug" | "shock";
type Mouth = "smirk" | "grin" | "shout" | "flat" | "frown" | "smile" | "none";

/** Expressive cartoon eyes, brows and a mouth on a face whose front is at z. */
function face(
  g: Sculpt,
  o: { y: number; z: number; spread: number; size?: number; mood?: Mood; mouth?: Mouth; mouthY?: number; mouthW?: number; iris?: string; pupil?: string; white?: string; brow?: string; lid?: string; look?: number },
) {
  const s = o.size ?? 2;
  const mood = o.mood ?? "calm";
  const look = o.look ?? 0;
  for (const sx of [-1, 1]) {
    const x = sx * o.spread;
    g.ball([x, o.y, o.z], [s, s * 1.12, s * 0.6], o.white ?? EYE, { seg: 10, ring: 6, jit: 0 });
    g.ball([x + look - sx * 0.25, o.y - 0.2, o.z + s * 0.42], [s * 0.58, s * 0.66, s * 0.25], o.iris ?? "#5a3414", { seg: 8, jit: 0 });
    g.ball([x + look - sx * 0.25, o.y - 0.2, o.z + s * 0.58], [s * 0.3, s * 0.36, s * 0.16], o.pupil ?? INK, { seg: 7, jit: 0 });
    g.ball([x + look + 0.35, o.y + 0.45, o.z + s * 0.68], s * 0.14, SPARK, { seg: 5, ring: 3, jit: 0 });
    if (o.brow) {
      const tilt = mood === "angry" ? 0.42 : mood === "worried" || mood === "shock" ? -0.38 : mood === "smug" ? 0.15 : 0;
      const lift = mood === "shock" ? 0.9 : mood === "angry" ? -0.3 : 0;
      g.box([x, o.y + s * 1.45 + lift, o.z + 0.2], [s * 2.3, s * 0.55, 1.2], o.brow, { rot: [0, 0, sx * tilt], bevel: 0.3 });
    }
    if (o.lid && (mood === "angry" || mood === "smug")) {
      g.ball([x, o.y + s * 0.65, o.z + 0.15], [s * 1.12, s * 0.62, s * 0.72], o.lid, { rot: [-0.3, 0, sx * (mood === "angry" ? 0.25 : -0.1)], jit: 0 });
    }
  }
  const my = o.mouthY ?? o.y - 5;
  const mw = o.mouthW ?? 4;
  switch (o.mouth ?? "none") {
    case "smirk":
      g.box([0.6, my, o.z], [mw, 0.7, 0.8], INK, { rot: [0, 0, 0.22], bevel: 0.3 });
      g.box([1.6, my - 0.6, o.z], [0.9, 0.9, 0.5], EYE, { rot: [0, 0, 0.22] });
      break;
    case "grin":
    case "smile":
      g.box([0, my, o.z - 0.2], [mw + 0.4, o.mouth === "grin" ? 2 : 0.9, 0.9], INK, { bevel: 0.3 });
      if (o.mouth === "grin") g.box([0, my + 0.3, o.z + 0.1], [mw - 0.2, 0.9, 0.6], EYE, { bevel: 0.2 });
      break;
    case "shout":
      g.ball([0, my, o.z - 0.2], [mw * 0.45, 1.8, 0.9], INK, { jit: 0 });
      for (const tx of [-0.8, 0.8]) g.box([tx, my + 1.1, o.z + 0.3], [0.9, 0.9, 0.5], EYE);
      g.ball([0, my - 0.9, o.z + 0.1], [1.2, 0.6, 0.5], "#e0606a", { jit: 0 });
      break;
    case "flat":
      g.box([0, my, o.z], [mw, 0.6, 0.8], INK, { bevel: 0.3 });
      break;
    case "frown":
      for (const sx of [-1, 1]) g.box([sx * mw * 0.24, my, o.z], [mw * 0.55, 0.6, 0.8], INK, { rot: [0, 0, sx * -0.3], bevel: 0.3 });
      break;
  }
}

function sparkle(g: Sculpt, c: V3, r: number, color: string) {
  g.ball(c, r, color, { seg: 4, ring: 2, jit: 0 });
}

function humanHead(skin: string, hair: string, o: { style?: "short" | "spiky" | "bald" | "long" | "slick" | "flat"; mood?: Mood; mouth?: Mouth; brow?: string; iris?: string; look?: number } = {}): Sculpt {
  const g = S();
  g.ball([0, 8.5, 0], [8, 9, 7.6], skin);
  g.ball([0, 4.2, 1.6], [6.6, 4.8, 6], skin);
  for (const sx of [-1, 1]) g.ball([sx * 7.9, 7.5, 0], [1.6, 2.3, 1.5], tint(skin, -0.05));
  g.ball([0, 6.5, 7.6], [1.3, 1.8, 1.4], tint(skin, -0.07));
  const style = o.style ?? "short";
  if (style !== "bald") g.ball([0, 11.5, -1.6], [8.5, 6.5, 7.6], hair);
  if (style === "spiky") for (let i = 0; i < 6; i++) g.prism([-6 + i * 2.4, 17 + (i % 2), -2 + (i % 3)], 1.8, 5, 4, hair, { r2: 0, rot: [(i % 3) * 0.2 - 0.3, i, (i - 2.5) * 0.18] });
  if (style === "long") g.box([0, 6, -5.5], [15, 12, 4], hair, { bevel: 0.35 });
  if (style === "slick") g.ball([0, 15, 1.5], [6.5, 2.6, 5.4], tint(hair, 0.08), { rot: [0.3, 0, 0] });
  if (style === "flat") g.box([0, 16.2, -0.5], [14, 3, 13], hair, { bevel: 0.3 });
  face(g, { y: 8.6, z: 6.6, spread: 3.3, size: 2, mood: o.mood ?? "calm", mouth: o.mouth ?? "smile", mouthY: 3.4, mouthW: 3.6, brow: o.brow ?? tint(hair, -0.1), lid: skin, iris: o.iris, look: o.look });
  return g;
}

function bearHead(fur: string, muzzle: string, o: { mood?: Mood; mouth?: Mouth; iris?: string; white?: string; brow?: string } = {}): Sculpt {
  const g = S();
  g.ball([0, 8.5, 0], [9.2, 8.6, 8.2], fur);
  for (const sx of [-1, 1]) {
    g.ball([sx * 5.4, 4.6, 3], [4.6, 4.2, 4.6], fur);
    g.ball([sx * 6.8, 15.6, -1], [3.3, 3.3, 2.1], fur);
    g.ball([sx * 6.8, 15.5, 0.3], [2, 2, 1], tint(muzzle, -0.1), { jit: 0 });
  }
  g.ball([0, 4.2, 6.6], [4.6, 3.4, 3.3], muzzle);
  g.ball([0, 6.3, 9.5], [1.9, 1.2, 1.2], INK, { jit: 0 });
  face(g, { y: 9.6, z: 6.9, spread: 3.6, size: 2.1, mood: o.mood ?? "angry", mouth: o.mouth ?? "grin", mouthY: 3.2, mouthW: 3.2, brow: o.brow ?? tint(fur, -0.25), lid: fur, iris: o.iris ?? "#3a2010", white: o.white });
  return g;
}

function hoodHead(cloak: string, glow: string, inside = "#140c1e"): Sculpt {
  const g = S();
  g.ball([0, 9, 0], [10, 11, 10], cloak);
  g.prism([0, 19, -4], 4, 6, 5, cloak, { r2: 0, rot: [-0.5, 0, 0] });
  g.ball([0, 8, 4.8], [6.6, 7.5, 5.4], inside, { jit: 0.03 });
  for (const sx of [-1, 1]) g.ball([sx * 2.6, 9, 9.6], [1.3, 0.9, 0.6], glow, { jit: 0 });
  g.box([0, 4.8, 9.6], [4.5, 0.7, 0.6], glow, { rot: [0, 0, 0.1] });
  return g;
}

function botHead(shell: string, screen: string, glow: string, o: { w?: number; h?: number; antenna?: string; visor?: boolean } = {}): Sculpt {
  const w = o.w ?? 16;
  const hh = o.h ?? 13;
  const g = S();
  g.box([0, hh / 2, 0], [w, hh, 14], shell, { bevel: 0.25 });
  g.box([0, hh / 2, 6.7], [w - 4, hh - 4, 1.2], screen, { bevel: 0.2 });
  if (o.visor) g.box([0, hh / 2 + 0.5, 7.5], [w - 5, 2, 0.6], glow);
  else {
    for (const sx of [-1, 1]) g.box([sx * 3, hh / 2 + 1, 7.5], [2.6, 2.6, 0.6], glow, { rot: [0, 0, 0.78] });
    g.box([0, 3.5, 7.5], [5, 0.8, 0.5], glow);
  }
  for (const sx of [-1, 1]) g.prism([sx * (w / 2 + 0.6), hh / 2, 0], 2.2, 1.6, 6, tint(shell, -0.25), { rot: [0, 0, R90] });
  if (o.antenna) {
    g.limb([0, hh, 0], [0.5, hh + 5, -0.5], 0.7, 0.5, tint(shell, -0.2));
    g.ball([0.5, hh + 6, -0.5], 1.7, o.antenna);
  }
  return g;
}

function shades(g: Sculpt, y: number, z: number, color = "#141018", glint = "#7fe8ff") {
  for (const sx of [-1, 1]) {
    g.box([sx * 3.4, y, z], [5.4, 2.8, 1], color, { bevel: 0.3 });
    g.box([sx * 3.4 - 1, y + 0.6, z + 0.55], [1.6, 0.6, 0.2], glint, { bevel: 0 });
  }
  g.box([0, y + 0.5, z], [2, 0.7, 0.8], color);
}

function hat(g: Sculpt, kind: "top" | "fedora" | "crown" | "hard" | "beret" | "cap", y: number, color: string, band?: string) {
  if (kind === "top") {
    g.prism([0, y, 0], 10.5, 1.2, 10, color, { rz: 0.95 });
    g.prism([0, y + 7, 0], 7, 13, 10, color, { r2: 7.4, rz: 0.95 });
    if (band) g.prism([0, y + 1.8, 0], 7.15, 2, 10, band, { rz: 0.95 });
  } else if (kind === "fedora") {
    g.prism([0, y, 0], 10.5, 1, 10, color, { rz: 0.95 });
    g.prism([0, y + 3, 0], 6.8, 6, 8, color, { r2: 5.8 });
    if (band) g.prism([0, y + 1.5, 0], 6.9, 1.6, 8, band);
  } else if (kind === "crown") {
    g.prism([0, y + 1.5, 0], 7.4, 3, 8, color);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      g.prism([Math.cos(a) * 6.4, y + 4.5, Math.sin(a) * 6.4], 1.6, 4, 4, color, { r2: 0 });
      sparkle(g, [Math.cos(a) * 7.2, y + 1.8, Math.sin(a) * 7.2], 1, i % 2 ? "#e0402f" : "#3a8cff");
    }
  } else if (kind === "hard") {
    g.ball([0, y + 1, 0], [9, 6, 8.6], color);
    g.prism([0, y, 1.5], 10, 0.8, 10, color, { rz: 0.95 });
  } else if (kind === "beret") {
    g.ball([0.8, y + 1, 0], [9.2, 2.6, 8.6], color, { rot: [0, 0, -0.18] });
    g.ball([0.8, y + 3.6, 0], 0.9, tint(color, -0.2));
  } else if (kind === "cap") {
    g.ball([0, y, -0.5], [8.4, 4.2, 8], color);
    g.box([0, y - 1.5, -9], [7, 0.8, 5], color, { rot: [0.15, 0, 0] });
  }
}

/** The usual six-part rig from a humanoid and a head. */
function suited(h: Humanoid, head: Sculpt, o: { top?: number; headAt?: number; gait?: Gait; rest?: CharSrc["rest"] } = {}): CharSrc {
  const parts: CharSrc["parts"] = {
    body: h.body,
    head: { s: head, pivot: [0, 0, 0], at: [0, o.headAt ?? h.neck, 0] },
    armL: h.armL,
    armR: h.armR,
  };
  if (h.legL && h.legR) {
    parts.legL = h.legL;
    parts.legR = h.legR;
  }
  return { parts, top: o.top ?? h.neck + 22, gait: o.gait, rest: o.rest };
}

function inHand(h: Humanoid, side: -1 | 1, fn: (g: Sculpt, x: number, y: number, z: number) => void) {
  const [x, y, z] = h.hand(side);
  fn((side < 0 ? h.armL : h.armR).s, x, y, z);
}

function candle(g: Sculpt, x: number, y: number, z: number, color: string, len = 10) {
  g.box([x, y, z], [2.6, len, 2.6], color, { bevel: 0.15 });
  g.box([x, y + len / 2 + 2, z], [0.7, 4, 0.7], color, { bevel: 0 });
  g.box([x, y - len / 2 - 1.5, z], [0.7, 3, 0.7], color, { bevel: 0 });
}

// ---------------------------------------------------------------------------------------------
// The cast

const FUR = "#a0623a";
const FUR_D = "#6e3e22";
const MUZ = "#eeb98f";

const CAST: Record<string, () => CharSrc> = {
  bull: () => {
    const h = humanoid({ top: "#2a4aa8", pants: "#1d3480", shoes: "#1a1d2b", hands: FUR, shirt: "#f6f1ea", tie: "#ffcf3a", trim: "#24409a", W: 23, H: 20, D: 13, legH: 13, legW: 8, armW: 7 });
    inHand(h, 1, (g, x, y, z) => g.torus([x, y + 4, z], 3.2, 0.7, GOLD, { seg: 8 }));
    const g = S();
    g.ball([0, 9.5, 0], [9.6, 9.2, 8.8], FUR);
    for (const sx of [-1, 1]) g.ball([sx * 5.8, 5, 3.4], [4.6, 4.4, 4.4], FUR);
    g.ball([0, 4.4, 7.6], [7.2, 4.6, 4.8], MUZ);
    g.ball([0, 1.6, 5.4], [5.4, 3, 4], MUZ);
    for (const sx of [-1, 1]) g.ball([sx * 2.6, 5, 11.8], [1.3, 0.9, 0.8], INK, { jit: 0 });
    g.torus([0, 2.6, 12], 1.9, 0.48, GOLD, { rot: [R90, 0, 0], seg: 8 });
    face(g, { y: 10.8, z: 7.6, spread: 4.2, size: 2.3, mood: "angry", mouth: "smirk", mouthY: 1.8, mouthW: 5, brow: FUR_D, lid: FUR_D });
    for (const sx of [-1, 1]) {
      g.ball([sx * 10.4, 10, 0.4], [4, 1.7, 2.2], FUR, { rot: [0, sx * -0.4, sx * -0.3] });
      g.ball([sx * 10.8, 10, 1.2], [2.6, 1, 1.3], MUZ, { rot: [0, sx * -0.4, sx * -0.3], jit: 0 });
    }
    for (let k = 0; k < 4; k++) g.prism([Math.cos(k * 1.6) * 1.8, 19, Math.sin(k * 1.6) * 1.5 - 1], 2.2, 5.5, 5, FUR_D, { r2: 0, rot: [(k - 1.5) * 0.25, 0, (k - 1.5) * -0.3] });
    // horns: the left one whole, the right one chipped with a darker band
    g.tube([[-7, 14, 0], [-13.5, 14.6, -0.5], [-17.5, 18.6, -2.2], [-16.6, 24.5, -4.6]], 2.7, 0.15, "#f5e6c4", { sides: 6 });
    g.tube([[7, 14, 0], [13, 15, -0.5], [15.6, 18.4, -1.6]], 2.7, 0.62, "#f5e6c4", { sides: 6 });
    g.box([15.7, 18.9, -1.7], [2.8, 0.9, 2.8], "#c9a77a", { rot: [0, 0, -0.5] });
    for (const sx of [-1, 1]) g.torus([sx * 8.6, 14, 0], 2.5, 0.6, "#c9a77a", { rot: [0, 0, R90], seg: 7 });
    return suited(h, g, { top: h.neck + 27 });
  },

  bear_cub: () => {
    const fur = "#3d2b24";
    const hood = "#d23f2b";
    const h = humanoid({ kind: "hoodie", top: hood, pants: fur, shoes: "#f2ede4", sole: "#d23f2b", hands: fur, trim: "#a82f20", W: 19, H: 17, D: 12, legH: 11, legW: 7, armLen: 14 });
    // down-arrow emblem
    const zf = h.front(h.neck - 7) + 0.5;
    h.body.s.slab([0, h.neck - 8, zf], [[-1, 3], [1, 3], [1, 0], [3, 0], [0, -3.5], [-3, 0], [-1, 0]], 0.8, "#fff4e6");
    inHand(h, 1, (g, x, y, z) => candle(g, x, y - 1, z + 2.5, "#e0412b", 9));
    const g = bearHead(fur, "#d6ad87", { mood: "worried", mouth: "shout", iris: "#3a2010" });
    g.ball([0, 9, -2.2], [11.4, 10.6, 10], hood);
    g.torus([0, 8.8, 4.6], 10.3, 1.5, "#a82f20", { rot: [1.3, 0, 0], seg: 12 });
    for (const [x, y] of [[11.5, 14], [12.5, 10.5], [-12, 13]] as const) g.ball([x, y, 3], [0.8, 1.3, 0.8], "#9fd6ff", { jit: 0 });
    return suited(h, g, { top: h.neck + 21 });
  },

  great_bear: () => {
    const h = humanoid({ top: "#2a2430", trim: "#4a4256", pants: "#1b161e", shoes: "#0d0a0e", hands: "#3a2a22", shirt: "#ffcf3a", tie: "#c21f1f", W: 27, H: 22, D: 15, legH: 14, legW: 9, armW: 8, armLen: 18 });
    const pts: V3[] = [];
    for (let i = -6; i <= 6; i++) {
      const y = h.neck - 4 - (4 - (i * i) / 9);
      pts.push([i * 1.4, y, h.front(y) + 0.8]);
    }
    h.body.s.tube(pts, 0.7, 1, GOLD, { sides: 4 });
    h.body.s.prism([0, h.neck - 9.5, h.front(h.neck - 9.5) + 1], 2.2, 1, 8, GOLD, { rot: [R90, 0, 0] });
    sparkle(h.body.s, [0, h.neck - 9.5, h.front(h.neck - 9.5) + 1.8], 1, "#c21f1f");
    const g = bearHead("#3a2a22", "#8a6a50", { mood: "angry", mouth: "smirk", iris: "#e0201a", white: "#ffd8cc", brow: "#120c0a" });
    hat(g, "crown", 16, GOLD);
    g.limb([3, 3, 9], [6, 2.4, 15], 0.9, 0.9, "#6a3e1e");
    g.ball([6.2, 2.4, 15.6], 1, "#ff7a2a", { jit: 0 });
    return suited(h, g, { top: h.neck + 24 });
  },

  paper_hands: () => {
    const h = humanoid({ top: "#cfd8e3", pants: "#8a96a8", shoes: "#3a3f48", hands: "#ffffff", shirt: "#ffffff", tie: "#7fb8ff", W: 18, H: 17, D: 10, legH: 13, armLen: 14, armW: 5 });
    for (const side of [-1, 1] as const)
      inHand(h, side, (g, x, y, z) => {
        g.box([x, y - 4, z + 2.4], [8, 10, 0.5], "#ffffff", { rot: [0.1, side * 0.2, side * 0.1], bevel: 0 });
        for (let i = 0; i < 3; i++) g.box([x, y - 2 - i * 2.4, z + 2.8], [6, 0.4, 0.3], "#9aa6b8", { rot: [0.1, side * 0.2, side * 0.1], bevel: 0 });
      });
    const g = humanHead("#f2d6b0", "#e8c547", { mood: "worried", mouth: "frown", look: 0.6 });
    g.ball([9.4, 11, 2], [0.9, 1.5, 0.9], "#9fd6ff", { jit: 0 });
    return {
      ...suited(h, g, { top: h.neck + 22 }),
      rest: { armL: [0, 0, -(Math.PI - 0.4)], armR: [0, 0, Math.PI - 0.4] },
    };
  },

  panic_seller: () => {
    const h = humanoid({ top: "#5b6270", pants: "#3a3f48", shoes: "#1b1d22", hands: "#e7b48f", shirt: "#ffffff", tie: "#2f6fe0", W: 20, H: 19, D: 11 });
    inHand(h, 1, (g, x, y, z) => {
      g.box([x - 0.5, y + 2, z + 2], [3.6, 7, 1.4], "#16161c", { bevel: 0.2 });
      g.box([x - 0.5, y + 2, z + 2.8], [3, 5.6, 0.3], "#39ff88", { bevel: 0 });
    });
    const g = humanHead("#e98a6a", "#2a2018", { style: "spiky", mood: "shock", mouth: "shout" });
    return { ...suited(h, g), rest: { armR: [-0.4, 0, Math.PI * 0.8] } };
  },

  fud_spreader: () => {
    const cloak = "#5a3a8a";
    const h = humanoid({ kind: "robe", top: cloak, pants: tint(cloak, -0.06), shoes: cloak, hands: "#c9a0e0", W: 20, H: 20, D: 13 });
    h.body.s.prism([0, 14, 0], 9.4, 1.2, 10, "#d9b45a", { rz: 0.7 });
    inHand(h, 1, (g, x, y, z) => {
      g.prism([x, y - 4.5, z], 4.8, 8, 8, "#ff9f45", { r2: 1.8 });
      g.torus([x, y - 8.4, z], 4.6, 0.6, "#ffd08a", { seg: 8 });
    });
    const g = hoodHead(cloak, "#ff5af0");
    return { ...suited(h, g, { headAt: h.neck - 1, gait: "float" }), rest: { armR: [-1.35, 0, 0.15] } };
  },

  leverage_shark: () => {
    const skin = "#6f8aa6";
    const h = humanoid({ top: "#1f2d4a", trim: "#2d3f66", pants: "#162036", shoes: "#0c111d", hands: skin, shirt: "#ffffff", tie: "#ffcf3a", W: 24, H: 21, D: 13 });
    const g = S();
    g.ball([0, 7.5, 0], [8.4, 7.4, 10], skin);
    g.ball([0, 6.4, 8.6], [6.2, 4.8, 5.4], skin);
    g.ball([0, 3, 4], [7.4, 3.4, 9], "#e8eef4");
    g.box([0, 4.6, 11.4], [9, 0.8, 1.2], "#3a1820", { bevel: 0.3 });
    for (let i = 0; i < 6; i++) g.prism([-3.6 + i * 1.45, 3.9, 11.9], 0.7, 1.4, 3, "#ffffff", { r2: 0, rot: [Math.PI, 0, 0] });
    for (const sx of [-1, 1]) {
      g.ball([sx * 7.2, 8.6, 5], [1.2, 1.4, 1.2], INK, { jit: 0 });
      sparkle(g, [sx * 7.6, 9.2, 5.6], 0.3, SPARK);
      for (let k = 0; k < 3; k++) g.box([sx * 8.2, 5.4, 0 - k * 2], [0.4, 3, 0.6], "#4a5d74");
    }
    g.slab([0, 14, -2], [[-4, 0], [5, 0], [0, 8]], 1.6, tint(skin, -0.12), { rot: [0, R90, 0] });
    return suited(h, g, { top: h.neck + 23 });
  },

  bull_trap: () => {
    const wood = "#c58a4a";
    const body = S();
    body.box([0, 18, 0], [24, 18, 16], wood, { bevel: 0.06 });
    for (let y = 12; y < 27; y += 4.5) body.box([0, y, 8.1], [23, 0.5, 0.4], tint(wood, -0.2), { bevel: 0 });
    for (const [x, z] of [[-12, -8], [12, -8], [-12, 8], [12, 8]] as const) body.box([x, 18, z], [1.6, 18.4, 1.6], tint(wood, -0.28));
    body.box([0, 17.5, 8.6], [12, 9, 0.8], "#2fb36b", { bevel: 0.1 });
    body.slab([0, 17.5, 9.2], [[-1, -3.5], [1, -3.5], [1, 0], [3, 0], [0, 3.5], [-3, 0], [-1, 0]], 0.6, "#ffffff");
    const spring = (x: number): PartSrc => {
      const g = S();
      for (let y = 1.5; y < 10; y += 1.6) g.torus([x, y, 0], 2.8, 0.55, y % 3.2 < 1.6 ? "#c9d2de" : "#8a93a3", { seg: 8 });
      g.box([x, 0.5, 0], [6.5, 1, 6.5], "#3a3f48");
      return { s: g, pivot: [x, 10, 0] };
    };
    const head = S();
    head.box([0, 6.5, 0.5], [18, 13, 15], tint(wood, 0.05), { bevel: 0.06 });
    head.box([0, 3, 9], [10, 6, 3], tint(wood, 0.18), { bevel: 0.2 });
    for (const sx of [-1, 1]) {
      head.ball([sx * 2.2, 4, 10.6], [1, 0.9, 0.6], "#3a2010", { jit: 0 });
      head.box([sx * 4.5, 9.5, 8.3], [4, 3, 0.8], "#ff3b2f");
      head.box([sx * 4.5, 10, 8.8], [2, 1, 0.4], "#ffe066");
      head.tube([[sx * 9, 10, -0.5], [sx * 14, 11, -0.5], [sx * 15.5, 17, -0.5]], 1.8, 0.2, "#ffcf3a", { sides: 5 });
    }
    head.torus([0, 1, 11], 1.6, 0.4, "#ffcf3a", { rot: [R90, 0, 0] });
    const bar = (sx: number): PartSrc => {
      const g = S();
      const x = sx * 13.5;
      g.limb([x, 23, 0], [x, 10, 0], 1.4, 1.4, "#d23f2b");
      g.limb([x, 10, 0], [x, 8.6, 4], 1.3, 1.1, "#d23f2b");
      return { s: g, pivot: [x, 23, 0] };
    };
    return {
      parts: { body: { s: body, pivot: [0, 10, 0] }, head: { s: head, pivot: [0, 0, 0], at: [0, 26, 0] }, armL: bar(-1), armR: bar(1), legL: spring(-6), legR: spring(6) },
      top: 47,
      gait: "hop",
    };
  },

  // --- Traders -------------------------------------------------------------------------------
  quant: () => {
    const hoodie = "#3a3f58";
    const h = humanoid({ kind: "hoodie", top: hoodie, pants: "#26293a", shoes: "#eaeaea", hands: "#e7b48f", shirt: "#55e0ff", W: 18, H: 19, D: 11, legH: 13, armLen: 15 });
    inHand(h, -1, (g, x, y, z) => {
      g.box([x, y + 1, z + 4], [11, 0.8, 7], "#c9d2de", { bevel: 0.2 });
      g.box([x, y + 4.6, z + 7.6], [11, 7, 0.7], "#c9d2de", { rot: [-0.2, 0, 0], bevel: 0.15 });
      g.box([x, y + 4.6, z + 8], [9.6, 5.6, 0.2], "#10261a", { rot: [-0.2, 0, 0], bevel: 0 });
      for (let i = 0; i < 4; i++) g.box([x - 3 + i * 2, y + 3.6 + (i % 2) * 1.2, z + 8.3], [0.8, 2 + i * 0.5, 0.2], "#3dff8f", { rot: [-0.2, 0, 0], bevel: 0 });
    });
    const g = humanHead("#e7b48f", "#1d1a24", { mood: "smug", mouth: "smirk" });
    for (const sx of [-1, 1]) g.torus([sx * 3.3, 8.6, 7.9], 2.7, 0.35, "#141018", { rot: [R90, 0, 0], seg: 10 });
    g.box([0, 9.2, 8], [1.6, 0.5, 0.5], "#141018");
    return { ...suited(h, g), rest: { armL: [-0.9, 0, 0.1] } };
  },

  degen: () => {
    const h = humanoid({ kind: "shirt", top: "#2fd3c8", pants: "#f3e7c8", shoes: "#ff3b2f", hands: "#c98a5a", shirt: "#c98a5a", W: 20, H: 18, D: 11, legH: 12, armLen: 14 });
    const b = h.body.s;
    for (const [x, y, c] of [[-5, 18, "#ff6fae"], [4, 22, "#ffd43b"], [-2, 26, "#ff6fae"], [6, 15, "#ff6fae"], [-7, 24, "#ffd43b"]] as const)
      b.ball([x, y, h.front(y) - 0.4], [1.8, 1.4, 1.2], c, { jit: 0.05 });
    const pts: V3[] = [];
    for (let i = -5; i <= 5; i++) {
      const y = h.neck - 3 - (3 - (i * i) / 9);
      pts.push([i * 1.2, y, h.front(y) + 0.6]);
    }
    b.tube(pts, 0.6, 1, GOLD, { sides: 4 });
    inHand(h, 1, (g, x, y, z) => {
      g.box([x, y - 3, z + 1.5], [7, 7, 7], "#ff6fae", { bevel: 0.25, rot: [0.3, 0.4, 0] });
      for (const [dx, dy] of [[-1.5, -1.5], [1.5, 1.5], [0, 0]] as const) g.ball([x + dx, y - 3 + dy, z + 5.3], 0.7, "#ffffff", { jit: 0 });
    });
    const g = humanHead("#c98a5a", "#ff8c2a", { style: "spiky", mood: "calm", mouth: "grin" });
    hat(g, "cap", 14, "#3a8cff");
    shades(g, 9, 7.6, "#1b1b22", "#ff6fae");
    return { ...suited(h, g), rest: { armR: [-0.5, 0, 0.3] } };
  },

  whale: () => {
    const skin = "#4a7fc0";
    const h = humanoid({ top: "#1f3a6a", trim: "#2d4d86", pants: "#162a4d", shoes: "#0c111d", hands: skin, shirt: "#ffffff", tie: "#ffd43b", W: 28, H: 22, D: 16, legH: 12, legW: 9, armW: 8, armLen: 16 });
    const g = S();
    g.ball([0, 9, 1], [13, 10, 12], skin, { seg: 10, ring: 7 });
    g.ball([0, 3.6, 4], [11, 4, 9.6], "#dcebff");
    face(g, { y: 10, z: 10.4, spread: 5, size: 2.3, mood: "smug", mouth: "smile", mouthY: 5.6, mouthW: 8, brow: "#1b2a4a", lid: skin });
    g.torus([5, 10, 12.5], 2.8, 0.45, GOLD, { rot: [R90, 0, 0], seg: 10 });
    for (const [x, y] of [[-2.5, 21], [2, 22.5], [0, 25], [-3.8, 26], [3.8, 26]] as const) g.ball([x, y, 0], 1.3, "#bfe9ff", { jit: 0.1 });
    return suited(h, g, { top: h.neck + 28 });
  },

  // --- Act 2: The Dark Pool -----------------------------------------------------------------
  shill_bot: () => {
    const shell = "#ff4fe0";
    const body = S();
    body.box([0, 15, 0], [16, 14, 12], shell, { bevel: 0.25 });
    body.box([0, 15, 6.2], [12, 8, 0.8], "#1b1f4a", { bevel: 0.15 });
    for (let i = 0; i < 6; i++) body.box([-5 + i * 2, 13 + i * 0.6, 6.8], [1.2, 1.2 + i * 0.7, 0.3], "#3dff8f", { bevel: 0 });
    body.prism([0, 4.5, 0], 4.8, 4, 10, "#2b3170", { rot: [0, 0, R90] });
    body.torus([0, 4.5, 0], 4.6, 0.6, "#2de2ff", { rot: [0, 0, R90], seg: 10 });
    const arm = (sx: number): PartSrc => {
      const g = S();
      const x = sx * 9.5;
      g.limb([x, 19, 0], [x, 11, 0], 1.3, 1.2, "#c9d2de");
      g.ball([x, 9, 0], 2.6, shell);
      return { s: g, pivot: [x, 19, 0] };
    };
    const head = botHead("#ffffff", "#1b1f4a", shell, { w: 14, h: 11, antenna: "#ffd43b" });
    head.prism([9, 6, 2], 2.6, 6, 8, "#ff9f45", { r2: 1.2, rot: [-R90, 0, 0] });
    return { parts: { body: { s: body, pivot: [0, 8, 0] }, head: { s: head, pivot: [0, 0, 0], at: [0, 22, 0] }, armL: arm(-1), armR: arm(1) }, top: 40, gait: "hop" };
  },

  phisher: () => {
    const hood = "#2a2f5a";
    const h = humanoid({ kind: "hoodie", top: hood, pants: "#1b1f3a", shoes: "#0b0d2a", hands: "#a8b8e0", W: 20, H: 19, D: 12 });
    inHand(h, 1, (g, x, y, z) => {
      g.tube([[x, y, z], [x + 1, y + 6, z + 6], [x + 2, y + 12, z + 14]], 0.7, 0.5, "#8a5a34", { sides: 4 });
      g.box([x + 2.4, y - 1, z + 14.2], [0.3, 26, 0.3], "#e8eef4", { bevel: 0 });
      g.box([x + 2.4, y - 14, z + 14.2], [6, 4.4, 1.4], "#2de2ff", { bevel: 0.15 });
      g.slab([x + 2.4, y - 13.2, z + 15], [[-2.6, 1.8], [2.6, 1.8], [0, -0.6]], 0.3, "#ffffff");
    });
    const g = hoodHead(hood, "#2de2ff", "#05061a");
    return { ...suited(h, g), rest: { armR: [-0.9, 0, 0.1] } };
  },

  front_runner: () => {
    const h = humanoid({ top: "#14162e", trim: "#2de2ff", pants: "#0b0d1e", shoes: "#2de2ff", sole: "#ffffff", hands: "#c0c8e0", shirt: "#0b0d1e", tie: "#2de2ff", W: 18, H: 19, D: 11, legH: 15 });
    const g = botHead("#20234a", "#05061a", "#2de2ff", { w: 15, h: 13, visor: true });
    g.box([0, 13.2, 0], [2.4, 0.8, 14], "#ff4fe0", { bevel: 0 });
    return { ...suited(h, g, { top: h.neck + 19 }), rest: { armL: [0.5, 0, 0], armR: [-0.5, 0, 0] } };
  },

  pump_dumper: () => {
    const skin = "#d99a6a";
    const h = humanoid({ kind: "tank", top: "#ff8c2a", pants: "#2b3170", shoes: "#ffffff", sole: "#ff8c2a", hands: skin, W: 26, H: 20, D: 13, armW: 8, armLen: 16, legH: 12 });
    const zf = h.front(26);
    h.body.s.box([0, 25, zf - 0.2], [8, 7, 1], "#ffffff", { bevel: 0.2 });
    h.body.s.slab([0, 25, zf + 0.5], [[-1, -3], [1, -3], [1, 0], [3, 0], [0, 3], [-3, 0], [-1, 0]], 0.6, "#2fb36b");
    inHand(h, 1, (g, x, y, z) => {
      g.limb([x - 7, y, z], [x + 7, y, z], 0.8, 0.8, "#3a3f48");
      for (const dx of [-6.5, 6.5]) g.prism([x + dx, y, z], 3, 2.2, 6, "#1b1b22", { rot: [0, 0, R90] });
    });
    const g = humanHead(skin, "#ffd43b", { style: "flat", mouth: "grin" });
    shades(g, 9, 7.6, "#ff3b2f", "#ffd43b");
    return suited(h, g, { top: h.neck + 20 });
  },

  rug_puller: () => {
    const h = humanoid({ top: "#5a2a6a", pants: "#3a1a46", shoes: "#141018", hands: "#e0b48a", shirt: "#ffcf3a", tie: "#ff4fe0", W: 22, H: 21, D: 13 });
    h.body.s.limb([-15, h.neck + 2, -7], [15, h.neck + 2, -7], 3.4, 3.4, "#e0402f", { seg: 8 });
    for (const x of [-10, -3, 4, 11]) h.body.s.torus([x, h.neck + 2, -7], 3.5, 0.6, "#ffcf3a", { rot: [0, 0, R90], seg: 8 });
    const g = humanHead("#e0b48a", "#1b1018", { mood: "angry", mouth: "smirk" });
    g.box([0, 4.2, 7.4], [5.5, 1, 1], "#1b1018", { bevel: 0.3 });
    hat(g, "fedora", 14.5, "#141018", "#ff4fe0");
    return { ...suited(h, g, { top: h.neck + 24 }), rest: { armL: [0, 0, -2.5] } };
  },

  spoofer: () => {
    const h = humanoid({ top: "#1b1f4a", pants: "#11142e", shoes: "#05061a", hands: "#ffffff", shirt: "#ffffff", tie: "#ff4fe0", W: 20, H: 21, D: 12 });
    h.body.s.box([0, (h.neck + 4) / 2, -7.4], [24, h.neck - 4, 1.2], "#7a1a6a", { rot: [-0.08, 0, 0], bevel: 0.1 });
    h.body.s.limb([-11, h.neck - 1, -6], [11, h.neck - 1, -6], 1.5, 1.5, "#ff4fe0");
    inHand(h, 1, (g, x, y, z) => {
      g.limb([x, y + 2, z + 1], [x, y - 9, z + 2], 0.7, 0.6, "#141018");
      sparkle(g, [x, y - 10, z + 2], 1.6, "#ffffff");
    });
    const g = humanHead("#f2e8ff", "#141018", { mouth: "flat", mood: "smug" });
    g.box([0, 8.6, 8.4], [15, 4.2, 1], "#2de2ff", { bevel: 0.35 });
    hat(g, "top", 15, "#141018", "#2de2ff");
    return { ...suited(h, g, { top: h.neck + 32 }), rest: { armR: [-0.7, 0, 0.2] } };
  },

  honeypot: () => {
    const body = S();
    body.loft([0, 8, 0], [{ y: 0, rx: 10, rz: 8.4 }, { y: 10, rx: 12, rz: 10 }, { y: 19, rx: 10, rz: 8.4 }], "#f5a800", { seg: 10 });
    body.prism([0, 28.5, 0], 8.6, 3, 10, "#ffcf3a", { rz: 0.9 });
    body.box([0, 16, 9.6], [15, 8, 1], "#fff3b0", { rot: [0.05, 0, 0], bevel: 0.2 });
    for (const [x, c] of [[-4.5, "#7a4a1a"], [-1.5, "#7a4a1a"], [1.5, "#7a4a1a"], [4.5, "#7a4a1a"]] as const) body.box([x, 16, 10.3], [1.8, 2.4, 0.4], c);
    for (const x of [-8, -3, 6]) {
      body.limb([x, 27, 7], [x, 22 - Math.abs(x) * 0.3, 8.6], 1, 0.8, "#ffcf3a");
    }
    const legs = (x: number): PartSrc => {
      const g = S();
      g.limb([x, 9, 0], [x, 2, 0], 1.8, 1.6, "#141018");
      g.box([x, 1, 1.5], [5, 2, 6.5], "#141018", { bevel: 0.35 });
      return { s: g, pivot: [x, 9, 0] };
    };
    const arm = (sx: number): PartSrc => {
      const g = S();
      const x = sx * 13;
      g.limb([x, 21, 0], [x + sx, 11, 0], 1.8, 1.6, "#141018");
      g.ball([x + sx, 9, 0], 2.8, "#ffcf3a");
      return { s: g, pivot: [x, 21, 0] };
    };
    const head = S();
    head.prism([0, 2, 0], 10, 4, 10, "#8a5a34", { rz: 0.9 });
    head.prism([0, 4.4, 0], 4, 1, 8, "#6a3e1e");
    face(head, { y: -2.6, z: 9.4, spread: 3.8, size: 2.2, mood: "smug", brow: "#6a3e1e" });
    head.ball([12, 9, 0], [2.6, 1.8, 1.8], "#ffcf3a");
    for (const dx of [-1, 1]) head.box([12 + dx, 9, 0], [0.6, 3.6, 3.6], "#141018", { bevel: 0 });
    for (const sz of [-1, 1]) head.ball([12, 11, sz * 1.6], [1.6, 0.4, 1.2], "#e8f2ff", { jit: 0 });
    return { parts: { body: { s: body, pivot: [0, 9, 0] }, head: { s: head, pivot: [0, 0, 0], at: [0, 30, 0] }, armL: arm(-1), armR: arm(1), legL: legs(-5), legR: legs(5) }, top: 46 };
  },

  liquidity_pool: () => {
    const body = S();
    body.torus([0, 4, 0], 11, 3, "#ff4fe0", { seg: 10, sides: 6 });
    for (let i = 0; i < 10; i += 2) {
      const a = (i / 10) * Math.PI * 2;
      body.ball([Math.cos(a) * 11, 6.4, Math.sin(a) * 11], [3, 1, 3], "#ffffff", { jit: 0 });
    }
    body.prism([0, 3, 0], 9, 3, 10, "#7fe8ff");
    for (const [x, z] of [[-4, -2], [3, 1], [0, 4], [-2, 3], [5, -3]] as const) body.prism([x, 4.8, z], 1.6, 0.6, 8, GOLD);
    const head = S();
    head.ball([0, 5, 0], [7, 6, 6], "#2de2ff");
    face(head, { y: 5.4, z: 5, spread: 2.8, size: 1.7, mood: "smug", mouth: "smile", mouthY: 2, mouthW: 3, brow: "#1b6a8a" });
    head.ball([0, 13, 0], [2.6, 3.4, 2.6], "#ffd43b", { seg: 4, ring: 2, jit: 0 });
    return { parts: { body: { s: body, pivot: [0, 0, 0], at: [0, 22, 0] }, head: { s: head, pivot: [0, 0, 0], at: [0, 28, 0] } }, top: 48, gait: "float" };
  },

  rug_lord: () => {
    const h = humanoid({ top: "#3a1a46", trim: "#5a2a6a", pants: "#24102c", shoes: "#ffcf3a", hands: "#d9a07a", shirt: "#ff4fe0", tie: "#ffcf3a", W: 28, H: 23, D: 16, legH: 14, legW: 9, armW: 8, armLen: 18 });
    const b = h.body.s;
    b.box([0, (h.neck + 6) / 2, -9.4], [30, h.neck - 6, 1.4], "#7a1a6a", { rot: [-0.08, 0, 0], bevel: 0.1 });
    b.limb([-15, h.neck - 1.5, -8], [15, h.neck - 1.5, -8], 2.4, 2.4, "#ffffff");
    b.box([0, -0.4, 0], [40, 1, 24], "#2a2f5a", { bevel: 0.1 });
    for (const [w, c] of [[34, "#e0402f"], [24, "#ffcf3a"], [12, "#e0402f"]] as const) b.box([0, 0.2, 0], [w, 0.4, w * 0.55], c, { bevel: 0 });
    for (const x of [-20.5, 20.5]) for (let z = -10.5; z <= 10.5; z += 3.5) b.ball([x, -0.4, z], 0.8, GOLD, { jit: 0 });
    const g = humanHead("#d9a07a", "#141018", { mouth: "grin", style: "slick" });
    hat(g, "crown", 15.5, GOLD);
    shades(g, 9, 7.6, "#141018", "#ff4fe0");
    return suited(h, g, { top: h.neck + 28 });
  },

  wash_trader: () => {
    const h = humanoid({ top: "#2f6fe0", pants: "#1d4a9a", shoes: "#ffffff", hands: "#e8eef4", shirt: "#ffffff", tie: "#2de2ff", W: 26, H: 21, D: 15, legH: 13, legW: 9, armW: 8, armLen: 17 });
    const g = S();
    g.box([0, 10, 0], [22, 20, 18], "#f3f6fa", { bevel: 0.12 });
    g.box([0, 17.5, 8.6], [20, 3, 1.4], "#c9d2de", { bevel: 0.2 });
    for (const x of [-7, -4]) g.ball([x, 17.5, 9.5], 0.9, "#2de2ff", { jit: 0 });
    g.torus([0, 8, 9.2], 6.6, 1, "#8a96a8", { rot: [R90, 0, 0], seg: 12 });
    g.prism([0, 8, 8.9], 5.8, 0.8, 12, "#bfe9ff", { rot: [R90, 0, 0] });
    for (const [x, y, c] of [[-3, 5, "#ffcf3a"], [2.5, 11, "#ffffff"], [3, 5.5, "#ffffff"], [-3.5, 10.5, "#ffcf3a"]] as const) g.ball([x, y, 9.6], 1.2, c, { jit: 0.1 });
    face(g, { y: 8.6, z: 9.4, spread: 2.2, size: 1.3, mood: "calm" });
    return suited(h, g, { top: h.neck + 22 });
  },

  // --- Act 3: The Liquidation Core ----------------------------------------------------------
  margin_clerk: () => {
    const h = humanoid({ top: "#8a8580", pants: "#5a5550", shoes: "#2a2622", hands: "#e7c09a", shirt: "#ffffff", tie: "#ff3b2f", W: 20, H: 19, D: 11, armLen: 15 });
    for (const side of [-1, 1] as const) (side < 0 ? h.armL : h.armR).s.torus([side * (h.W * 0.5 + 2.2), h.neck - 8, 0], 3.4, 0.7, "#ff3b2f");
    inHand(h, 1, (g, x, y, z) => {
      g.limb([x, y + 1, z + 1.5], [x, y - 4, z + 1.5], 0.9, 0.9, "#6a3e1e");
      g.box([x, y - 6, z + 1.5], [7, 3, 7], "#ff3b2f", { bevel: 0.25 });
    });
    const g = humanHead("#e7c09a", "#5a4030", { mood: "angry", mouth: "flat" });
    g.box([0, 13, 6], [17, 0.9, 7], "#2fb36b", { rot: [0.35, 0, 0], bevel: 0.1 });
    g.prism([0, 13.5, 0], 8.4, 1.2, 10, "#2fb36b", { rz: 0.95 });
    return { ...suited(h, g), rest: { armR: [-0.4, 0, 0.2] } };
  },

  liquidation_bot: () => {
    const body = S();
    body.box([0, 15.5, 0], [20, 15, 14], "#ff3b2f", { bevel: 0.2 });
    body.box([0, 13, 0], [20.4, 2, 14.4], "#ffcf3a", { bevel: 0.1 });
    body.box([0, 17, 7], [14, 6, 0.8], "#2a0e0b", { bevel: 0.15 });
    body.box([0, 17, 7.5], [12, 1.4, 0.3], "#ffb35a", { bevel: 0 });
    for (const x of [-7, 7]) {
      body.box([x, 4, 0], [6, 8, 16], "#3a3530", { bevel: 0.35 });
      for (const z of [-5, 0, 5]) body.prism([x + Math.sign(x) * 3.2, 4, z], 2.2, 0.8, 8, "#8a8580", { rot: [0, 0, R90] });
    }
    const claw = (sx: number): PartSrc => {
      const g = S();
      const x = sx * 12;
      g.limb([x, 20, 0], [x, 10, 0], 1.8, 1.6, "#8a8580");
      g.box([x, 8, 0], [6, 3, 6], "#3a3f48", { bevel: 0.25 });
      for (const sz of [-1, 1]) g.box([x, 5.4, sz * 2], [2, 4, 1.4], "#3a3f48", { rot: [sz * 0.3, 0, 0] });
      return { s: g, pivot: [x, 20, 0] };
    };
    const head = botHead("#c9c3bb", "#2a0e0b", "#ff3b2f", { w: 14, h: 10 });
    head.prism([0, 12, 0], 3, 4, 8, "#ff3b2f", { r2: 2.6 });
    head.ball([0, 14.6, 0], 1.6, "#ffb35a", { jit: 0 });
    return { parts: { body: { s: body, pivot: [0, 8, 0] }, head: { s: head, pivot: [0, 0, 0], at: [0, 23, 0] }, armL: claw(-1), armR: claw(1) }, top: 42 };
  },

  risk_officer: () => {
    const h = humanoid({ kind: "vest", top: "#ffb35a", shirt: "#ffb35a", pants: "#3a3f48", shoes: "#2a2622", hands: "#b07a52", W: 20, H: 19, D: 12 });
    for (const y of [21, 27]) h.body.s.prism([0, y, 0], 10.6, 1.4, 10, "#f3f6fa", { rz: 0.62 });
    inHand(h, 1, (g, x, y, z) => {
      g.box([x, y + 1, z + 2.6], [8, 10, 1], "#8a5a34", { rot: [-0.3, 0, 0], bevel: 0.15 });
      g.box([x, y + 0.6, z + 3.3], [6.4, 8, 0.3], "#ffffff", { rot: [-0.3, 0, 0], bevel: 0 });
      g.box([x, y + 5.4, z + 2], [2.4, 1.4, 1.4], "#c9c3bb");
    });
    const g = humanHead("#b07a52", "#2a2018", { mood: "angry", mouth: "frown" });
    hat(g, "hard", 13.5, "#ffcf3a");
    return { ...suited(h, g), rest: { armR: [-0.8, 0, 0.1] } };
  },

  hft_bot: () => {
    const body = S();
    body.box([0, 15, 0], [18, 10, 12], "#3a3f48", { bevel: 0.15 });
    for (let y = 11.5; y < 19; y += 2) for (let x = -7; x <= 7; x += 3.5) body.box([x, y, 6.1], [2.4, 0.7, 0.3], (x + y) % 3 < 1.5 ? "#3dff8f" : "#1b1d22", { bevel: 0 });
    const leg = (x: number, dir: number): PartSrc => {
      const g = S();
      const k: V3 = [x + dir * 3, 8, 0];
      g.limb([x, 11, 0], k, 1.1, 1, "#8a8580");
      g.limb(k, [x + dir * 4, 0.6, 0], 1, 0.6, "#8a8580");
      g.ball(k, 1.4, "#3dff8f", { jit: 0 });
      return { s: g, pivot: [x, 11, 0] };
    };
    const head = botHead("#c9c3bb", "#1b1d22", "#3dff8f", { w: 12, h: 9, antenna: "#3dff8f" });
    return {
      parts: { body: { s: body, pivot: [0, 10, 0] }, head: { s: head, pivot: [0, 0, 0], at: [0, 20, 0] }, armL: leg(-8, -1), armR: leg(8, 1), legL: leg(-4, -1), legR: leg(4, 1) },
      top: 38,
      gait: "hop",
    };
  },

  margin_engine: () => {
    const body = S();
    body.box([0, 18, 0], [28, 24, 20], "#5a5550", { bevel: 0.1 });
    body.box([0, 7.5, 0], [28.4, 3, 20.4], "#ff3b2f", { bevel: 0.1 });
    body.box([0, 17, 10], [16, 10, 0.8], "#2a0e0b", { bevel: 0.15 });
    for (let i = 0; i < 5; i++) body.box([-6 + i * 3, 17, 10.5], [1.6, 8, 0.4], i % 2 ? "#ffcf3a" : "#ff8c2a", { bevel: 0 });
    for (const x of [-10.5, 10.5]) {
      body.prism([x, 33, 0], 2.6, 6, 8, "#3a3f48");
      body.ball([x, 37.5, 0], 2.4, "#e8e8e8", { jit: 0.15 });
      body.ball([x + 1.5, 40, 0], 1.8, "#e8e8e8", { jit: 0.15 });
    }
    const piston = (sx: number): PartSrc => {
      const g = S();
      const x = sx * 17;
      g.limb([x, 26, 0], [x, 12, 0], 2.8, 2.6, "#8a8580");
      g.box([x, 9, 0], [8, 5, 8], "#ffcf3a", { bevel: 0.25 });
      return { s: g, pivot: [x, 26, 0] };
    };
    const tread = (x: number): PartSrc => {
      const g = S();
      g.box([x, 3.5, 0], [8, 7, 20], "#3a3530", { bevel: 0.35 });
      for (const z of [-7, 0, 7]) g.prism([x + Math.sign(x) * 4.2, 3.5, z], 2.6, 0.8, 8, "#8a8580", { rot: [0, 0, R90] });
      return { s: g, pivot: [x, 7, 0] };
    };
    const head = S();
    head.box([0, 5, 0], [16, 10, 14], "#3a3f48", { bevel: 0.2 });
    head.box([0, 5, 7.2], [12, 4, 0.8], "#ff3b2f", { bevel: 0.2 });
    for (const sx of [-1, 1]) head.box([sx * 3, 5, 7.8], [2, 2, 0.4], "#ffffff");
    head.prism([0, 11.5, 0], 2.4, 3, 6, "#ffcf3a");
    return { parts: { body: { s: body, pivot: [0, 7, 0] }, head: { s: head, pivot: [0, 0, 0], at: [0, 30, 0] }, armL: piston(-1), armR: piston(1), legL: tread(-9), legR: tread(9) }, top: 46 };
  },

  bear_raider: () => {
    const h = humanoid({ kind: "vest", top: "#3a3f48", shirt: "#4a505c", pants: "#2a2622", shoes: "#141018", hands: "#5a3a2a", W: 24, H: 21, D: 14, legH: 14, legW: 8, armW: 8, armLen: 17 });
    h.body.s.slab([-6, 28, h.front(28) + 0.6], [[-2, -2], [2, -2], [2.4, 1], [0, 2.4], [-2.4, 1]], 0.6, "#ff3b2f");
    const g = bearHead("#5a3a2a", "#b08a6a", { mood: "angry", mouth: "smirk", iris: "#ff3b2f", white: "#ffe0d0", brow: "#1b120c" });
    hat(g, "beret", 15.5, "#ff3b2f");
    g.box([-3.6, 9.6, 8.6], [5.6, 4.4, 0.8], "#141018", { bevel: 0.3 });
    g.box([0, 11.5, 6], [19, 0.6, 0.6], "#141018", { rot: [0, 0, 0.35], bevel: 0 });
    return suited(h, g, { top: h.neck + 24 });
  },

  hedge_fund: () => {
    const h = humanoid({ top: "#2a2430", trim: "#3a3440", pants: "#1b161e", shoes: "#0d0a0e", hands: "#e7c09a", shirt: "#ffffff", tie: "#2fb36b", W: 22, H: 21, D: 13 });
    inHand(h, 1, (g, x, y, z) => {
      g.box([x, y - 4, z], [12, 9, 4], "#6a3e1e", { bevel: 0.2 });
      g.torus([x, y + 1, z], 2, 0.5, "#3a2010", { rot: [R90, 0, 0] });
      g.box([x, y - 1, z + 2.1], [2.6, 1.4, 0.6], GOLD);
    });
    const g = S();
    g.ball([0, 10, 0], 11, "#36a85a", { seg: 10, ring: 7, jit: 0.12 });
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      g.ball([Math.cos(a) * 8, 10 + Math.sin(i * 1.3) * 7, Math.sin(a) * 7 - 1], 3.6, i % 2 ? "#2a8a4a" : "#3fb865", { jit: 0.15 });
    }
    face(g, { y: 9.6, z: 10, spread: 3.4, size: 2, mood: "smug", mouth: "smirk", mouthY: 5, brow: "#1b5a30", lid: "#2a8a4a" });
    g.torus([3.4, 9.6, 11.4], 2.9, 0.45, GOLD, { rot: [R90, 0, 0], seg: 10 });
    g.ball([0, 21.6, 0], 1.4, "#ff3b2f", { jit: 0 });
    return { ...suited(h, g, { top: h.neck + 25 }), rest: { armR: [0.1, 0, 0.05] } };
  },

  liquidator: () => {
    const shell = "#4a4540";
    const h = humanoid({ kind: "armor", top: shell, shirt: "#5a5550", pants: "#2a2622", shoes: "#141018", hands: "#8a8580", W: 30, H: 24, D: 18, legH: 16, legW: 10, armW: 10, armLen: 19 });
    const b = h.body.s;
    for (let i = 0; i < 8; i++) b.box([-12.25 + i * 3.5, 17.5, h.front(17.5) - 0.6], [3.5, 3, 2], i % 2 ? "#141018" : "#ffcf3a", { bevel: 0.05 });
    b.ball([0, 31, h.front(31) + 0.6], [5, 5, 1.6], "#ff3b2f", { jit: 0 });
    b.ball([0, 31, h.front(31) + 1.6], [3, 3, 1], "#ffb35a", { jit: 0 });
    inHand(h, 1, (g, x, y, z) => {
      g.limb([x, y + 1, z + 1], [x, y - 12, z + 1], 1.4, 1.4, "#6a3e1e");
      g.box([x, y - 15, z + 1], [13, 7, 8], "#3a3f48", { bevel: 0.2 });
    });
    const g = S();
    g.box([0, 8, 0], [20, 16, 18], "#5a5550", { bevel: 0.2 });
    g.box([0, 8, 9.2], [16, 4, 0.8], "#141018", { bevel: 0.2 });
    for (const sx of [-1, 1]) g.box([sx * 4, 8, 9.8], [4, 2, 0.4], "#ff3b2f");
    for (let i = 0; i < 6; i++) g.box([-5 + i * 2, 2.6, 9.4], [1, 3, 0.6], i % 2 ? "#8a8580" : "#2a2622", { bevel: 0 });
    for (const x of [-7, 0, 6]) g.prism([x, 18, 0], 2.6, 4, 8, x === 0 ? "#ff3b2f" : "#ffb35a", { r2: 2.2 });
    return suited(h, g, { top: h.neck + 24 });
  },

  central_banker: () => {
    const h = humanoid({ top: "#3a3f48", trim: "#4a505c", pants: "#2a2e36", shoes: "#0d0a0e", hands: "#ffffff", shirt: "#ffffff", tie: "#2fb36b", W: 28, H: 24, D: 16, legH: 14, legW: 9, armW: 8, armLen: 18 });
    inHand(h, -1, (g, x, y, z) => {
      g.box([x, y + 2, z], [14, 8, 12], "#c9c3bb", { bevel: 0.2 });
      g.box([x, y + 4, z + 7], [10, 0.6, 5], "#2fb36b", { rot: [-0.3, 0, 0], bevel: 0 });
      g.box([x, y + 3, z + 9], [10, 0.6, 4], "#7fd38a", { rot: [-0.5, 0, 0], bevel: 0 });
    });
    const pts: V3[] = [];
    for (let i = 0; i <= 8; i++) pts.push([-6 + i * 1.5, 23 - Math.sin((i / 8) * Math.PI) * 3, h.front(22) + 0.6]);
    h.body.s.tube(pts, 0.4, 1, GOLD, { sides: 4 });
    const g = humanHead("#f2d6b0", "#e8e8e8", { mood: "angry", mouth: "none", style: "bald" });
    for (const sx of [-1, 1]) g.box([sx * 6.6, 5, 4.5], [3, 7, 3], "#e8e8e8", { bevel: 0.3 });
    g.box([0, 4.6, 7.8], [8, 1.6, 1.4], "#e8e8e8", { bevel: 0.4 });
    g.torus([3.3, 8.6, 7.9], 2.7, 0.4, GOLD, { rot: [R90, 0, 0], seg: 10 });
    hat(g, "top", 14.5, "#141018", "#2fb36b");
    return { ...suited(h, g, { top: h.neck + 33 }), rest: { armL: [-0.6, 0, 0.1] } };
  },

  black_swan: () => {
    const black = "#1b1b22";
    const body = S();
    body.ball([0, 18, -2], [15, 11, 14], black, { seg: 10, ring: 7 });
    body.ball([0, 13, 4], [10, 6, 8], "#2a2a36");
    body.tube([[0, 25, 7], [1.5, 30, 6], [-1, 35, 4], [0, 40, 4]], 2.8, 0.85, black, { sides: 6 });
    const wing = (side: number): PartSrc => {
      const g = S();
      g.ball([side * 20, 20, -1], [10, 3, 8], black, { rot: [0, 0, side * 0.3] });
      g.ball([side * 27, 17, -1], [6, 2, 5], "#2a2a36", { rot: [0, 0, side * 0.5] });
      g.ball([side * 31, 14, -1], [3.4, 1.4, 3.4], "#ff3b2f", { rot: [0, 0, side * 0.6] });
      return { s: g, pivot: [side * 14, 22, 0] };
    };
    const leg = (x: number): PartSrc => {
      const g = S();
      g.limb([x, 8, 0], [x, 1.5, 0.5], 0.9, 0.8, "#ff3b2f");
      g.slab([x, 0.5, 2.5], [[-3, -2], [3, -2], [0, 3]], 1, "#ff3b2f", { rot: [R90, 0, 0] });
      return { s: g, pivot: [x, 8, 0] };
    };
    const head = S();
    head.ball([0, 4, 0], [5.5, 5, 6], black);
    head.prism([0, 2.4, 8], 2, 6, 4, "#ff3b2f", { r2: 0.2, rot: [R90, 0, 0] });
    for (const sx of [-1, 1]) {
      head.ball([sx * 4.2, 5, 2.6], [0.8, 1.4, 1.4], "#ffffff", { jit: 0 });
      head.ball([sx * 4.7, 5, 2.9], [0.4, 0.8, 0.8], "#ff3b2f", { jit: 0 });
    }
    for (const [x, hgt, c] of [[-3, 4, "#ff3b2f"], [0, 6, "#ff3b2f"], [3, 3, "#3dff8f"]] as const) candle(head, x, 10 + hgt / 2, -1, c, hgt);
    return { parts: { body: { s: body, pivot: [0, 8, 0] }, head: { s: head, pivot: [0, 0, 0], at: [0, 40, 4] }, armL: wing(-1), armR: wing(1), legL: leg(-5), legR: leg(5) }, top: 54 };
  },
};

// ---------------------------------------------------------------------------------------------

const cache = new Map<string, Character>();

function seedOf(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Build (once) and return a character's meshed rig. Unknown ids fall back to the Bear Cub. */
export function character(defId: string): Character {
  const id = CAST[defId] ? defId : "bear_cub";
  const hit = cache.get(id);
  if (hit) return hit;
  SEED = seedOf(id);
  const src = CAST[id]!();
  const parts: Character["parts"] = {};
  const debris: string[] = [];
  for (const name of PART_NAMES) {
    const p = src.parts[name];
    if (!p || p.s.empty) continue;
    const at = p.at ?? p.pivot;
    const r = src.rest?.[name] ?? [0, 0, 0];
    parts[name] = {
      geometry: p.s.mesh(UNIT, p.pivot),
      at: new THREE.Vector3(at[0] * UNIT, at[1] * UNIT, at[2] * UNIT),
      rest: new THREE.Euler(r[0], r[1], r[2]),
    };
    if (name === "body" || name === "head") for (const c of p.s.used) if (debris.length < 24 && !debris.includes(c)) debris.push(c);
  }
  const c: Character = { parts, top: src.top * UNIT, gait: src.gait ?? "walk", debris };
  cache.set(id, c);
  return c;
}

export const CAST_IDS = Object.keys(CAST);

/** Bosses and elites are bigger. */
export const CHAR_SCALE: Record<string, number> = {
  great_bear: 1.22,
  bull_trap: 1.08,
  leverage_shark: 1.08,
  rug_puller: 1.08,
  spoofer: 1.08,
  honeypot: 1.08,
  rug_lord: 1.1,
  wash_trader: 1.12,
  margin_engine: 1.1,
  bear_raider: 1.1,
  hedge_fund: 1.08,
  liquidator: 1.1,
  central_banker: 1.05,
  black_swan: 1.05,
  shill_bot: 0.85,
  liquidity_pool: 1.1,
};
