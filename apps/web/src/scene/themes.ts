/** One look per act. Only Act 1 has content in the engine today; 2 and 3 can be previewed with ?act=2 / ?act=3. */
export interface ActTheme {
  id: 1 | 2 | 3;
  name: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  ambient: string;
  ambientIntensity: number;
  lamp: string;
  lampIntensity: number;
  desk: string;
  deskTrim: string;
  floor: string;
  wall: string;
  boardUp: string;
  boardDown: string;
  boardBg: string;
  extras: { rain?: boolean; sirens?: boolean; crowd?: boolean; racks?: boolean };
}

export const THEMES: Record<1 | 2 | 3, ActTheme> = {
  1: {
    id: 1,
    name: "The Trading Floor",
    fog: "#0b0805",
    fogNear: 3,
    fogFar: 13,
    ambient: "#3a2a1a",
    ambientIntensity: 0.35,
    lamp: "#ffcf8a",
    lampIntensity: 60,
    desk: "#5b3a22",
    deskTrim: "#b08d3c",
    floor: "#1a120c",
    wall: "#140e09",
    boardUp: "#39ff88",
    boardDown: "#ff3b3b",
    boardBg: "#020a04",
    extras: { crowd: true },
  },
  2: {
    id: 2,
    name: "The Dark Pool",
    fog: "#02040a",
    fogNear: 2.5,
    fogFar: 11,
    ambient: "#0a1a33",
    ambientIntensity: 0.4,
    lamp: "#7fe8ff",
    lampIntensity: 40,
    desk: "#1d2430",
    deskTrim: "#2de2ff",
    floor: "#05070c",
    wall: "#070a12",
    boardUp: "#2de2ff",
    boardDown: "#ff2bd6",
    boardBg: "#02030a",
    extras: { rain: true, racks: true },
  },
  3: {
    id: 3,
    name: "The Liquidation Core",
    fog: "#0a0909",
    fogNear: 3,
    fogFar: 14,
    ambient: "#2a2424",
    ambientIntensity: 0.3,
    lamp: "#f2f0ea",
    lampIntensity: 45,
    desk: "#5d5a55",
    deskTrim: "#8a8780",
    floor: "#2b2926",
    wall: "#3a3733",
    boardUp: "#ff9a3b",
    boardDown: "#ff1e1e",
    boardBg: "#0a0303",
    extras: { sirens: true },
  },
};

export function themeFor(act: number, override: number | null): ActTheme {
  const n = (override ?? act) as 1 | 2 | 3;
  return THEMES[n] ?? THEMES[1];
}
