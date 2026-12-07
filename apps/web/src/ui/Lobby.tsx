import { useEffect, useState } from "react";
import { ascensionRules, getRelic, MAX_ASCENSION, TRADER_IDS, TRADERS, type RunConfig, type TraderId } from "@degen/engine";
import { fetchDaily, fetchSeason, fetchSeasonStandings, fetchStandings, type Daily, type SeasonInfo, type SeasonRow, type StandingRow } from "@/game/api";
import { COSMETICS, isUnlocked, seasonCosmetics, tierFor, type Profile, type Slot } from "@/game/locker";
import { freeRunConfig, newSeed } from "@/game/useGame";
import { hasWallet, shortAddress, type Auth, type Me } from "@/game/wallet";
import { AudioToggles } from "./AudioToggles";
import { HowToPlay, tutorialDone } from "./Coach";
import { marketEffects } from "@/game/describe";

export interface WalletProps {
  enabled: boolean;
  auth: Auth | null;
  me: Me | null;
  busy: boolean;
  error: string | null;
  onConnect: () => void;
  onSignOut: () => void;
}

type Tab = "play" | "events" | "locker" | "standings";

const SLOT_NAMES: Record<Slot, string> = { desk: "Desk finish", knob: "Lever knob", chips: "Hedge chips", cards: "Card style" };

function daysUntil(date: string): number {
  return Math.max(0, Math.ceil((Date.parse(`${date}T23:59:59Z`) - Date.now()) / 86_400_000));
}

function TierBadge({ total }: { total: number }) {
  const { tier, next, progress } = tierFor(total);
  return (
    <div className="tier">
      <div className="tier-row">
        <span className="tier-name" style={{ background: tier.color }}>
          {tier.name}
        </span>
        <span className="tier-next">{next ? `${(next.at - total).toLocaleString()} SP to ${next.name}` : "Top tier"}</span>
      </div>
      <div className="tier-bar">
        <div style={{ width: `${Math.round(progress * 100)}%`, background: tier.color }} />
      </div>
    </div>
  );
}

function ProfileCard({ profile, onRename, wallet, season }: { profile: Profile; onRename: (name: string) => void; wallet: WalletProps; season: SeasonInfo | null }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(profile.name);
  return (
    <div className="lb-card profile">
      <div className="profile-top">
        <div className="avatar">🐂</div>
        <div className="profile-id">
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const n = name.trim().slice(0, 18);
                if (n) onRename(n);
                setEditing(false);
              }}
            >
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={() => setEditing(false)} maxLength={18} />
            </form>
          ) : (
            <button type="button" className="name" onClick={() => setEditing(true)} title="Rename">
              {profile.name} ✎
            </button>
          )}
          <div className="sub">
            {wallet.auth ? (
              <>
                <span className="addr">{shortAddress(wallet.auth.address)}</span> · <b>{wallet.me?.vibe ?? "…"} Degen Points</b>
              </>
            ) : (
              "Guest trader · progress saved on this device"
            )}
          </div>
        </div>
      </div>
      {wallet.auth ? (
        <div className="signed">
          <span className="dot" /> Signed in · runs are ranked and earn Degen Points
          <button type="button" className="link" onClick={wallet.onSignOut}>
            Sign out
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn-wallet"
          disabled={!wallet.enabled || wallet.busy}
          onClick={wallet.onConnect}
          title={wallet.enabled ? (hasWallet() ? "Sign a message to prove you own this wallet. No transaction, no gas." : "No wallet detected in this browser") : "The game server isn't connected yet"}
        >
          {wallet.busy ? "Check your wallet…" : wallet.enabled ? "◆ Sign in with wallet" : "◆ Wallet sign-in (server offline)"}
        </button>
      )}
      {wallet.error && <div className="err">{wallet.error}</div>}
      <div className="lb-section">
        {season && season.number > 0 ? (
          <div className="lb-h">
            Season {season.number} · {season.name}
            <span className="pill live">{daysUntil(season.endsOn)}D LEFT</span>
          </div>
        ) : (
          <div className="lb-h">
            Preseason
            <span className="pill muted">{season ? `S${season.next.number} STARTS ${season.next.startsOn}` : "OFFLINE"}</span>
          </div>
        )}
        {wallet.auth && wallet.me?.season && season && season.number > 0 ? (
          <>
            <TierBadge total={wallet.me.season.points} />
            <div className="hint">
              <b>{wallet.me.season.points.toLocaleString()} SP</b>
              {wallet.me.season.rank ? ` · #${wallet.me.season.rank} this season` : " · finish a ranked run to join the standings"}
            </div>
          </>
        ) : (
          <div className="hint">
            {wallet.auth
              ? "Ranked runs earn Season Points once the season starts."
              : "Sign in with your wallet to climb the season ladder. Your first 5 ranked runs each day earn Season Points."}
          </div>
        )}
        <div className="statgrid">
          <div>
            <b>{profile.stats.runs}</b>runs
          </div>
          <div>
            <b>{profile.stats.fightsWon}</b>fights won
          </div>
          <div>
            <b>{profile.stats.bestScore.toLocaleString()}</b>best score
          </div>
          <div>
            <b>{profile.stats.bestFloor}</b>best floor
          </div>
        </div>
      </div>
    </div>
  );
}

const TRADER_ICONS: Record<TraderId, string> = { bull: "🐂", quant: "🤓", degen: "🎲", whale: "🐋" };

function TraderPicker({ trader, onPick, locked }: { trader: TraderId; onPick: (t: TraderId) => void; locked: boolean }) {
  const t = TRADERS[trader]!;
  return (
    <div className="traders">
      <div className="trader-row">
        {TRADER_IDS.map((id) => (
          <button
            key={id}
            type="button"
            className={`trader-btn ${(locked ? "bull" : trader) === id ? "on" : ""}`}
            disabled={locked && id !== "bull"}
            onClick={() => onPick(id)}
            title={TRADERS[id]!.name}
          >
            <span className="trader-ico">{TRADER_ICONS[id]}</span>
            <span className="trader-n">{TRADERS[id]!.name.replace("The ", "")}</span>
          </button>
        ))}
      </div>
      {!locked && (
        <div className="trader-info">
          <b>{t.name}</b> · {t.capital} Capital · {getRelic(t.startingRelic).name}
          <div className="hint">{t.style} {getRelic(t.startingRelic).text}</div>
        </div>
      )}
    </div>
  );
}

function PlayCard({
  newPlayer,
  onTutorial,
  onHowTo,
  daily,
  onPlay,
  ranked,
  busy,
  trader,
  onTrader,
  maxAsc,
}: {
  /** No runs yet: start on Free Run (practice) so the first run isn't the one that counts. */
  newPlayer: boolean;
  onTutorial: () => void;
  onHowTo: () => void;
  daily: Daily | null;
  onPlay: (cfg: RunConfig) => void;
  ranked: boolean;
  busy: boolean;
  trader: TraderId;
  onTrader: (t: TraderId) => void;
  /** Highest Ascension open to this player (ranked runs unlock one level per win). */
  maxAsc: number;
}) {
  const [mode, setMode] = useState<"daily" | "free">(newPlayer ? "free" : "daily");
  const [ascPick, setAsc] = useState(0);
  const asc = Math.min(ascPick, maxAsc);
  const start = () => {
    if (mode === "daily" && daily) onPlay({ ...freeRunConfig(daily.seed), mode: "daily", modifiers: daily.modifiers });
    else onPlay({ ...freeRunConfig(newSeed()), ascension: asc, trader });
  };
  const rules = ascensionRules(asc);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && !(e.target instanceof HTMLInputElement)) start();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const m = daily?.modifiers;
  return (
    <div className="lb-card play">
      <div className="mode-banner">
        <div className="mode-title">{mode === "daily" ? "DAILY MARKET" : "FREE RUN"}</div>
        <div className="mode-tags">
          <span className="pill">SOLO</span>
          <span className="pill alt">3 ACTS</span>
          <span className={`pill ${ranked ? "live" : "muted"}`}>{ranked ? "RANKED" : "PRACTICE"}</span>
        </div>
      </div>
      <div className="seg">
        <button type="button" className={mode === "daily" ? "on" : ""} onClick={() => setMode("daily")}>
          Daily Market
        </button>
        <button type="button" className={mode === "free" ? "on" : ""} onClick={() => setMode("free")}>
          Free run
        </button>
      </div>
      {mode === "daily" ? (
        <div className="mode-info">
          <div>
            <span className="k">Date</span> {daily?.date ?? "…"} UTC
          </div>
          <div>
            <span className="k">Market</span> {m ? "today's rules:" : "…"}
          </div>
          {m && (
            <div className="market-fx">
              {marketEffects(m).map((k) => (
                <div key={k.text}>
                  {k.icon} {k.text}
                </div>
              ))}
            </div>
          )}
          {daily && daily.assets.length > 0 && (
            <div className="tape" title={daily.source === "chainlink" ? "Chainlink price feeds on Robinhood Chain, 24h to 00:00 UTC" : "Test prices"}>
              {daily.assets.map((a) => {
                const pct = a.price24hAgo > 0 ? ((a.price - a.price24hAgo) / a.price24hAgo) * 100 : 0;
                return (
                  <span key={a.symbol} className={pct > 0.005 ? "up" : pct < -0.005 ? "down" : "flat"}>
                    {a.symbol} {pct > 0 ? "▲" : pct < 0 ? "▼" : "•"}
                    {Math.abs(pct).toFixed(1)}%
                  </span>
                );
              })}
              <span className="src">{daily.source === "chainlink" ? "LIVE · CHAINLINK" : "TEST PRICES"}</span>
            </div>
          )}
          <TraderPicker trader={trader} onPick={onTrader} locked />
          <div className="hint">
            {!daily?.online
              ? "Practice dungeon. The game server is offline, so this run won't count for the daily board."
              : ranked
                ? "Everyone plays the same dungeon today as The Bull. One ranked attempt per day."
                : "Everyone plays the same dungeon today as The Bull. Sign in to rank your run."}
          </div>
        </div>
      ) : (
        <div className="mode-info">
          <TraderPicker trader={trader} onPick={onTrader} locked={false} />
          <div className="asc">
            <span className="k">Ascension</span>
            <button type="button" onClick={() => setAsc(Math.max(0, asc - 1))}>
              −
            </button>
            <b>{asc}</b>
            <button type="button" disabled={asc >= maxAsc} onClick={() => setAsc(Math.min(maxAsc, asc + 1))}>
              +
            </button>
          </div>
          {ranked && maxAsc < MAX_ASCENSION && (
            <div className="hint">Win a ranked run at Ascension {maxAsc} to unlock Ascension {maxAsc + 1}.</div>
          )}
          {asc === 0 ? (
            <div className="hint">A new random dungeon every run. Each Ascension level adds a rule and keeps the ones below it.</div>
          ) : (
            <ul className="asc-rules">
              {rules.map((r, i) => (
                <li key={i} className={i === rules.length - 1 ? "new" : ""}>
                  <b>A{i + 1}</b> {r}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="new-player">
        {!tutorialDone() && (
          <button type="button" className="btn tutorial-btn" onClick={onTutorial}>
            New here? 2-minute tutorial
          </button>
        )}
        <button type="button" className="btn" onClick={onHowTo}>
          How to play
        </button>
      </div>
      <button type="button" className="play-btn" onClick={start} disabled={busy}>
        PLAY
        <span className="key">Enter ↵</span>
      </button>
    </div>
  );
}

function Events({ profile, daily, season, granted, signedIn }: { profile: Profile; daily: Daily | null; season: SeasonInfo | null; granted: string[]; signedIn: boolean }) {
  const goals = COSMETICS.filter((c) => c.unlock.kind === "stat");
  return (
    <div className="lb-panel">
      <div className="lb-panel-title">Events</div>
      {season && season.number > 0 ? (
        season.events.map((e) => {
          const done = !!e.goal && granted.includes(e.goal.item);
          return (
            <div key={e.id} className={`event ${e.kind === "market" ? "hot" : ""}`}>
              <div className="event-h">
                {e.name} <span className={`pill ${e.kind === "market" ? "live" : "alt"}`}>{e.kind === "market" ? "TODAY'S MARKET" : `UNTIL ${e.endsOn}`}</span>
              </div>
              <div className="event-b">{e.text}</div>
              {e.goal && (
                <div className={`goal ${done ? "done" : ""}`}>
                  <div className="goal-t">
                    <b>{e.goal.text}</b>
                    <span>Unlocks a Season {season.number} locker item{signedIn ? "" : " (sign in)"}</span>
                  </div>
                  <span className="goal-p">{done ? "✓" : "🔒"}</span>
                </div>
              )}
            </div>
          );
        })
      ) : (
        <div className="event">
          <div className="event-h">
            Season {season?.next.number ?? 1} <span className="pill muted">SOON</span>
          </div>
          <div className="event-b">
            {season ? `Season ${season.next.number} (${season.next.name}) starts ${season.next.startsOn}. ` : ""}Weekly events, market events from real prices, tier rewards and public standings.
          </div>
        </div>
      )}
      <div className="event hot">
        <div className="event-h">
          Daily Market <span className="pill live">TODAY</span>
        </div>
        <div className="event-b">
          A fresh dungeon built from today's market moves{daily && !daily.online ? " (offline practice)" : ""}. Everyone gets the same dungeon, one leaderboard.
        </div>
      </div>
      <div className="lb-h">Challenges</div>
      {goals.map((g) => {
        if (g.unlock.kind !== "stat") return null;
        const have = profile.stats[g.unlock.stat];
        const done = have >= g.unlock.atLeast;
        return (
          <div key={g.id} className={`goal ${done ? "done" : ""}`}>
            <span className="swatch" style={{ background: g.color }} />
            <div className="goal-t">
              <b>{g.unlock.label}</b>
              <span>Unlocks {g.name}</span>
            </div>
            <span className="goal-p">{done ? "✓" : `${Math.min(have, g.unlock.atLeast).toLocaleString()}/${g.unlock.atLeast.toLocaleString()}`}</span>
          </div>
        );
      })}
    </div>
  );
}

function Locker({ profile, onEquip, granted, seasonNumber }: { profile: Profile; onEquip: (slot: Slot, id: string) => void; granted: string[]; seasonNumber: number }) {
  const all = [...COSMETICS, ...seasonCosmetics(seasonNumber)];
  return (
    <div className="lb-panel wide">
      <div className="lb-panel-title">Locker</div>
      {(Object.keys(SLOT_NAMES) as Slot[]).map((slot) => (
        <div key={slot} className="slot">
          <div className="lb-h">{SLOT_NAMES[slot]}</div>
          <div className="items">
            {all.filter((c) => c.slot === slot).map((c) => {
              const open = isUnlocked(c, profile.stats, granted);
              const on = profile.loadout[slot] === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`item ${on ? "on" : ""} ${open ? "" : "locked"}`}
                  disabled={!open}
                  onClick={() => onEquip(slot, c.id)}
                  title={open ? c.name : c.unlock.kind !== "free" ? c.unlock.label : ""}
                >
                  <span className="swatch big" style={{ background: c.alt && slot !== "chips" ? `linear-gradient(135deg, ${c.color} 60%, ${c.alt} 60%)` : c.color }} />
                  <span className="item-n">{c.name}</span>
                  {!open && c.unlock.kind !== "free" && <span className="item-l">🔒 {c.unlock.label}</span>}
                  {c.unlock.kind === "season" && <span className="item-s">S{c.unlock.season}</span>}
                  {on && <span className="item-eq">EQUIPPED</span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function SeasonBoard({ season, me }: { season: SeasonInfo | null; me: string | null }) {
  const [board, setBoard] = useState<{ final: boolean; total: number; rows: SeasonRow[] } | null | "loading">("loading");
  useEffect(() => {
    if (!season) return setBoard(null);
    void fetchSeasonStandings(season.number).then(setBoard);
  }, [season]);
  if (!season || season.number === 0) return <div className="hint">The season ladder opens with Season {season?.next.number ?? 1}{season ? ` on ${season.next.startsOn}` : ""}.</div>;
  if (board === "loading") return <div className="hint">Loading…</div>;
  if (!board) return <div className="hint">Season standings appear here once the game server is connected.</div>;
  if (board.rows.length === 0) return <div className="hint">No Season Points yet. Finish a ranked run to take #1.</div>;
  return (
    <table className="board">
      <tbody>
        {board.rows.map((r) => (
          <tr key={r.rank} className={me && r.address === me.toLowerCase() ? "me" : ""}>
            <td>#{r.rank}</td>
            <td>{r.who}</td>
            <td>{r.tier}</td>
            <td className="num">{r.points.toLocaleString()} SP</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Standings({ profile, daily, season, me }: { profile: Profile; daily: Daily | null; season: SeasonInfo | null; me: string | null }) {
  const [rows, setRows] = useState<StandingRow[] | null | "loading">("loading");
  useEffect(() => {
    if (!daily) return;
    void fetchStandings(daily.date).then(setRows);
  }, [daily]);
  const best = [...profile.history].sort((a, b) => b.score - a.score).slice(0, 10);
  return (
    <div className="lb-panel">
      <div className="lb-panel-title">Standings</div>
      <div className="lb-h">{season && season.number > 0 ? `Season ${season.number} · ${season.name}` : "Season"}</div>
      <SeasonBoard season={season} me={me} />
      <div className="lb-h">Daily Market · {daily?.date ?? "…"}</div>
      {rows === "loading" ? (
        <div className="hint">Loading…</div>
      ) : rows === null ? (
        <div className="hint">The daily board appears here once the game server is connected.</div>
      ) : rows.length === 0 ? (
        <div className="hint">No verified runs yet today. Be first.</div>
      ) : (
        <table className="board">
          <tbody>
            {rows.map((r) => (
              <tr key={r.rank}>
                <td>#{r.rank}</td>
                <td>{r.who}</td>
                <td>{r.floors} fl</td>
                <td className="num">{r.score.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="lb-h">Your best runs</div>
      {best.length === 0 ? (
        <div className="hint">Finish a run to see it here.</div>
      ) : (
        <table className="board">
          <tbody>
            {best.map((r, i) => (
              <tr key={i}>
                <td>{r.won ? "👑" : r.mode === "daily" ? "📅" : "🎲"}</td>
                <td>{new Date(r.at).toLocaleDateString()}</td>
                <td>{r.floors} fl</td>
                <td className="num">{r.score.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function Lobby({
  profile,
  onProfile,
  onPlay,
  onTutorial,
  pixelated,
  onTogglePixel,
  wallet,
}: {
  profile: Profile;
  onProfile: (p: Profile) => void;
  onPlay: (cfg: RunConfig) => void;
  onTutorial: () => void;
  pixelated: boolean;
  onTogglePixel: () => void;
  wallet: WalletProps;
}) {
  const [tab, setTab] = useState<Tab>("play");
  const [howTo, setHowTo] = useState(false);
  const newPlayer = profile.stats.runs === 0;
  const [daily, setDaily] = useState<Daily | null>(null);
  const [season, setSeason] = useState<SeasonInfo | null>(null);
  useEffect(() => {
    void fetchDaily().then((d) => {
      setDaily(d);
      // Season events read today's market, so ask once the day's seed exists.
      void fetchSeason().then(setSeason);
    });
  }, []);
  const granted = wallet.me?.items ?? [];

  return (
    <div className="lobby">
      <header className="lb-top">
        <div className="logo">
          <span className="logo-mark">▲▼</span>
          <span>
            DEGEN
            <br />
            DESCENT
          </span>
        </div>
        <nav className="tabs">
          {(["play", "events", "locker", "standings"] as Tab[]).map((t) => (
            <button key={t} type="button" className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </nav>
        <div className="lb-icons">
          <AudioToggles />
          <button type="button" onClick={onTogglePixel} title="Retro low-res rendering">
            {pixelated ? "RETRO ON" : "RETRO OFF"}
          </button>
        </div>
      </header>

      {tab === "play" && (
        <>
          <ProfileCard profile={profile} wallet={wallet} season={season} onRename={(name) => onProfile({ ...profile, name })} />
          <div className="showcase-label">
            <div className="sc-name">{TRADERS[profile.trader]!.name}</div>
            <div className="sc-sub">
              YOUR TRADER · {TRADERS[profile.trader]!.capital} CAPITAL · {getRelic(TRADERS[profile.trader]!.startingRelic).name.toUpperCase()}
            </div>
          </div>
          <PlayCard
            newPlayer={newPlayer}
            onTutorial={onTutorial}
            onHowTo={() => setHowTo(true)}
            daily={daily}
            onPlay={onPlay}
            ranked={!!wallet.auth}
            maxAsc={wallet.auth ? (wallet.me?.ascensionUnlocked ?? 0) : MAX_ASCENSION}
            busy={wallet.busy}
            trader={profile.trader}
            onTrader={(t) => onProfile({ ...profile, trader: t })}
          />
        </>
      )}
      {howTo && (
        <HowToPlay
          onTutorial={() => {
            setHowTo(false);
            onTutorial();
          }}
          onClose={() => setHowTo(false)}
        />
      )}
      {tab === "events" && <Events profile={profile} daily={daily} season={season} granted={granted} signedIn={!!wallet.auth} />}
      {tab === "locker" && (
        <Locker
          profile={profile}
          granted={granted}
          seasonNumber={Math.max(season?.number ?? 0, ...granted.map((g) => Number(/^s(\d+)_/.exec(g)?.[1] ?? 0)))}
          onEquip={(slot, id) => onProfile({ ...profile, loadout: { ...profile.loadout, [slot]: id } })}
        />
      )}
      {tab === "standings" && <Standings profile={profile} daily={daily} season={season} me={wallet.auth?.address ?? null} />}
    </div>
  );
}
