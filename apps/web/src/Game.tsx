"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { botAction, findCard, seedRng, type RunConfig } from "@degen/engine";
import { useGame } from "@/game/useGame";
import { cardView } from "@/game/describe";
import { Arena } from "@/scene/Arena";
import { themeFor } from "@/scene/themes";
import { CombatHud } from "@/ui/CombatHud";
import { PhaseScreen } from "@/ui/Screens";
import { TopBar } from "@/ui/TopBar";
import { Lobby } from "@/ui/Lobby";
import { item, loadProfile, recordRun, saveProfile, type Profile } from "@/game/locker";

interface Pending {
  uid: number;
  needEnemy: boolean;
  needPosition: boolean;
  positionId?: number;
}

function readActOverride(): number | null {
  const v = Number(new URLSearchParams(window.location.search).get("act"));
  return v === 1 || v === 2 || v === 3 ? v : null;
}

export function Game() {
  const game = useGame(new URLSearchParams(window.location.search).get("seed") ?? undefined);
  const { state, act, clearError } = game;
  const { run } = state;
  const [pending, setPending] = useState<Pending | null>(null);
  const [pixelated, setPixelated] = useState(() => localStorage.getItem("dd:pixelated") === "1");
  const [profile, setProfileState] = useState<Profile>(loadProfile);
  const setProfile = useCallback((p: Profile) => {
    setProfileState(p);
    saveProfile(p);
  }, []);
  // ?seed=… or ?debug skips the lobby and drops you straight into a run.
  const [screen, setScreen] = useState<"lobby" | "run">(() => {
    const q = new URLSearchParams(window.location.search);
    return q.has("seed") || q.has("debug") ? "run" : "lobby";
  });
  const recorded = useRef<string | null>(null);
  const [actOverride] = useState(readActOverride);
  const theme = themeFor(run.act, actOverride);
  const combat = run.combat ?? state.lingerCombat;

  // ?debug=1 exposes an autoplay hook for automated play-tests (uses the engine's own bot).
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("debug")) return;
    const rng = seedRng(run.config.seed, "ui-bot");
    (window as unknown as { __degen: unknown }).__degen = {
      phase: run.phase,
      botStep: () => act(botAction(run, rng)),
    };
  }, [run, act]);

  useEffect(() => localStorage.setItem("dd:pixelated", pixelated ? "1" : "0"), [pixelated]);

  // Fold each finished run into the local profile exactly once.
  useEffect(() => {
    if (run.phase !== "gameover" && run.phase !== "victory") return;
    const key = `${run.config.seed}:${run.actionCount}:${state.log.length}`;
    if (recorded.current === key) return;
    recorded.current = key;
    setProfileState((p) => {
      const next = recordRun(p, run);
      saveProfile(next);
      return next;
    });
  }, [run, state.log.length]);

  const startRun = useCallback(
    (cfg: RunConfig) => {
      game.newRun(cfg);
      setScreen("run");
    },
    [game],
  );

  // Drop a half-finished card selection whenever the board changes under it.
  useEffect(() => setPending(null), [run.actionCount, run.phase]);

  useEffect(() => {
    if (!state.error) return;
    const t = setTimeout(clearError, 2200);
    return () => clearTimeout(t);
  }, [state.error, clearError]);

  const play = useCallback(
    (uid: number, target?: number, positionId?: number) => {
      act({ type: "play_card", uid, target, positionId });
      setPending(null);
    },
    [act],
  );

  const selectCard = useCallback(
    (uid: number) => {
      const c = run.combat;
      if (!c) return;
      if (pending?.uid === uid) {
        setPending(null);
        return;
      }
      const cv = cardView(findCard(run, uid));
      const alive = c.enemies.filter((e) => e.alive);
      const needEnemy = cv.needsEnemy && alive.length > 1;
      const needPosition = cv.closesPosition && c.positions.length > 1;
      if (!needEnemy && !needPosition) {
        // Let the engine produce the error message for unaffordable or unplayable cards.
        play(uid, cv.needsEnemy ? alive[0]?.uid : undefined);
        return;
      }
      if (cv.unplayable || cv.cost > c.hype) {
        play(uid);
        return;
      }
      setPending({ uid, needEnemy, needPosition });
    },
    [run, pending, play],
  );

  const pickPosition = useCallback(
    (id: number) => {
      if (!pending?.needPosition) return;
      if (pending.needEnemy) setPending({ ...pending, needPosition: false, positionId: id });
      else {
        const alive = run.combat?.enemies.filter((e) => e.alive) ?? [];
        play(pending.uid, alive.length === 1 ? alive[0]!.uid : undefined, id);
      }
    },
    [pending, play, run.combat],
  );

  const pickEnemy = useCallback(
    (uid: number) => {
      if (!pending?.needEnemy || pending.needPosition) return;
      play(pending.uid, uid, pending.positionId);
    },
    [pending, play],
  );

  const shiftLeverage = useCallback((dir: "up" | "down") => act({ type: "shift_leverage", dir }), [act]);
  const endTurn = useCallback(() => act({ type: "end_turn" }), [act]);

  // Keyboard: 1-9 pick cards, E ends turn, ↑/↓ crank leverage, Esc cancels.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen !== "run" || run.phase !== "combat" || !run.combat) return;
      if (e.key === "Escape") setPending(null);
      else if (e.key === "e" || e.key === "E") endTurn();
      else if (e.key === "ArrowUp") shiftLeverage("up");
      else if (e.key === "ArrowDown") shiftLeverage("down");
      else if (/^[1-9]$/.test(e.key)) {
        const uid = run.combat.hand[Number(e.key) - 1];
        if (uid !== undefined) selectCard(uid);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run, screen, endTurn, shiftLeverage, selectCard]);

  const cardStyle = useMemo(() => {
    const c = item(profile.loadout.cards);
    return { "--card-bg": c.color, "--card-ink": c.alt ?? "#1b1b1b" } as CSSProperties;
  }, [profile.loadout.cards]);

  const prompt = useMemo(() => {
    if (!pending) return null;
    if (pending.needPosition) return "Pick a position on the projector to close";
    if (pending.needEnemy) return "Pick a target across the desk";
    return null;
  }, [pending]);

  return (
    <main className="game" style={cardStyle} onContextMenu={(e) => (pending ? (e.preventDefault(), setPending(null)) : undefined)}>
      <Arena
        theme={theme}
        combat={combat}
        fx={state.fx}
        pixelated={pixelated}
        lobby={screen === "lobby"}
        loadout={profile.loadout}
        aimingEnemy={!!pending?.needEnemy && !pending.needPosition}
        aimingPosition={!!pending?.needPosition}
        onPickEnemy={pickEnemy}
        onPickPosition={pickPosition}
        onLeverage={shiftLeverage}
      />
      {screen === "lobby" ? (
        <Lobby profile={profile} onProfile={setProfile} onPlay={startRun} pixelated={pixelated} onTogglePixel={() => setPixelated((p) => !p)} />
      ) : (
        <>
          <TopBar
            run={run}
            theme={theme}
            pixelated={pixelated}
            onTogglePixel={() => setPixelated((p) => !p)}
            onLobby={() => setScreen("lobby")}
            actions={state.log.length}
          />
          {run.phase === "combat" && run.combat && (
            <CombatHud
              run={run}
              combat={run.combat}
              selected={pending?.uid ?? null}
              prompt={prompt}
              onSelect={selectCard}
              onEndTurn={endTurn}
              onCancel={() => setPending(null)}
            />
          )}
          {run.phase !== "combat" && <PhaseScreen game={game} onLobby={() => setScreen("lobby")} />}
        </>
      )}
      {state.error && <div className="toast">{state.error}</div>}
    </main>
  );
}
