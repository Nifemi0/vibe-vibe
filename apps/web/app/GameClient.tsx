"use client";

import dynamic from "next/dynamic";

// WebGL and the run state live only in the browser.
const Game = dynamic(() => import("@/Game").then((m) => m.Game), {
  ssr: false,
  loading: () => <div className="boot">Booting terminal…</div>,
});

export function GameClient() {
  return <Game />;
}
