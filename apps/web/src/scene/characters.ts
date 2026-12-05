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

const cache = new Map<string, Character>();

/** Build (once) and return a character's meshed rig. Unknown ids fall back to the Bear Cub. */
export function character(defId: string): Character {
  const id = CAST[defId] ? defId : "bear_cub";
  const hit = cache.get(id);
  if (hit) return hit;
  const src = CAST[id]!();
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

export const CAST_IDS = Object.keys(CAST);

/** Bosses and elites are bigger. */
export const CHAR_SCALE: Record<string, number> = { great_bear: 1.22, bull_trap: 1.08, leverage_shark: 1.08 };
