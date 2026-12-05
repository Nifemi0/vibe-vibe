/**
 * One look per act, in the bright chunky voxel style. Only Act 1 has content in the engine
 * today; 2 and 3 can be previewed with ?act=2 / ?act=3.
 */
export interface ActTheme {
  id: 1 | 2 | 3;
  name: string;
  sky: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sun: string;
  sunIntensity: number;
  lamp: string;
  lampIntensity: number;
  floorA: string;
  floorB: string;
  wall: string;
  wallTrim: string;
  desk: string;
  deskTrim: string;
  blotter: string;
  boardUp: string;
  boardDown: string;
  boardBg: string;
  boardFrame: string;
  extras: { clouds?: boolean; crowd?: boolean; rain?: boolean; racks?: boolean; sirens?: boolean; plants?: boolean };
}

export const THEMES: Record<1 | 2 | 3, ActTheme> = {
  1: {
    id: 1,
    name: "The Trading Floor",
    sky: "#8fd8ff",
    fog: "#bfe9ff",
    fogNear: 9,
    fogFar: 26,
    hemiSky: "#dff4ff",
    hemiGround: "#7a5a3a",
    hemiIntensity: 1.4,
    sun: "#fff1d6",
    sunIntensity: 2.6,
    lamp: "#ffe2a8",
    lampIntensity: 6,
    floorA: "#e9d6b0",
    floorB: "#d4b98c",
    wall: "#f6efe0",
    wallTrim: "#2fb36b",
    desk: "#b9773f",
    deskTrim: "#ffcf3a",
    blotter: "#2fb36b",
    boardUp: "#3dff8f",
    boardDown: "#ff5a4a",
    boardBg: "#10261a",
    boardFrame: "#3a2a1a",
    extras: { clouds: true, crowd: true, plants: true },
  },
  2: {
    id: 2,
    name: "The Dark Pool",
    sky: "#1b1f4a",
    fog: "#262a66",
    fogNear: 7,
    fogFar: 22,
    hemiSky: "#7f8cff",
    hemiGround: "#12143a",
    hemiIntensity: 1.1,
    sun: "#9fd8ff",
    sunIntensity: 1.2,
    lamp: "#7fe8ff",
    lampIntensity: 8,
    floorA: "#2b3170",
    floorB: "#232860",
    wall: "#30367a",
    wallTrim: "#2de2ff",
    desk: "#3a3f86",
    deskTrim: "#2de2ff",
    blotter: "#ff2bd6",
    boardUp: "#2de2ff",
    boardDown: "#ff4fe0",
    boardBg: "#0b0d2a",
    boardFrame: "#151840",
    extras: { rain: true, racks: true },
  },
  3: {
    id: 3,
    name: "The Liquidation Core",
    sky: "#ffd9c7",
    fog: "#ffd2bf",
    fogNear: 8,
    fogFar: 24,
    hemiSky: "#fff1ea",
    hemiGround: "#6a5a55",
    hemiIntensity: 1.3,
    sun: "#ffffff",
    sunIntensity: 2.2,
    lamp: "#ffffff",
    lampIntensity: 5,
    floorA: "#c9c3bb",
    floorB: "#b5aea5",
    wall: "#a9a29a",
    wallTrim: "#ff3b2f",
    desk: "#8a8580",
    deskTrim: "#ff3b2f",
    blotter: "#3a3f48",
    boardUp: "#ffb35a",
    boardDown: "#ff3b2f",
    boardBg: "#2a0e0b",
    boardFrame: "#4a4540",
    extras: { sirens: true },
  },
};

export function themeFor(act: number, override: number | null): ActTheme {
  const n = (override ?? act) as 1 | 2 | 3;
  return THEMES[n] ?? THEMES[1];
}
