"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { botAction, ENEMIES, findCard, isSealed, seedRng, summarize, TRADER_IDS, type Action, type RunConfig, type TraderId } from "@degen/engine";
import { useGame, type Sealer } from "@/game/useGame";
import { cardView } from "@/game/describe";
import { Arena } from "@/scene/Arena";
import { themeFor } from "@/scene/themes";
import { CombatHud } from "@/ui/CombatHud";
import { PhaseScreen } from "@/ui/Screens";
import { TopBar } from "@/ui/TopBar";
import { Lobby } from "@/ui/Lobby";
import { Coach, markTutorialDone } from "@/ui/Coach";
import { ScreenFx } from "@/ui/ScreenFx";
import { audio, type Track } from "@/game/audio";
import { device } from "@/game/device";
import { item, loadProfile, recordRun, saveProfile, type Profile } from "@/game/locker";
import { ApiError, apiEnabled, commitServerActions, startServerRun, submitServerRun, updateInterrupted, type ServerRun } from "@/game/api";
import { fetchMe, loadAuth, saveAuth, signIn, type Auth, type Me } from "@/game/wallet";

export type Submission =
  | { state: "none" }
  | { state: "submitting" }
  | { state: "verified"; score: number; vibe: number; sp: number; items: string[] }
  | { state: "rejected" | "error"; message: string };

interface Pending {
  /** -1 while aiming Lucky Dice at an enemy. */
  uid: number;
  reroll?: boolean;
  needEnemy: boolean;
  needPosition: boolean;
  positionId?: number;
}

function readActOverride(): number | null {
  const v = Number(new URLSearchParams(window.location.search).get("act"));
  return v === 1 || v === 2 || v === 3 ? v : null;
}

/** `?fight=rug_lord,liquidity_pool[&trader=degen&asc=5]`: jump straight into one practice fight. */
function readPractice(): { fight: string[]; config: Partial<RunConfig> } | null {
  const q = new URLSearchParams(window.location.search);
  const ids = (q.get("fight") ?? "").split(",").filter((id) => id in ENEMIES);
  if (ids.length === 0) return null;
  const trader = (TRADER_IDS as string[]).includes(q.get("trader") ?? "") ? (q.get("trader") as TraderId) : "bull";
  const ascension = Math.min(15, Math.max(0, Number(q.get("asc") ?? 0) || 0));
  return { fight: ids, config: { trader, ascension } };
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
  // ?seed=… skips the lobby and drops you straight into a run; ?fight=… into one fight.
  const [screen, setScreen] = useState<"lobby" | "run">(() => {
    const q = new URLSearchParams(window.location.search);
    return q.has("seed") || q.has("fight") ? "run" : "lobby";
  });
  const recorded = useRef<string | null>(null);
  /** A `?fight=` practice fight: a stacked deck dropped into one encounter, so it never counts for the profile. */
  const practiceFight = useRef(false);
  // Practice fights start a beat after mount, once the 3D scene is up (labels mount inside it).
  useEffect(() => {
    const practice = readPractice();
    if (!practice) return;
    const t = setTimeout(() => {
      practiceFight.current = true;
      game.newRun({ ...game.state.run.config, ...practice.config }, { fight: practice.fight });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Wallet sign-in and server-verified runs ---------------------------------
  const [auth, setAuth] = useState<Auth | null>(() => (apiEnabled ? loadAuth() : null));
  const [me, setMe] = useState<Me | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The server-side run this local run is tied to, if it is ranked. */
  const serverRun = useRef<{ id: string; token: string } | null>(null);
  const [submission, setSubmission] = useState<Submission>({ state: "none" });
  /** A game update ended the current run and it couldn't carry on: offer a fresh one. */
  const [interrupted, setInterrupted] = useState(false);
  const lastCfg = useRef<RunConfig | null>(null);
  /** Ranked runs commit each turn. If an update lands mid-run, pick up from the server's copy. */
  const sealerFor = useCallback(
    (sr: ServerRun, token: string): Sealer => ({
      commit: (from: number, acts: Action[]) =>
        commitServerActions(token, sr.id, from, acts).catch((e: unknown) => {
          const up = updateInterrupted(e);
          if (up?.resumable) game.newRun(sr.config, { sealer: sealerFor(sr, token), log: up.actions });
          else if (up) {
            serverRun.current = null;
            setInterrupted(true);
          }
          throw e;
        }),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const refreshMe = useCallback(async (a: Auth | null) => {
    if (!a) return setMe(null);
    try {
      const m = await fetchMe(a);
      if (!m) setAuth(null);
      setMe(m);
    } catch {
      /* server unreachable: keep the session, try again later */
    }
  }, []);
  useEffect(() => {
    void refreshMe(auth);
  }, [auth, refreshMe]);

  const connect = useCallback(async () => {
    setLobbyError(null);
    setBusy(true);
    try {
      setAuth(await signIn());
    } catch (e) {
      setLobbyError(e instanceof Error ? e.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }, []);
  const signOut = useCallback(() => {
    saveAuth(null);
    setAuth(null);
    setMe(null);
  }, []);
  const [actOverride] = useState(readActOverride);
  const [castView] = useState(() => new URLSearchParams(window.location.search).has("cast"));
  const theme = themeFor(run.act, actOverride);
  const combat = run.combat ?? state.lingerCombat;

  // ?debug=1 exposes an autoplay hook for automated play-tests (uses the engine's own bot).
  useEffect(() => {
    // Never on sealed (ranked) runs: those must be played by hand.
    if (!new URLSearchParams(window.location.search).has("debug") || isSealed(run.config)) return;
    const rng = seedRng(run.config.seed, "ui-bot");
    (window as unknown as { __degen: unknown }).__degen = {
      phase: run.phase,
      syncing: state.syncing,
      actions: state.log.length,
      botStep: () => act(botAction(run, rng)),
    };
  }, [run, act, state.syncing, state.log.length]);

  useEffect(() => localStorage.setItem("dd:pixelated", pixelated ? "1" : "0"), [pixelated]);

  // Fold each finished run into the local profile exactly once.
  useEffect(() => {
    if (run.phase !== "gameover" && run.phase !== "victory") return;
    if (practiceFight.current) return;
    const key = `${run.config.seed}:${run.actionCount}:${state.log.length}`;
    if (recorded.current === key) return;
    recorded.current = key;
    setProfileState((p) => {
      const next = recordRun(p, run);
      saveProfile(next);
      return next;
    });
  }, [run, state.log.length]);

  // Submit a ranked run once it ends; the server replays the action log to verify it.
  useEffect(() => {
    if (run.phase !== "gameover" && run.phase !== "victory") return;
    const sr = serverRun.current;
    if (!sr) return;
    serverRun.current = null;
    setSubmission({ state: "submitting" });
    submitServerRun(sr.token, sr.id, state.log, summarize(run).checksum)
      .then((r) => {
        setSubmission({ state: "verified", score: r.summary.score, vibe: r.vibeAwarded, sp: r.season?.points ?? 0, items: r.season?.items ?? [] });
        void refreshMe(auth);
      })
      .catch((e: unknown) => {
        const up = updateInterrupted(e);
        if (up) {
          setSubmission({ state: "none" });
          if (up.resumable) {
            serverRun.current = sr;
            game.newRun(run.config, { sealer: sealerFor({ id: sr.id, config: run.config, ranked: true } as ServerRun, sr.token), log: up.actions });
          } else setInterrupted(true);
          return;
        }
        const msg = e instanceof Error ? e.message : "Submit failed";
        setSubmission({ state: e instanceof ApiError && e.code === "replay_rejected" ? "rejected" : "error", message: msg });
      });
  }, [run, state.log, auth, refreshMe]);

  /** The guided first fight. Local and unranked; the run after it is practice. */
  const [tutorial, setTutorial] = useState(false);
  const startTutorial = useCallback(() => {
    setLobbyError(null);
    setInterrupted(false);
    practiceFight.current = true;
    serverRun.current = null;
    setSubmission({ state: "none" });
    game.newRun(undefined, { tutorial: true });
    setTutorial(true);
    setScreen("run");
  }, [game]);
  useEffect(() => {
    if (tutorial && run.phase === "reward") markTutorialDone();
  }, [tutorial, run.phase]);

  /** Start a run. Signed in, it is registered with the server (which picks the seed) so it can be ranked. */
  const startRun = useCallback(
    async (cfg: RunConfig) => {
      setLobbyError(null);
      setInterrupted(false);
      lastCfg.current = cfg;
      practiceFight.current = false;
      serverRun.current = null;
      setSubmission({ state: "none" });
      if (auth && apiEnabled) {
        setBusy(true);
        try {
          const input = cfg.mode === "daily" ? ({ mode: "daily" } as const) : ({ mode: "free", ascension: cfg.ascension, trader: cfg.trader } as const);
          const { run: sr, actions } = await startServerRun(auth.token, input);
          serverRun.current = { id: sr.id, token: auth.token };
          const token = auth.token;
          // Ranked runs commit each turn; a resumed run continues from the server's copy.
          const sealer = sr.ranked ? sealerFor(sr, token) : undefined;
          game.newRun(sr.config, { sealer, log: actions });
          setScreen("run");
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) signOut();
          setLobbyError(e instanceof Error ? e.message : "Couldn't start the run");
        } finally {
          setBusy(false);
        }
        return;
      }
      game.newRun(cfg);
      setScreen("run");
    },
    [game, auth, signOut, sealerFor],
  );

  // Drop a half-finished card selection whenever the board changes under it.
  useEffect(() => setPending(null), [run.actionCount, run.phase]);

  // Music follows the screen: lobby loop, then each act's loop, with drums during fights.
  useEffect(() => {
    if (castView) return;
    const track: Track = screen === "lobby" ? "lobby" : (`act${theme.id}` as Track);
    audio.music(track, screen === "run" && run.phase === "combat");
  }, [screen, theme.id, run.phase, castView]);

  useEffect(() => {
    if (!state.error) return;
    audio.play("error");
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
      if (pending.reroll) {
        act({ type: "reroll_intent", target: uid });
        setPending(null);
        audio.play("deal");
        return;
      }
      play(pending.uid, uid, pending.positionId);
    },
    [pending, play, act],
  );

  /** Lucky Dice: with one enemy it rolls at once; otherwise aim it like a card. */
  const startReroll = useCallback(() => {
    const alive = run.combat?.enemies.filter((e) => e.alive) ?? [];
    if (alive.length === 1) act({ type: "reroll_intent", target: alive[0]!.uid });
    else setPending({ uid: -1, reroll: true, needEnemy: true, needPosition: false });
  }, [run.combat, act]);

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
    if (pending.reroll) return "Pick an enemy to re-roll its intent";
    if (pending.needPosition) return "Pick a position on the projector to close";
    if (pending.needEnemy) return "Pick a target across the desk";
    return null;
  }, [pending]);

  return (
    <main className={`game ${device().touch ? "touch" : ""} ${device().quality === "low" ? "lowfx" : ""}`} style={cardStyle} onClickCapture={(e) => {
        if ((e.target as HTMLElement).closest("button:not(.card)")) audio.play("click");
      }} onContextMenu={(e) => (pending ? (e.preventDefault(), setPending(null)) : undefined)}>
      <Arena
        theme={theme}
        combat={combat}
        relics={run.relics}
        trader={screen === "lobby" ? profile.trader : run.config.trader}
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
      {screen === "lobby" && castView ? null : screen === "lobby" ? (
        <Lobby
          profile={profile}
          onProfile={setProfile}
          onPlay={(cfg) => {
            setTutorial(false);
            void startRun(cfg);
          }}
          onTutorial={startTutorial}
          pixelated={pixelated}
          onTogglePixel={() => setPixelated((p) => !p)}
          wallet={{ enabled: apiEnabled, auth, me, busy, error: lobbyError, onConnect: () => void connect(), onSignOut: signOut }}
        />
      ) : (
        <>
          <TopBar
            run={run}
            theme={theme}
            pixelated={pixelated}
            onTogglePixel={() => setPixelated((p) => !p)}
            onLobby={() => setScreen("lobby")}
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
              onLeverage={shiftLeverage}
              onReroll={startReroll}
            />
          )}
          {run.phase !== "combat" && <PhaseScreen game={game} submission={submission} onRetry={() => {
                if (isSealed(run.config)) return setScreen("lobby"); // ranked runs are started by the server
                serverRun.current = null;
                practiceFight.current = false;
                setSubmission({ state: "none" });
                game.newRun(run.config);
              }} onLobby={() => setScreen("lobby")} />}
        </>
      )}
      {screen === "run" && <ScreenFx fx={state.fx} />}
      {screen === "run" && tutorial && (
        <Coach
          run={run}
          onClose={() => {
            markTutorialDone();
            setTutorial(false);
          }}
        />
      )}
      {state.error && !interrupted && <div className="toast">{state.error}</div>}
      {interrupted && screen === "run" && (
        <div className="screen">
          <div className="panel">
            <div className="panel-title">The game was updated</div>
            <div className="panel-sub">
              This run started on the old rules and can&apos;t carry on under the new ones. It won&apos;t count against your
              Degen Points runs for today.
            </div>
            <div className="btn-row">
              <button type="button" className="btn" disabled={busy} onClick={() => lastCfg.current && void startRun(lastCfg.current)}>
                Start a new run
              </button>
              <button type="button" className="btn" onClick={() => { setInterrupted(false); setScreen("lobby"); }}>
                Lobby
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
