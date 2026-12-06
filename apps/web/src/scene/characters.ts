import * as THREE from "three";
import { Grid, meshGrid, sampleColors, type Paint } from "./sculpt";
import { tint } from "./voxel";

/**
 * The cast, sculpted voxel by voxel in code. Every character is a little rig of six parts
 * (body, head, two arms, two legs), each meshed separately around its own pivot so the
 * scene can animate idles, wind-ups, lunges, flinches and getaways.
 *
 * Coordinates are voxels: x centred on 0, y up from the floor, +z faces the player.
 */
export const UNIT = 0.03;

export type PartName = "body" | "head" | "armL" | "armR" | "legL" | "legR";
export const PART_NAMES: PartName[] = ["body", "head", "armL", "armR", "legL", "legR"];

interface PartSrc {
  grid: Grid;
  /** The joint, in the part's own voxel coordinates. */
  pivot: [number, number, number];
  /** Where the joint sits on the body, in voxels. Defaults to the pivot. */
  at?: [number, number, number];
}

export type Gait = "walk" | "hop" | "float";

interface CharSrc {
  parts: Partial<Record<PartName, PartSrc>>;
  /** Top of the head in voxels, for name plates. */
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
// Building blocks

const pinstripe = (base: string, stripe: string, every = 4): Paint => (x) => (((x % every) + every) % every === 0 ? stripe : base);
const planks = (base: string): Paint => (_x, y) => (((y % 4) + 4) % 4 === 3 ? tint(base, -0.14) : (y >> 2) % 2 ? base : tint(base, 0.04));

interface Suit {
  suit: Paint;
  suitColor: string;
  pants: string;
  shoes: string;
  hands: string;
  shirt?: string;
  tie?: string;
  W?: number;
  H?: number;
  D?: number;
  legH?: number;
  legW?: number;
  armW?: number;
  armLen?: number;
  /** No legs: a robe or a crate covers them. */
  robe?: string;
}

interface Humanoid {
  body: Grid;
  armL: PartSrc;
  armR: PartSrc;
  legL?: PartSrc;
  legR?: PartSrc;
  neck: number;
  /** Bottom of each hand, for props. */
  handY: number;
  /** x of the outer edge of each arm (left arm uses -armX). */
  armX: number;
  W: number;
  D: number;
  /** Front-most z of the torso. */
  zf: number;
}

function humanoid(o: Suit): Humanoid {
  const W = o.W ?? 20;
  const H = o.H ?? 20;
  const D = o.D ?? 12;
  const legH = o.legH ?? 14;
  const legW = o.legW ?? 7;
  const armW = o.armW ?? 6;
  const armLen = o.armLen ?? 17;
  const neck = legH + H;
  const z0 = Math.floor(-D / 2);
  const zf = z0 + D - 1; // front-most z of the torso

  // --- torso
  const body = new Grid();
  body.box(-W / 2, legH, z0, W, H, D, o.suit, 2);
  // belt + buckle
  body.paint(-W / 2, legH + 1, z0, W, 2, D, tint(o.pants, -0.15));
  body.paint(-1, legH + 1, zf, 2, 2, 1, "#ffcf3a");
  // shirt V, lapels and tie
  if (o.shirt) {
    const vTop = neck - 1;
    const vBot = neck - 10;
    body.paint(-W / 2, vBot, zf - 1, W, vTop - vBot + 1, 2, (x, y) => {
      const half = (y - vBot) * 0.55 + 0.5;
      const d = Math.abs(x + 0.5) - half;
      if (d < 0) return o.shirt!;
      if (d < 2) return tint(o.suitColor, -0.13);
      return null;
    });
    if (o.tie) {
      body.box(-1, vBot + 1, zf + 1, 2, vTop - vBot - 2, 1, o.tie);
      body.box(-1, vTop - 2, zf + 1, 2, 2, 1, tint(o.tie, -0.12));
      body.box(-1, vBot - 1, zf + 1, 2, 2, 1, tint(o.tie, 0.06), 0);
    }
  }
  // pocket square
  body.paint(W / 2 - 6, neck - 8, zf, 3, 1, 1, "#ffffff");
  // neck stub
  body.box(-3, neck - 1, -3, 6, 3, 6, o.hands);

  // --- robe instead of legs
  let legL: PartSrc | undefined;
  let legR: PartSrc | undefined;
  if (o.robe) {
    body.box(-W / 2 - 1, 0, -D / 2 - 1, W + 2, legH + 2, D + 2, o.robe, 2);
    body.paint(-W / 2 - 1, 0, -D / 2 - 1, W + 2, 2, D + 2, tint(o.robe, -0.15));
  } else {
    const leg = (x0: number): PartSrc => {
      const g = new Grid();
      g.box(x0, 3, -Math.floor(legW / 2), legW, legH - 2, legW - 1, o.pants, 1);
      g.box(x0, 0, -Math.floor(legW / 2), legW, 4, legW + 3, o.shoes, 1);
      g.paint(x0, 0, -Math.floor(legW / 2), legW, 1, legW + 3, tint(o.shoes, -0.2));
      return { grid: g, pivot: [x0 + legW / 2, legH, 0] };
    };
    legL = leg(-W / 2 + 1);
    legR = leg(W / 2 - 1 - legW);
  }

  // --- arms
  const shoulderY = neck - 1;
  const handY = shoulderY - armLen - 5;
  const arm = (x0: number): PartSrc => {
    const g = new Grid();
    g.box(x0, shoulderY - armLen, -Math.floor(armW / 2), armW, armLen, armW, o.suit, 1);
    g.paint(x0, shoulderY - armLen, -Math.floor(armW / 2), armW, 1, armW, o.shirt ?? tint(o.suitColor, 0.1));
    g.box(x0, handY, -Math.floor(armW / 2), armW, 5, armW, o.hands, 1);
    return { grid: g, pivot: [x0 + armW / 2, shoulderY - 2, 0] };
  };
  return {
    body,
    armL: arm(-W / 2 - armW),
    armR: arm(W / 2),
    legL,
    legR,
    neck,
    handY,
    armX: W / 2 + armW,
    W,
    D,
    zf,
  };
}

/** Big friendly cartoon eyes on a face whose front is at z = zf. */
function eyes(g: Grid, y: number, zf: number, spread: number, o: { white?: string; pupil?: string; size?: number; look?: number; brow?: string; angry?: boolean } = {}) {
  const s = o.size ?? 4;
  const look = o.look ?? 0;
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? -spread - s : spread;
    g.box(x0, y, zf, s, s, 1, o.white ?? "#ffffff");
    const px = side < 0 ? x0 + s - 2 - look : x0 + look;
    g.box(px, y, zf + 1, 2, 2, 1, o.pupil ?? "#141018");
    if (o.brow) {
      // angled brows: inner end lower when angry
      for (let i = 0; i < s + 1; i++) {
        const x = side < 0 ? x0 - 1 + i : x0 + s - i;
        const dy = o.angry ? Math.floor(i / 2) : 0;
        g.box(x, y + s + 1 - dy + (o.angry ? 1 : 0), zf, 1, 1, 2, o.brow);
      }
    }
  }
}

function bearHead(fur: string, muzzle: string, o: { eyeWhite?: string; pupil?: string; brow?: string } = {}): Grid {
  const g = new Grid();
  g.box(-9, 0, -8, 18, 16, 16, fur, 3);
  // cheeks
  g.ellipsoid(-6, 4, 3, 4, 4, 5, fur).ellipsoid(6, 4, 3, 4, 4, 5, fur);
  // ears
  for (const x of [-7, 7]) {
    g.ellipsoid(x, 16, -1, 3.5, 3.5, 2.2, fur);
    g.paint(x - 2, 15, 0, 4, 3, 1, tint(muzzle, -0.1));
  }
  // muzzle, nose, mouth
  g.box(-4, 1, 7, 8, 6, 3, muzzle, 1);
  g.box(-2, 5, 9, 4, 2, 2, "#1a1210", 0);
  g.box(-1, 4, 10, 2, 1, 1, "#1a1210");
  g.paint(-3, 2, 9, 6, 1, 1, tint(muzzle, -0.35));
  eyes(g, 8, 7, 1, { white: o.eyeWhite, pupil: o.pupil, size: 4, brow: o.brow ?? tint(fur, -0.3), angry: true });
  return g;
}

function humanHead(skin: string, hair: string): Grid {
  const g = new Grid();
  g.box(-8, 0, -7, 16, 16, 14, skin, 2);
  // ears
  g.box(-9, 5, -1, 1, 4, 3, tint(skin, -0.06)).box(8, 5, -1, 1, 4, 3, tint(skin, -0.06));
  // hair cap
  g.box(-8, 12, -7, 16, 5, 14, hair, 2);
  g.box(-8, 6, -7, 2, 7, 11, hair).box(6, 6, -7, 2, 7, 11, hair);
  g.box(-8, 4, -8, 16, 9, 2, hair, 1);
  // nose
  g.box(-1, 5, 7, 2, 3, 1, tint(skin, -0.08));
  return g;
}

// ---------------------------------------------------------------------------------------------
// The cast

const CAST: Record<string, () => CharSrc> = {
  bull: () => {
    const suit = "#2a4aa8";
    const h = humanoid({ suit, suitColor: suit, pants: "#20387f", shoes: "#141a2a", hands: "#8a5a34", shirt: "#ffffff", tie: "#ffcf3a", W: 22, H: 20, D: 12 });
    const fur = "#9a6238";
    const head = new Grid();
    head.box(-9, 0, -8, 18, 17, 16, fur, 3);
    head.box(-6, 0, 6, 12, 8, 4, "#e2b48a", 2); // muzzle
    head.box(-4, 4, 9, 2, 2, 1, "#3a2010").box(2, 4, 9, 2, 2, 1, "#3a2010"); // nostrils
    // gold nose ring
    head.box(-2, -1, 10, 4, 1, 1, "#ffcf3a").box(-3, 0, 10, 1, 2, 1, "#ffcf3a").box(2, 0, 10, 1, 2, 1, "#ffcf3a");
    eyes(head, 9, 7, 1, { size: 4, brow: "#5a3218" });
    head.box(-4, 16, -4, 8, 3, 7, tint(fur, -0.16), 1); // tuft
    // ears
    head.box(-12, 10, -2, 3, 3, 4, fur).box(9, 10, -2, 3, 3, 4, fur);
    head.paint(-12, 10, 1, 3, 3, 1, "#e2b48a").paint(9, 10, 1, 3, 3, 1, "#e2b48a");
    // horns, the left one chipped
    const horn = "#f3e7c8";
    head.box(-14, 13, -2, 5, 3, 3, horn).box(-16, 14, -2, 3, 6, 3, horn).box(-16, 20, -1, 2, 2, 2, tint(horn, 0.05));
    head.box(9, 13, -2, 5, 3, 3, horn).box(13, 14, -2, 3, 3, 3, horn).box(13, 17, -2, 2, 1, 2, tint(horn, -0.1));
    return { parts: { body: { grid: h.body, pivot: [0, 14, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, h.neck, 0] }, armL: h.armL, armR: h.armR, legL: h.legL, legR: h.legR }, top: h.neck + 22 };
  },

  bear_cub: () => {
    const suit = "#7a4a2a";
    const h = humanoid({ suit, suitColor: suit, pants: "#5d3920", shoes: "#2a1a10", hands: "#8c5a34", shirt: "#f1ead8", tie: "#e0402f", W: 18, H: 18, D: 11, legH: 12, armLen: 15 });
    const head = bearHead("#8c5a34", "#e0c08f");
    return { parts: { body: { grid: h.body, pivot: [0, 12, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, h.neck, 0] }, armL: h.armL, armR: h.armR, legL: h.legL, legR: h.legR }, top: h.neck + 20 };
  },

  great_bear: () => {
    const suit = "#2a2430";
    const h = humanoid({ suit: pinstripe(suit, "#4a4256"), suitColor: suit, pants: "#1b161e", shoes: "#0d0a0e", hands: "#3a2a22", shirt: "#ffcf3a", tie: "#c21f1f", W: 26, H: 22, D: 15, legH: 14, legW: 8, armW: 8, armLen: 18 });
    // gold chain draped across the chest
    for (let i = -8; i <= 8; i++) {
      const y = h.neck - 4 - Math.round(4 - (i * i) / 16);
      h.body.box(i, y, h.zf + 1, 1, 1, 1, i % 2 ? "#ffcf3a" : "#ffe27a");
    }
    h.body.box(-2, h.neck - 11, h.zf + 1, 4, 4, 1, "#ffcf3a").paint(-1, h.neck - 10, h.zf + 1, 2, 2, 1, "#c21f1f");
    const head = bearHead("#3a2a22", "#8a6a50", { eyeWhite: "#ffd0c8", pupil: "#e0201a", brow: "#120c0a" });
    // crown
    head.box(-7, 16, -5, 14, 3, 10, "#ffcf3a", 0);
    for (const x of [-7, -2, 3]) head.box(x, 19, -5, 4, x === -2 ? 5 : 3, 10, "#ffcf3a", 1);
    head.paint(-1, 17, 4, 2, 1, 1, "#e0402f").paint(-6, 17, 4, 2, 1, 1, "#3a8cff").paint(4, 17, 4, 2, 1, 1, "#3a8cff");
    // cigar
    head.box(3, 2, 9, 2, 2, 6, "#6a3e1e").box(3, 2, 15, 2, 2, 1, "#ff7a2a");
    return { parts: { body: { grid: h.body, pivot: [0, 14, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, h.neck, 0] }, armL: h.armL, armR: h.armR, legL: h.legL, legR: h.legR }, top: h.neck + 24 };
  },

  paper_hands: () => {
    const suit = "#cfd8e3";
    const h = humanoid({ suit, suitColor: suit, pants: "#8a96a8", shoes: "#3a3f48", hands: "#ffffff", shirt: "#ffffff", tie: "#7fb8ff", W: 18, H: 17, D: 10, legH: 13, armLen: 14, armW: 5 });
    // the hands are literally paper: ruled sheets clutched in each fist
    for (const part of [h.armL, h.armR]) {
      const x0 = part.pivot[0] - 4;
      part.grid.box(x0, h.handY - 9, 2, 8, 10, 1, (_x, y) => (y % 3 === 0 ? "#9aa6b8" : "#ffffff"));
    }
    const head = humanHead("#f2d6b0", "#e8c547");
    eyes(head, 7, 6, 1, { size: 4, look: 1, brow: "#b08a2a" });
    head.box(-2, 2, 6, 4, 2, 1, "#7a2a20"); // wobbly mouth
    head.box(9, 9, 2, 1, 3, 2, "#7fd3ff").box(9, 8, 3, 1, 1, 1, "#bfe9ff"); // sweat drop
    return {
      parts: { body: { grid: h.body, pivot: [0, 13, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, h.neck, 0] }, armL: h.armL, armR: h.armR, legL: h.legL, legR: h.legR },
      top: h.neck + 26,
      rest: { armL: [0, 0, -(Math.PI - 0.4)], armR: [0, 0, Math.PI - 0.4] },
    };
  },

  panic_seller: () => {
    const suit = "#5b6270";
    const h = humanoid({ suit, suitColor: suit, pants: "#3a3f48", shoes: "#1b1d22", hands: "#e7b48f", shirt: "#ffffff", tie: "#2f6fe0", W: 20, H: 19, D: 11 });
    // phone clamped to the ear in the right hand
    const px = h.armR.pivot[0] - 2;
    h.armR.grid.box(px, h.handY - 1, 3, 4, 8, 2, "#16161c").paint(px, h.handY, 4, 4, 6, 1, "#39ff88");
    const head = humanHead("#e98a6a", "#2a2018");
    // spikes of panicked hair
    for (const [x, z, hh] of [[-6, -3, 4], [-2, -1, 6], [2, -3, 5], [5, 0, 3], [-4, 2, 3]] as const) head.box(x, 16, z, 3, hh, 3, "#2a2018");
    eyes(head, 7, 6, 1, { size: 4, brow: "#2a2018" });
    head.box(-3, 1, 6, 6, 4, 1, "#3a0a08").paint(-2, 3, 6, 4, 1, 1, "#ffffff"); // screaming
    return {
      parts: { body: { grid: h.body, pivot: [0, 14, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, h.neck, 0] }, armL: h.armL, armR: h.armR, legL: h.legL, legR: h.legR },
      top: h.neck + 22,
      rest: { armR: [-0.4, 0, Math.PI * 0.8] },
    };
  },

  fud_spreader: () => {
    const cloak = "#5a3a8a";
    const h = humanoid({ suit: cloak, suitColor: cloak, pants: cloak, shoes: cloak, hands: "#c9a0e0", robe: tint(cloak, -0.04), W: 20, H: 20, D: 13 });
    // rope belt
    h.body.paint(-11, 14, -8, 22, 1, 16, "#d9b45a");
    // megaphone held out in front (cone along the arm, which rests pointing forward)
    const mx = h.armR.pivot[0];
    for (let i = 0; i < 9; i++) {
      const r = 1.5 + i * 0.45;
      h.armR.grid.cylinder(mx, h.handY - 1 - i, 0, r, 1, r, i === 8 ? "#ffd08a" : i % 3 === 0 ? "#ff8c2a" : "#ff9f45");
    }
    const head = new Grid();
    head.ellipsoid(0, 9, 0, 10, 11, 10, cloak);
    head.box(-3, 18, -4, 6, 4, 6, cloak, 1); // hood point
    head.box(-6, 2, 4, 12, 12, 7, "#140c1e", 2); // the dark inside of the hood
    head.carve(-5, 3, 9, 10, 10, 2);
    head.box(-5, 8, 8, 3, 2, 1, "#ff5af0").box(2, 8, 8, 3, 2, 1, "#ff5af0");
    head.box(-3, 4, 8, 6, 1, 1, "#7a2a7a"); // grin
    return {
      parts: { body: { grid: h.body, pivot: [0, 14, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, h.neck - 1, 0] }, armL: h.armL, armR: h.armR },
      top: h.neck + 22,
      gait: "float",
      rest: { armR: [-1.35, 0, 0.15] },
    };
  },

  leverage_shark: () => {
    const suit = "#1f2d4a";
    const h = humanoid({ suit: pinstripe(suit, "#2d3f66", 5), suitColor: suit, pants: "#162036", shoes: "#0c111d", hands: "#6f8aa6", shirt: "#ffffff", tie: "#ffcf3a", W: 24, H: 21, D: 13 });
    const skin = "#6f8aa6";
    const head = new Grid();
    head.box(-8, 0, -9, 16, 14, 18, skin, 3);
    head.box(-6, 0, 8, 12, 10, 5, skin, 2); // snout
    head.paint(-8, 0, -9, 16, 5, 30, (_x, _y, z) => (z > -4 ? "#e8eef4" : null)); // pale jaw
    // jaw line + teeth
    head.paint(-8, 5, -2, 16, 1, 30, "#3a1820");
    for (let x = -5; x < 6; x += 2) head.box(x, 4, 12, 1, 2, 1, "#ffffff");
    for (const x of [-8, 7]) {
      head.paint(x, 2, 0, 1, 2, 10, (_x, _y, z) => (z % 3 === 0 ? "#4a5d74" : null)); // gills
      head.box(x === -8 ? -9 : 8, 8, 4, 1, 3, 3, "#0c0c10"); // beady eyes
    }
    head.box(-1, 14, -6, 2, 3, 8, tint(skin, -0.12)).box(-1, 17, -6, 2, 3, 5, tint(skin, -0.12)).box(-1, 20, -6, 2, 2, 2, tint(skin, -0.12)); // fin
    return { parts: { body: { grid: h.body, pivot: [0, 14, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, h.neck, 0] }, armL: h.armL, armR: h.armR, legL: h.legL, legR: h.legR }, top: h.neck + 23 };
  },

  bull_trap: () => {
    // A wooden crate dressed up as a bull: looks like a rally, is a box of springs.
    const wood = "#c58a4a";
    const body = new Grid();
    body.box(-12, 9, -8, 24, 18, 16, planks(wood), 1);
    // frame
    for (const [x, z] of [[-12, -8], [11, -8], [-12, 7], [11, 7]] as const) body.box(x, 9, z, 1, 18, 1, tint(wood, -0.25));
    body.paint(-12, 9, 7, 24, 1, 1, tint(wood, -0.25)).paint(-12, 26, 7, 24, 1, 1, tint(wood, -0.25));
    // UP ONLY sticker with an arrow
    body.box(-6, 13, 8, 12, 9, 1, "#2fb36b");
    for (let i = 0; i < 4; i++) body.box(-i, 19 - i, 9, 1 + i * 2, 1, 1, "#ffffff");
    body.box(-1, 14, 9, 2, 3, 1, "#ffffff");
    // springs for legs
    const spring = (x: number): PartSrc => {
      const g = new Grid();
      for (let y = 0; y < 10; y++) g.cylinder(x, y, 0, y % 2 ? 2.6 : 3.2, 1, y % 2 ? 2.6 : 3.2, y % 2 ? "#6d7585" : "#c9d2de");
      g.box(x - 3, 0, -3, 6, 1, 6, "#3a3f48");
      return { grid: g, pivot: [x, 10, 0] };
    };
    const head = new Grid();
    head.box(-9, 0, -7, 18, 13, 15, planks(tint(wood, 0.05)), 1);
    head.box(-5, 0, 8, 10, 6, 3, tint(wood, 0.16), 1);
    head.box(-3, 3, 11, 2, 2, 1, "#3a2010").box(1, 3, 11, 2, 2, 1, "#3a2010");
    head.box(-2, -1, 11, 4, 1, 1, "#ffcf3a").box(-3, 0, 11, 1, 2, 1, "#ffcf3a").box(2, 0, 11, 1, 2, 1, "#ffcf3a");
    head.box(-7, 8, 8, 4, 3, 1, "#ff3b2f").box(3, 8, 8, 4, 3, 1, "#ff3b2f");
    head.box(-6, 9, 9, 2, 1, 1, "#ffe066").box(4, 9, 9, 2, 1, 1, "#ffe066");
    for (const s of [-1, 1]) {
      const x = s < 0 ? -14 : 9;
      head.box(x, 9, -2, 5, 3, 3, "#ffcf3a").box(s < 0 ? -16 : 13, 10, -2, 3, 7, 3, "#ffcf3a").box(s < 0 ? -16 : 14, 17, -1, 2, 2, 2, "#ffe27a");
    }
    // little crowbar arms
    const bar = (x0: number): PartSrc => {
      const g = new Grid();
      g.box(x0, 10, -1, 3, 14, 3, "#d23f2b").box(x0, 8, -1, 3, 2, 6, "#d23f2b");
      return { grid: g, pivot: [x0 + 1.5, 23, 0] };
    };
    return {
      parts: { body: { grid: body, pivot: [0, 10, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, 26, 0] }, armL: bar(-15), armR: bar(12), legL: spring(-6), legR: spring(6) },
      top: 47,
      gait: "hop",
    };
  },
};

// ---------------------------------------------------------------------------------------------
// Phase 3: three more traders and the Act 2 / Act 3 cast

/** The usual six-part rig from a humanoid and a head grid. */
function suited(h: Humanoid, head: Grid, o: { top?: number; headAt?: number; gait?: Gait; rest?: CharSrc["rest"]; legs?: boolean } = {}): CharSrc {
  const parts: CharSrc["parts"] = {
    body: { grid: h.body, pivot: [0, 14, 0] },
    head: { grid: head, pivot: [0, 0, 0], at: [0, o.headAt ?? h.neck, 0] },
    armL: h.armL,
    armR: h.armR,
  };
  if (h.legL && h.legR) {
    parts.legL = h.legL;
    parts.legR = h.legR;
  }
  return { parts, top: o.top ?? h.neck + 22, gait: o.gait, rest: o.rest };
}

/** A boxy robot head with a screen face. */
function botHead(shell: string, screen: string, glow: string, o: { w?: number; h?: number; antenna?: string; visor?: boolean } = {}): Grid {
  const w = o.w ?? 16;
  const hh = o.h ?? 13;
  const g = new Grid();
  g.box(-w / 2, 0, -7, w, hh, 14, shell, 2);
  g.box(-w / 2 + 2, 2, 6, w - 4, hh - 4, 2, screen, 1);
  if (o.visor) {
    g.box(-w / 2 + 2, hh / 2 - 1, 8, w - 4, 2, 1, glow);
  } else {
    g.box(-5, hh / 2, 8, 3, 3, 1, glow).box(2, hh / 2, 8, 3, 3, 1, glow);
    g.box(-3, 3, 8, 6, 1, 1, glow);
  }
  // ear bolts
  g.box(-w / 2 - 1, hh / 2 - 2, -2, 1, 4, 4, tint(shell, -0.25)).box(w / 2, hh / 2 - 2, -2, 1, 4, 4, tint(shell, -0.25));
  if (o.antenna) g.box(-1, hh, -1, 2, 5, 2, tint(shell, -0.2)).box(-2, hh + 5, -2, 4, 3, 4, o.antenna, 1);
  return g;
}

/** Big dark sunglasses across a face whose front is at z = zf. */
function shades(g: Grid, y: number, zf: number, color = "#141018", glint = "#7fe8ff") {
  g.box(-7, y, zf, 6, 3, 1, color).box(1, y, zf, 6, 3, 1, color).box(-1, y + 1, zf, 2, 1, 1, color);
  g.box(-6, y + 2, zf + 1, 2, 1, 1, glint).box(2, y + 2, zf + 1, 2, 1, 1, glint);
}

function holdInRight(h: Humanoid, fn: (g: Grid, x: number, y: number) => void) {
  fn(h.armR.grid, h.armR.pivot[0], h.handY);
}

const PHASE3_CAST: Record<string, () => CharSrc> = {
  // --- Traders -------------------------------------------------------------------------------
  quant: () => {
    const hoodie = "#3a3f58";
    const h = humanoid({ suit: hoodie, suitColor: hoodie, pants: "#26293a", shoes: "#eaeaea", hands: "#e7b48f", shirt: "#55e0ff", W: 18, H: 19, D: 11, legH: 13, armLen: 15 });
    // hoodie pocket and drawstrings
    h.body.paint(-6, 15, h.zf, 12, 5, 1, tint(hoodie, -0.12));
    h.body.box(-3, h.neck - 9, h.zf + 1, 1, 6, 1, "#ffffff").box(2, h.neck - 9, h.zf + 1, 1, 6, 1, "#ffffff");
    // laptop held open in the left hand
    h.armL.grid.box(h.armL.pivot[0] - 6, h.handY - 1, 2, 12, 1, 8, "#c9d2de").box(h.armL.pivot[0] - 6, h.handY, 9, 12, 8, 1, "#c9d2de");
    h.armL.grid.paint(h.armL.pivot[0] - 5, h.handY + 1, 9, 10, 6, 1, (x, y) => ((x + y) % 3 === 0 ? "#3dff8f" : "#10261a"));
    const head = humanHead("#e7b48f", "#1d1a24");
    // round glasses
    for (const x0 of [-7, 1]) {
      head.box(x0, 6, 7, 6, 5, 1, "#141018").carve(x0 + 1, 7, 7, 4, 3, 1);
      head.box(x0 + 1, 7, 6, 4, 3, 1, "#ffffff").box(x0 + 2, 8, 7, 2, 2, 1, "#141018");
    }
    head.box(-2, 2, 7, 4, 1, 1, "#7a3a2a");
    // hood bunched behind the neck
    head.box(-9, 0, -9, 18, 6, 4, hoodie, 1);
    return suited(h, head, { top: h.neck + 22, rest: { armL: [-0.9, 0, 0.1] } });
  },

  degen: () => {
    const shirt: Paint = (x, y) => (((x + y * 2) % 7 + 7) % 7 < 2 ? "#ff6fae" : ((x * 3 + y) % 5 + 5) % 5 === 0 ? "#ffd43b" : "#2fd3c8");
    const h = humanoid({ suit: shirt, suitColor: "#2fd3c8", pants: "#f3e7c8", shoes: "#ff3b2f", hands: "#c98a5a", W: 20, H: 18, D: 11, legH: 12, armLen: 14 });
    // gold chain
    for (let i = -6; i <= 6; i++) h.body.box(i, h.neck - 3 - Math.round(3 - (i * i) / 12), h.zf + 1, 1, 1, 1, i % 2 ? "#ffcf3a" : "#ffe27a");
    // a big pink die in the right hand
    holdInRight(h, (g, x, y) => {
      g.box(x - 4, y - 7, 1, 8, 8, 8, "#ff6fae", 1);
      for (const [dx, dy] of [[-2, -5], [1, -2], [-2, -2], [1, -5]] as const) g.box(x + dx, y + dy, 9, 1, 1, 1, "#ffffff");
    });
    const head = humanHead("#c98a5a", "#ff8c2a");
    // messy spikes and a backwards cap
    head.box(-8, 13, -7, 16, 4, 14, "#3a8cff", 2).box(-4, 12, -11, 8, 2, 5, "#3a8cff");
    shades(head, 7, 7, "#1b1b22", "#ff6fae");
    head.box(-3, 2, 7, 6, 2, 1, "#ffffff").paint(-3, 2, 7, 6, 1, 1, "#7a2a20"); // big grin
    return suited(h, head, { top: h.neck + 22, rest: { armR: [-0.5, 0, 0.3] } });
  },

  whale: () => {
    const suit = "#1f3a6a";
    const h = humanoid({ suit: pinstripe(suit, "#2d4d86", 5), suitColor: suit, pants: "#162a4d", shoes: "#0c111d", hands: "#4a7fc0", shirt: "#ffffff", tie: "#ffd43b", W: 28, H: 22, D: 16, legH: 12, legW: 9, armW: 8, armLen: 16 });
    const skin = "#4a7fc0";
    const head = new Grid();
    head.ellipsoid(0, 9, 1, 13, 10, 12, skin);
    // pale belly-stripes on the jaw
    head.paint(-13, 0, 4, 26, 6, 12, (_x, y) => (y % 2 ? "#e8f2ff" : "#cfe2f7"));
    eyes(head, 9, 11, 4, { size: 3, brow: "#1b2a4a" });
    head.box(-5, 5, 12, 10, 1, 1, "#1b2a4a"); // smile
    // blowhole spray
    head.box(-1, 19, -1, 2, 2, 2, "#1b2a4a");
    for (const [x, y] of [[-3, 22], [2, 23], [0, 25], [-4, 26], [4, 26]] as const) head.box(x, y, 0, 2, 2, 2, "#bfe9ff");
    // monocle
    head.box(4, 8, 12, 5, 5, 1, "#ffcf3a").carve(5, 9, 12, 3, 3, 1);
    return suited(h, head, { top: h.neck + 28 });
  },

  // --- Act 2: The Dark Pool -----------------------------------------------------------------
  shill_bot: () => {
    const shell = "#ff4fe0";
    const body = new Grid();
    body.box(-8, 8, -6, 16, 14, 12, shell, 2);
    body.box(-6, 11, 6, 12, 8, 1, "#1b1f4a");
    // "100x" ticker on the chest screen
    for (const [x, y] of [[-5, 14], [-3, 13], [-1, 15], [1, 14], [3, 16], [5, 17]] as const) body.box(x, y, 7, 1, 1, 1, "#3dff8f");
    // one wheel instead of legs
    body.cylinder(0, 0, 0, 5, 8, 5, "#2b3170").paint(-5, 3, -5, 10, 2, 10, "#2de2ff");
    const arm = (x0: number): PartSrc => {
      const g = new Grid();
      g.box(x0, 10, -1, 3, 10, 3, "#c9d2de").box(x0 - 1, 6, -2, 5, 4, 5, shell, 1);
      return { grid: g, pivot: [x0 + 1.5, 19, 0] };
    };
    const head = botHead("#ffffff", "#1b1f4a", "#ff4fe0", { w: 14, h: 11, antenna: "#ffd43b" });
    // a megaphone on the antenna side
    head.box(7, 4, 2, 4, 4, 6, "#ff9f45", 1);
    return { parts: { body: { grid: body, pivot: [0, 8, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, 22, 0] }, armL: arm(-11), armR: arm(8) }, top: 40, gait: "hop" };
  },

  phisher: () => {
    const hood = "#2a2f5a";
    const h = humanoid({ suit: hood, suitColor: hood, pants: "#1b1f3a", shoes: "#0b0d2a", hands: "#a8b8e0", W: 20, H: 19, D: 12 });
    h.body.paint(-6, 15, h.zf, 12, 5, 1, tint(hood, -0.12));
    // fishing rod with a glowing email hook
    holdInRight(h, (g, x, y) => {
      for (let i = 0; i < 16; i++) g.box(x - 1 + Math.floor(i / 5), y + i, 3 + i, 2, 1, 1, "#8a5a34");
      g.box(x + 2, y - 6, 19, 1, 22, 1, "#e8eef4");
      g.box(x - 1, y - 11, 17, 6, 5, 2, "#2de2ff").paint(x, y - 10, 19, 4, 3, 1, "#ffffff");
    });
    const head = new Grid();
    head.ellipsoid(0, 9, 0, 10, 11, 10, hood);
    head.box(-6, 2, 4, 12, 12, 7, "#05061a", 2);
    head.carve(-5, 3, 9, 10, 10, 2);
    head.box(-5, 8, 8, 3, 2, 1, "#2de2ff").box(2, 8, 8, 3, 2, 1, "#2de2ff");
    head.box(-3, 4, 8, 6, 1, 1, "#2de2ff");
    return suited(h, head, { rest: { armR: [-0.9, 0, 0.1] } });
  },

  front_runner: () => {
    const suit = "#14162e";
    const h = humanoid({ suit: pinstripe(suit, "#2de2ff", 6), suitColor: suit, pants: "#0b0d1e", shoes: "#2de2ff", hands: "#c0c8e0", shirt: "#0b0d1e", tie: "#2de2ff", W: 18, H: 19, D: 11, legH: 15 });
    const head = botHead("#20234a", "#05061a", "#2de2ff", { w: 15, h: 13, visor: true });
    // racing stripe
    head.paint(-1, 0, -7, 2, 13, 14, "#ff4fe0");
    return suited(h, head, { top: h.neck + 19, rest: { armL: [0.5, 0, 0], armR: [-0.5, 0, 0] } });
  },

  pump_dumper: () => {
    const h = humanoid({ suit: "#ff8c2a", suitColor: "#ff8c2a", pants: "#2b3170", shoes: "#ffffff", hands: "#d99a6a", W: 26, H: 20, D: 13, armW: 8, armLen: 16, legH: 12 });
    // tank top: bare shoulders
    h.body.paint(-13, h.neck - 6, -7, 5, 6, 14, "#d99a6a").paint(8, h.neck - 6, -7, 5, 6, 14, "#d99a6a");
    h.body.box(-4, 20, h.zf + 1, 8, 6, 1, "#ffffff");
    for (let i = 0; i < 4; i++) h.body.box(-2 + i, 21 + i, h.zf + 2, 1, 1, 1, "#2fb36b"); // pump arrow
    for (const part of [h.armL, h.armR]) part.grid.paint(part.pivot[0] - 4, h.handY + 5, -4, 8, 16, 8, "#d99a6a");
    // dumbbell
    holdInRight(h, (g, x, y) => g.box(x - 7, y + 1, -1, 14, 2, 2, "#3a3f48").box(x - 9, y - 1, -3, 3, 6, 6, "#1b1b22", 1).box(x + 6, y - 1, -3, 3, 6, 6, "#1b1b22", 1));
    const head = humanHead("#d99a6a", "#ffd43b");
    head.box(-8, 15, -7, 16, 3, 14, "#ffd43b", 1);
    shades(head, 7, 7, "#ff3b2f", "#ffd43b");
    head.box(-3, 2, 7, 6, 2, 1, "#ffffff");
    return suited(h, head, { top: h.neck + 20 });
  },

  rug_puller: () => {
    const suit = "#5a2a6a";
    const h = humanoid({ suit, suitColor: suit, pants: "#3a1a46", shoes: "#141018", hands: "#e0b48a", shirt: "#ffcf3a", tie: "#ff4fe0", W: 22, H: 21, D: 13 });
    // a rolled-up patterned rug over the shoulder
    const rug: Paint = (x, y, z) => (((x + y + z) % 4 + 4) % 4 < 2 ? "#e0402f" : "#ffcf3a");
    h.body.cylinder(0, h.neck + 1, -9, 3.5, 4, 3.5, rug);
    for (let x = -16; x <= 16; x++) h.body.ellipsoid(x, h.neck + 2, -8, 1, 3.5, 3.5, rug);
    const head = humanHead("#e0b48a", "#1b1018");
    head.box(-9, 14, -9, 18, 2, 18, "#141018").box(-6, 16, -6, 12, 6, 12, "#141018"); // fedora
    head.paint(-6, 16, -6, 12, 2, 12, "#ff4fe0");
    eyes(head, 7, 6, 1, { size: 4, brow: "#1b1018", angry: true });
    head.box(-4, 2, 7, 8, 1, 1, "#1b1018").box(-5, 3, 7, 1, 1, 1, "#1b1018").box(4, 3, 7, 1, 1, 1, "#1b1018"); // smirk + moustache
    return suited(h, head, { top: h.neck + 24, rest: { armL: [0, 0, -2.5] } });
  },

  spoofer: () => {
    const suit = "#1b1f4a";
    const h = humanoid({ suit, suitColor: suit, pants: "#11142e", shoes: "#05061a", hands: "#ffffff", shirt: "#ffffff", tie: "#ff4fe0", W: 20, H: 21, D: 12 });
    // cape
    h.body.box(-12, 4, -8, 24, h.neck - 4, 2, (_x, y) => (y < 8 ? "#ff4fe0" : "#7a1a6a"));
    // wand of fake orders
    holdInRight(h, (g, x, y) => g.box(x - 1, y - 8, 3, 2, 12, 2, "#141018").box(x - 1, y - 9, 3, 2, 2, 2, "#ffffff"));
    const head = humanHead("#f2e8ff", "#141018");
    // tall top hat
    head.box(-10, 15, -9, 20, 2, 18, "#141018").box(-7, 17, -7, 14, 13, 14, "#141018", 1).paint(-7, 18, -7, 14, 2, 14, "#2de2ff");
    // a mask over the eyes
    head.box(-8, 7, 7, 16, 4, 1, "#2de2ff").box(-5, 8, 8, 3, 2, 1, "#ffffff").box(2, 8, 8, 3, 2, 1, "#ffffff");
    head.box(-2, 2, 7, 4, 1, 1, "#7a1a6a");
    return suited(h, head, { top: h.neck + 32, rest: { armR: [-0.7, 0, 0.2] } });
  },

  honeypot: () => {
    // a walking honey jar with a lid for a hat
    const jar = (x: number, y: number) => (y > 22 ? "#ffcf3a" : (x + y) % 6 === 0 ? "#ffe27a" : "#f5a800");
    const body = new Grid();
    body.cylinder(0, 8, 0, 12, 20, 10, jar);
    body.cylinder(0, 27, 0, 9, 3, 8, "#f5a800");
    body.paint(-8, 12, 7, 16, 8, 4, "#fff3b0");
    for (const [x, y] of [[-5, 16], [-2, 15], [1, 17], [4, 15]] as const) body.box(x, y, 10, 2, 2, 1, "#7a4a1a"); // HONEY
    // drips
    for (const x of [-9, -3, 6]) body.box(x, 24, 8, 2, 5, 1, "#ffcf3a");
    const legs = (x: number): PartSrc => {
      const g = new Grid();
      g.box(x - 2, 0, -2, 4, 9, 4, "#141018", 1).box(x - 3, 0, -2, 6, 2, 7, "#141018");
      return { grid: g, pivot: [x, 9, 0] };
    };
    const arm = (x0: number): PartSrc => {
      const g = new Grid();
      g.box(x0, 10, -2, 4, 12, 4, "#141018", 1).box(x0 - 1, 7, -3, 6, 4, 6, "#ffcf3a", 1);
      return { grid: g, pivot: [x0 + 2, 21, 0] };
    };
    const head = new Grid();
    head.cylinder(0, 0, 0, 10, 4, 9, "#8a5a34").paint(-10, 3, -9, 20, 1, 18, "#6a3e1e");
    // googly eyes peeking from under the lid
    eyes(head, -4, 9, 1, { size: 4, brow: "#6a3e1e" });
    // bee buzzing around
    head.box(10, 9, 0, 4, 3, 3, (x) => (x % 2 ? "#ffcf3a" : "#141018")).box(11, 12, 1, 2, 1, 1, "#e8f2ff");
    return { parts: { body: { grid: body, pivot: [0, 9, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, 30, 0] }, armL: arm(-15), armR: arm(11), legL: legs(-5), legR: legs(5) }, top: 46 };
  },

  liquidity_pool: () => {
    // a little inflatable pool full of coins, floating
    const body = new Grid();
    body.cylinder(0, 0, 0, 13, 6, 11, (x, y, z) => (y > 3 ? (((Math.atan2(z, x) * 6) | 0) % 2 ? "#ff4fe0" : "#ffffff") : "#2de2ff"));
    body.cylinder(0, 2, 0, 10, 4, 8, "#7fe8ff");
    for (const [x, z] of [[-4, -2], [3, 1], [0, 4], [-2, 3], [5, -3]] as const) body.box(x, 5, z, 3, 1, 3, "#ffcf3a");
    const head = new Grid();
    head.ellipsoid(0, 5, 0, 7, 6, 6, "#2de2ff");
    eyes(head, 4, 5, 1, { size: 3 });
    head.box(-2, 1, 6, 4, 1, 1, "#1b1f4a");
    // a stolen relic glinting on top (generic gem)
    head.box(-2, 11, -2, 4, 4, 4, "#ffd43b", 1).box(-1, 15, -1, 2, 1, 2, "#ffffff");
    // it hovers at table height so it can be seen (and hit) over the desk
    return { parts: { body: { grid: body, pivot: [0, 0, 0], at: [0, 22, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, 28, 0] } }, top: 48, gait: "float" };
  },

  rug_lord: () => {
    const suit = "#3a1a46";
    const h = humanoid({ suit: pinstripe(suit, "#5a2a6a", 4), suitColor: suit, pants: "#24102c", shoes: "#ffcf3a", hands: "#d9a07a", shirt: "#ff4fe0", tie: "#ffcf3a", W: 28, H: 23, D: 16, legH: 14, legW: 9, armW: 8, armLen: 18 });
    // fur-trimmed cape and a flying carpet under the feet
    h.body.box(-15, 6, -10, 30, h.neck - 6, 2, "#7a1a6a").paint(-15, h.neck - 3, -10, 30, 3, 2, "#ffffff");
    const carpet: Paint = (x, _y, z) => ((Math.abs(x) + Math.abs(z)) % 6 < 2 ? "#ffcf3a" : (Math.abs(x) + Math.abs(z)) % 6 < 4 ? "#e0402f" : "#2a2f5a");
    h.body.box(-20, -1, -12, 40, 1, 24, carpet);
    for (const x of [-21, 20]) for (let z = -12; z < 12; z += 3) h.body.box(x, -1, z, 1, 1, 1, "#ffcf3a");
    const head = humanHead("#d9a07a", "#141018");
    head.box(-8, 13, -7, 16, 3, 14, "#141018");
    // crown of tokens
    head.box(-8, 16, -6, 16, 3, 12, "#ffcf3a", 0);
    for (const x of [-8, -3, 2, 6]) head.box(x, 19, -6, 3, 4, 12, "#ffcf3a", 1);
    head.paint(-2, 17, 6, 3, 1, 1, "#ff4fe0");
    shades(head, 7, 7, "#141018", "#ff4fe0");
    head.box(-4, 2, 7, 8, 2, 1, "#ffffff").paint(-4, 2, 7, 8, 1, 1, "#ffcf3a"); // gold grin
    return suited(h, head, { top: h.neck + 28 });
  },

  wash_trader: () => {
    // a washing machine in a suit, endlessly trading with itself
    const suit = "#2f6fe0";
    const h = humanoid({ suit, suitColor: suit, pants: "#1d4a9a", shoes: "#ffffff", hands: "#e8eef4", shirt: "#ffffff", tie: "#2de2ff", W: 26, H: 21, D: 15, legH: 13, legW: 9, armW: 8, armLen: 17 });
    const head = new Grid();
    head.box(-11, 0, -9, 22, 20, 18, "#f3f6fa", 2);
    head.box(-10, 16, 8, 20, 3, 2, "#c9d2de");
    for (const x of [-8, -5]) head.box(x, 17, 10, 2, 1, 1, "#2de2ff");
    // porthole with suds and coins spinning inside
    head.cylinder(0, 2, 9, 7, 13, 1, "#8a96a8");
    head.ellipsoid(0, 8, 9.5, 7, 7, 1, "#8a96a8");
    head.ellipsoid(0, 8, 10, 5.5, 5.5, 1, (x, y) => ((x * x + y) % 3 === 0 ? "#ffcf3a" : "#bfe9ff"));
    head.box(-3, 8, 11, 2, 2, 1, "#141018").box(2, 8, 11, 2, 2, 1, "#141018"); // eyes in the suds
    return suited(h, head, { top: h.neck + 22 });
  },

  // --- Act 3: The Liquidation Core ----------------------------------------------------------
  margin_clerk: () => {
    const h = humanoid({ suit: "#8a8580", suitColor: "#8a8580", pants: "#5a5550", shoes: "#2a2622", hands: "#e7c09a", shirt: "#ffffff", tie: "#ff3b2f", W: 20, H: 19, D: 11, armLen: 15 });
    // sleeve garters
    for (const part of [h.armL, h.armR]) part.grid.paint(part.pivot[0] - 4, h.neck - 8, -4, 8, 2, 8, "#ff3b2f");
    // the big red stamp
    holdInRight(h, (g, x, y) => g.box(x - 1, y - 4, -1, 2, 5, 2, "#6a3e1e").box(x - 4, y - 8, -4, 8, 4, 8, "#ff3b2f", 1));
    const head = humanHead("#e7c09a", "#5a4030");
    // green eyeshade visor
    head.box(-9, 12, -2, 18, 2, 12, "#2fb36b").box(-8, 12, 9, 16, 1, 3, "#2fb36b");
    eyes(head, 6, 6, 1, { size: 3, brow: "#3a2820", angry: true });
    head.box(-2, 2, 7, 4, 1, 1, "#7a3a2a");
    return suited(h, head, { rest: { armR: [-0.4, 0, 0.2] } });
  },

  liquidation_bot: () => {
    const shell = "#ff3b2f";
    const body = new Grid();
    body.box(-10, 8, -7, 20, 15, 14, shell, 2);
    body.paint(-10, 12, -7, 20, 2, 14, "#ffcf3a");
    body.box(-7, 14, 7, 14, 6, 1, "#2a0e0b").paint(-6, 16, 7, 12, 2, 1, "#ffb35a");
    // tank treads
    for (const x of [-10, 4]) body.box(x, 0, -8, 6, 8, 16, (_x, y, z) => ((y + z) % 3 === 0 ? "#2a2622" : "#4a4540"), 1);
    const claw = (x0: number): PartSrc => {
      const g = new Grid();
      g.box(x0, 9, -2, 4, 12, 4, "#8a8580").box(x0 - 2, 4, -3, 8, 5, 6, "#3a3f48", 1).carve(x0, 4, -3, 4, 3, 6);
      return { grid: g, pivot: [x0 + 2, 20, 0] };
    };
    const head = botHead("#c9c3bb", "#2a0e0b", "#ff3b2f", { w: 14, h: 10 });
    // siren light
    head.cylinder(0, 10, 0, 3, 4, 3, "#ff3b2f").box(-1, 14, -1, 2, 1, 2, "#ffb35a");
    return { parts: { body: { grid: body, pivot: [0, 8, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, 23, 0] }, armL: claw(-14), armR: claw(10) }, top: 42 };
  },

  risk_officer: () => {
    const h = humanoid({ suit: "#ffb35a", suitColor: "#ffb35a", pants: "#3a3f48", shoes: "#2a2622", hands: "#b07a52", W: 20, H: 19, D: 12 });
    // hi-vis stripes
    h.body.paint(-10, 20, -6, 20, 2, 12, "#f3f6fa").paint(-10, 26, -6, 20, 2, 12, "#f3f6fa");
    // clipboard
    holdInRight(h, (g, x, y) => g.box(x - 4, y - 2, 3, 8, 10, 1, "#8a5a34").box(x - 3, y - 1, 4, 6, 8, 1, "#ffffff").box(x - 1, y + 7, 4, 2, 2, 1, "#c9c3bb"));
    const head = humanHead("#b07a52", "#2a2018");
    head.ellipsoid(0, 14, 0, 9.5, 5, 9, "#ffcf3a").box(-9, 13, 6, 18, 1, 4, "#ffcf3a"); // hard hat
    eyes(head, 6, 6, 1, { size: 3, brow: "#2a2018", angry: true });
    head.box(-3, 2, 7, 6, 1, 1, "#5a2a20");
    return suited(h, head, { rest: { armR: [-0.8, 0, 0.1] } });
  },

  hft_bot: () => {
    const body = new Grid();
    // a server blade on spider legs
    body.box(-9, 10, -6, 18, 10, 12, "#3a3f48", 1);
    for (let y = 11; y < 19; y += 2) body.paint(-8, y, 6, 16, 1, 1, (x) => (x % 3 === 0 ? "#3dff8f" : "#1b1d22"));
    const leg = (x: number, dir: number): PartSrc => {
      const g = new Grid();
      g.box(x, 6, -1, 2, 6, 2, "#8a8580").box(x + dir * 2, 0, -1, 2, 7, 2, "#8a8580");
      return { grid: g, pivot: [x + 1, 11, 0] };
    };
    const head = botHead("#c9c3bb", "#1b1d22", "#3dff8f", { w: 12, h: 9, antenna: "#3dff8f" });
    return {
      parts: { body: { grid: body, pivot: [0, 10, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, 20, 0] }, armL: leg(-8, -1), armR: leg(6, 1), legL: leg(-5, -1), legR: leg(3, 1) },
      top: 38,
      gait: "hop",
    };
  },

  margin_engine: () => {
    // a furnace-like machine of gears and pistons
    const body = new Grid();
    body.box(-14, 6, -10, 28, 24, 20, "#5a5550", 2);
    body.paint(-14, 6, -10, 28, 3, 20, "#ff3b2f");
    body.box(-8, 12, 10, 16, 10, 1, "#2a0e0b").paint(-7, 13, 10, 14, 8, 1, (x, y) => ((x + y) % 2 ? "#ff8c2a" : "#ffcf3a"));
    for (const x of [-12, 9]) body.cylinder(x + 1.5, 30, 0, 2.5, 6, 2.5, "#3a3f48");
    body.box(-12, 36, -1, 5, 3, 3, "#c9c3bb").box(8, 37, -1, 5, 3, 3, "#c9c3bb"); // steam
    const piston = (x0: number): PartSrc => {
      const g = new Grid();
      g.box(x0, 10, -3, 6, 16, 6, "#8a8580", 1).box(x0 - 1, 6, -4, 8, 5, 8, "#ffcf3a", 1);
      return { grid: g, pivot: [x0 + 3, 26, 0] };
    };
    const tread = (x: number): PartSrc => {
      const g = new Grid();
      g.box(x - 4, 0, -10, 8, 7, 20, (_x, y, z) => ((y + z) % 3 === 0 ? "#2a2622" : "#4a4540"), 1);
      return { grid: g, pivot: [x, 7, 0] };
    };
    const head = new Grid();
    head.box(-8, 0, -7, 16, 10, 14, "#3a3f48", 2);
    head.box(-6, 3, 7, 12, 4, 1, "#ff3b2f").box(-4, 4, 8, 2, 2, 1, "#ffffff").box(2, 4, 8, 2, 2, 1, "#ffffff");
    head.box(-2, 10, -2, 4, 3, 4, "#ffcf3a");
    return { parts: { body: { grid: body, pivot: [0, 7, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, 30, 0] }, armL: piston(-20), armR: piston(14), legL: tread(-9), legR: tread(9) }, top: 46 };
  },

  bear_raider: () => {
    const h = humanoid({ suit: "#3a3f48", suitColor: "#3a3f48", pants: "#2a2622", shoes: "#141018", hands: "#5a3a2a", W: 24, H: 21, D: 14, legH: 14, legW: 8, armW: 8, armLen: 17 });
    // tactical vest with red bear pin
    h.body.paint(-12, 18, -7, 24, 14, 14, (x, y) => ((x + y) % 5 === 0 ? "#2a2e36" : "#4a505c"));
    h.body.box(-6, 26, h.zf + 1, 4, 4, 1, "#ff3b2f");
    const head = bearHead("#5a3a2a", "#b08a6a", { eyeWhite: "#ffe0d0", pupil: "#ff3b2f", brow: "#1b120c" });
    // beret
    head.box(-9, 15, -8, 18, 3, 16, "#ff3b2f", 1).box(-6, 18, -6, 10, 2, 10, "#ff3b2f", 1);
    head.box(-7, 7, 8, 6, 3, 1, "#141018"); // eyepatch
    return suited(h, head, { top: h.neck + 24 });
  },

  hedge_fund: () => {
    const suit = "#2a2430";
    const h = humanoid({ suit: pinstripe(suit, "#3a3440"), suitColor: suit, pants: "#1b161e", shoes: "#0d0a0e", hands: "#e7c09a", shirt: "#ffffff", tie: "#2fb36b", W: 22, H: 21, D: 13 });
    // briefcase full of fees
    holdInRight(h, (g, x, y) => g.box(x - 6, y - 9, -3, 12, 9, 4, "#6a3e1e", 1).box(x - 2, y, -1, 4, 2, 1, "#ffcf3a"));
    // the head is a perfectly trimmed topiary hedge
    const head = new Grid();
    head.ellipsoid(0, 10, 0, 11, 11, 10, (x, y, z) => ((x * 7 + y * 3 + z * 5) % 4 === 0 ? "#2a8a4a" : "#36a85a"));
    eyes(head, 9, 9, 1, { size: 4, brow: "#1b5a30" });
    head.box(-2, 5, 10, 4, 1, 1, "#1b5a30");
    // monocle + top
    head.box(2, 8, 11, 6, 6, 1, "#ffcf3a").carve(3, 9, 11, 4, 4, 1);
    head.box(-1, 21, -1, 2, 2, 2, "#ff3b2f");
    return suited(h, head, { top: h.neck + 25, rest: { armR: [0.1, 0, 0.05] } });
  },

  liquidator: () => {
    const shell = "#4a4540";
    const h = humanoid({ suit: (x, y) => ((x + y) % 7 === 0 ? "#3a3530" : shell), suitColor: shell, pants: "#2a2622", shoes: "#141018", hands: "#8a8580", W: 30, H: 24, D: 18, legH: 16, legW: 10, armW: 10, armLen: 19 });
    // hazard stripes and a glowing liquidation core in the chest
    h.body.paint(-15, 16, -9, 30, 3, 18, (x) => ((x + 40) % 4 < 2 ? "#ffcf3a" : "#141018"));
    h.body.ellipsoid(0, 30, h.zf + 0.5, 5, 5, 1.5, "#ff3b2f");
    h.body.ellipsoid(0, 30, h.zf + 1.5, 3, 3, 1, "#ffb35a");
    // a gavel-hammer arm
    holdInRight(h, (g, x, y) => g.box(x - 1, y - 12, -1, 3, 14, 3, "#6a3e1e").box(x - 6, y - 18, -4, 13, 7, 8, "#3a3f48", 1));
    const head = new Grid();
    head.box(-10, 0, -9, 20, 16, 18, "#5a5550", 3);
    head.box(-8, 6, 9, 16, 4, 1, "#141018").box(-6, 7, 10, 4, 2, 1, "#ff3b2f").box(2, 7, 10, 4, 2, 1, "#ff3b2f");
    head.box(-6, 1, 9, 12, 3, 1, (x) => (x % 2 ? "#8a8580" : "#2a2622")); // grille
    // siren crown
    for (const x of [-7, 0, 6]) head.cylinder(x, 16, 0, 2.5, 4, 2.5, x === 0 ? "#ff3b2f" : "#ffb35a");
    return suited(h, head, { top: h.neck + 24 });
  },

  central_banker: () => {
    const suit = "#3a3f48";
    const h = humanoid({ suit: pinstripe(suit, "#4a505c", 4), suitColor: suit, pants: "#2a2e36", shoes: "#0d0a0e", hands: "#ffffff", shirt: "#ffffff", tie: "#2fb36b", W: 28, H: 24, D: 16, legH: 14, legW: 9, armW: 8, armLen: 18 });
    // a money printer under the arm, spitting bills
    h.armL.grid.box(h.armL.pivot[0] - 7, h.handY - 2, -6, 14, 8, 12, "#c9c3bb", 1);
    h.armL.grid.box(h.armL.pivot[0] - 5, h.handY + 2, 6, 10, 1, 4, "#2fb36b").box(h.armL.pivot[0] - 5, h.handY + 1, 9, 10, 1, 3, "#7fd38a");
    // gold watch chain
    for (let i = 0; i < 8; i++) h.body.box(-6 + i, 22 - Math.abs(i - 4), h.zf + 1, 1, 1, 1, "#ffcf3a");
    const head = humanHead("#f2d6b0", "#e8e8e8");
    // stovepipe hat with a $ band, monocle, mutton chops
    head.box(-10, 15, -9, 20, 2, 18, "#141018").box(-7, 17, -7, 14, 14, 14, "#141018", 1).paint(-7, 18, -7, 14, 2, 14, "#2fb36b");
    head.box(-8, 2, 5, 3, 7, 3, "#e8e8e8").box(5, 2, 5, 3, 7, 3, "#e8e8e8");
    eyes(head, 7, 6, 1, { size: 3, brow: "#e8e8e8", angry: true });
    head.box(1, 6, 8, 5, 5, 1, "#ffcf3a").carve(2, 7, 8, 3, 3, 1);
    head.box(-4, 2, 7, 8, 1, 1, "#e8e8e8"); // moustache
    return suited(h, head, { top: h.neck + 33, rest: { armL: [-0.6, 0, 0.1] } });
  },

  black_swan: () => {
    const black = "#1b1b22";
    const body = new Grid();
    // round feathered body with folded wings
    body.ellipsoid(0, 18, -2, 15, 11, 14, (x, y, z) => ((x * 3 + y + z * 2) % 5 === 0 ? "#2a2a36" : black));
    body.ellipsoid(0, 13, 4, 10, 6, 8, "#2a2a36");
    // the long S neck sits on the body
    for (let i = 0; i < 14; i++) body.box(-2 + Math.round(Math.sin(i / 3) * 2), 26 + i, 7 - Math.floor(i / 3), 5, 1, 5, black);
    const wing = (side: number): PartSrc => {
      const g = new Grid();
      for (let i = 0; i < 6; i++) g.box(side < 0 ? -30 + i * 2 : 16, 14 + i * 2, -8 + i, 14 - i, 2, 14 - i * 2, i % 2 ? "#2a2a36" : black);
      g.box(side < 0 ? -32 : 26, 12, -6, 6, 2, 10, "#ff3b2f"); // red-tipped primaries
      return { grid: g, pivot: [side * 14, 22, 0] };
    };
    const leg = (x: number): PartSrc => {
      const g = new Grid();
      g.box(x - 1, 2, -1, 2, 6, 2, "#ff3b2f").box(x - 3, 0, -2, 6, 2, 6, "#ff3b2f");
      return { grid: g, pivot: [x, 8, 0] };
    };
    const head = new Grid();
    head.ellipsoid(0, 4, 0, 5.5, 5, 6, black);
    head.box(-2, 1, 5, 4, 3, 6, "#ff3b2f", 1).box(-1, 1, 10, 2, 2, 2, "#141018"); // red beak
    head.box(-5, 5, 2, 2, 2, 2, "#ffffff").box(4, 5, 2, 2, 2, 2, "#ffffff");
    head.box(-5, 5, 3, 1, 1, 1, "#ff3b2f").box(5, 5, 3, 1, 1, 1, "#ff3b2f");
    // a crown of falling candles
    for (const [x, hgt, c] of [[-4, 4, "#ff3b2f"], [-1, 6, "#ff3b2f"], [2, 3, "#3dff8f"]] as const) head.box(x, 9, -1, 2, hgt, 2, c);
    return { parts: { body: { grid: body, pivot: [0, 8, 0] }, head: { grid: head, pivot: [0, 0, 0], at: [0, 40, 4] }, armL: wing(-1), armR: wing(1), legL: leg(-5), legR: leg(5) }, top: 52 };
  },
};

// ---------------------------------------------------------------------------------------------

const cache = new Map<string, Character>();

/** Build (once) and return a character's meshed rig. Unknown ids fall back to the Bear Cub. */
const ALL_CAST: Record<string, () => CharSrc> = { ...CAST, ...PHASE3_CAST };

export function character(defId: string): Character {
  const id = ALL_CAST[defId] ? defId : "bear_cub";
  const hit = cache.get(id);
  if (hit) return hit;
  const src = ALL_CAST[id]!();
  const parts: Character["parts"] = {};
  const debris: string[] = [];
  for (const name of PART_NAMES) {
    const p = src.parts[name];
    if (!p || p.grid.size === 0) continue;
    const at = p.at ?? p.pivot;
    const r = src.rest?.[name] ?? [0, 0, 0];
    parts[name] = {
      geometry: meshGrid(p.grid, UNIT, p.pivot),
      at: new THREE.Vector3(at[0] * UNIT, at[1] * UNIT, at[2] * UNIT),
      rest: new THREE.Euler(r[0], r[1], r[2]),
    };
    if (name === "body" || name === "head") debris.push(...sampleColors(p.grid, 24));
  }
  const c: Character = { parts, top: src.top * UNIT, gait: src.gait ?? "walk", debris };
  cache.set(id, c);
  return c;
}

export const CAST_IDS = Object.keys(ALL_CAST);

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
