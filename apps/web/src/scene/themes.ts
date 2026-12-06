/**
 * One look per act, in the hand-cut low-poly style: a sunset trading floor, a midnight dark pool
 * and a furnace-red liquidation core. The arena follows the run's act; ?act=2 / ?act=3 forces a
 * look for previews.
 */
export interface ActTheme {
  id: 1 | 2 | 3;
  name: string;
  sky: string;
  /** Sky gradient seen through the back windows, top to horizon. */
  skyTop: string;
  skyBottom: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sun: string;
  sunIntensity: number;
  /** Back light that rims the characters against the window. */
  rim: string;
  rimIntensity: number;
  lamp: string;
  lampIntensity: number;
  floorA: string;
  floorB: string;
  floor: "planks" | "tiles" | "plates";
  wall: string;
  wallTrim: string;
  desk: string;
  deskTrim: string;
  blotter: string;
  boardUp: string;
  boardDown: string;
  boardBg: string;
  boardFrame: string;
  /** City skyline outside, and the colour of its lit windows. */
  skyline: string[];
  skylineLit: string;
  /** A low sun or moon disc on the horizon, if any. */
  disc?: string;
  extras: { clouds?: boolean; crowd?: boolean; rain?: boolean; racks?: boolean; sirens?: boolean; plants?: boolean };
}

export const THEMES: Record<1 | 2 | 3, ActTheme> = {
  1: {
    id: 1,
    name: "The Trading Floor",
    sky: "#e98a76",
    skyTop: "#6f5aa8",
    skyBottom: "#ffb45c",
    fog: "#e99a82",
    fogNear: 11,
    fogFar: 34,
    hemiSky: "#ffe0c8",
    hemiGround: "#6b3b26",
    hemiIntensity: 1.25,
    sun: "#ffd2a0",
    sunIntensity: 2.4,
    rim: "#9fb4ff",
    rimIntensity: 1.6,
    lamp: "#ffd08a",
    lampIntensity: 6,
    floorA: "#7a4630",
    floorB: "#6b3b26",
    floor: "planks",
    wall: "#c47a55",
    wallTrim: "#3a2433",
    desk: "#b9773f",
    deskTrim: "#ffcf3a",
    blotter: "#2a4aa8",
    boardUp: "#5af0a0",
    boardDown: "#ff6a55",
    boardBg: "#160f1c",
    boardFrame: "#21161f",
    skyline: ["#5c3a6e", "#6e4579", "#4e3262", "#7a4a76"],
    skylineLit: "#ffd98a",
    disc: "#ffe0a0",
    extras: { clouds: true, crowd: true, plants: true },
  },
  2: {
    id: 2,
    name: "The Dark Pool",
    sky: "#141634",
    skyTop: "#090b24",
    skyBottom: "#3a2a6a",
    fog: "#1a1c46",
    fogNear: 8,
    fogFar: 26,
    hemiSky: "#8f9cff",
    hemiGround: "#12143a",
    hemiIntensity: 1.0,
    sun: "#a8dcff",
    sunIntensity: 1.3,
    rim: "#ff4fe0",
    rimIntensity: 2.2,
    lamp: "#7fe8ff",
    lampIntensity: 8,
    floorA: "#262b66",
    floorB: "#1d2152",
    floor: "tiles",
    wall: "#2a2f6a",
    wallTrim: "#2de2ff",
    desk: "#3a3f86",
    deskTrim: "#2de2ff",
    blotter: "#ff2bd6",
    boardUp: "#2de2ff",
    boardDown: "#ff4fe0",
    boardBg: "#0b0d2a",
    boardFrame: "#151840",
    skyline: ["#1b1f4a", "#222660", "#161a40", "#2a2a5e"],
    skylineLit: "#2de2ff",
    disc: "#dfe8ff",
    extras: { rain: true, racks: true },
  },
  3: {
    id: 3,
    name: "The Liquidation Core",
    sky: "#6a2216",
    skyTop: "#2a0e0b",
    skyBottom: "#ff6a3a",
    fog: "#5a2418",
    fogNear: 8,
    fogFar: 26,
    hemiSky: "#ffd2bf",
    hemiGround: "#3a2420",
    hemiIntensity: 1.1,
    sun: "#ffb07a",
    sunIntensity: 2.1,
    rim: "#ff3b2f",
    rimIntensity: 2.4,
    lamp: "#ffe2c0",
    lampIntensity: 5,
    floorA: "#4a4540",
    floorB: "#3a3530",
    floor: "plates",
    wall: "#5a4a45",
    wallTrim: "#ff3b2f",
    desk: "#8a8580",
    deskTrim: "#ff3b2f",
    blotter: "#3a3f48",
    boardUp: "#ffb35a",
    boardDown: "#ff3b2f",
    boardBg: "#2a0e0b",
    boardFrame: "#2a2622",
    skyline: ["#2a1a18", "#3a2220", "#231512", "#40261f"],
    skylineLit: "#ff8c2a",
    extras: { sirens: true },
  },
};

export function themeFor(act: number, override: number | null): ActTheme {
  const n = (override ?? act) as 1 | 2 | 3;
  return THEMES[n] ?? THEMES[1];
}
