import { useEffect, useState } from "react";
import { ascensionRules, getRelic, MAX_ASCENSION, TRADER_IDS, TRADERS, type RunConfig, type TraderId } from "@degen/engine";
import { fetchDaily, fetchStandings, type Daily, type StandingRow } from "@/game/api";
import { COSMETICS, isUnlocked, SEASON, tierFor, type Profile, type Slot } from "@/game/locker";
import { freeRunConfig, newSeed } from "@/game/useGame";
import { hasWallet, shortAddress, type Auth, type Me } from "@/game/wallet";
import { AudioToggles } from "./AudioToggles";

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

function TierBadge({ total }: { total: number }) {
  const { tier, next, progress } = tierFor(total);
  return (
    <div className="tier">
      <div className="tier-row">
        <span className="tier-name" style={{ background: tier.color }}>
          {tier.name}
        </span>
        <span className="tier-next">{next ? `${(next.at - total).toLocaleString()} pts to ${next.name}` : "Top tier"}</span>
      </div>
      <div className="tier-bar">
        <div style={{ width: `${Math.round(progress * 100)}%`, background: tier.color }} />
      </div>
    </div>
  );
}

function ProfileCard({ profile, onRename, wallet }: { profile: Profile; onRename: (name: string) => void; wallet: WalletProps }) {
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
                <span className="addr">{shortAddress(wallet.auth.address)}</span> · <b>{wallet.me?.vibe ?? "…"} VIBE</b>
              </>
            ) : (
              "Guest trader · progress saved on this device"
            )}
          </div>
        </div>
      </div>
      {wallet.auth ? (
        <div className="signed">
          <span className="dot" /> Signed in · runs are ranked and earn VIBE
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
        <div className="lb-h">
          Season {SEASON.id} · {SEASON.name}
          <span className="pill live">LIVE</span>
        </div>
        <TierBadge total={profile.stats.totalScore} />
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
  daily,
  onPlay,
  ranked,
  busy,
  trader,
  onTrader,
  maxAsc,
}: {
  daily: Daily | null;
  onPlay: (cfg: RunConfig) => void;
  ranked: boolean;
  busy: boolean;
  trader: TraderId;
  onTrader: (t: TraderId) => void;
  /** Highest Ascension open to this player (ranked runs unlock one level per win). */
  maxAsc: number;
}) {
  const [mode, setMode] = useState<"daily" | "free">("daily");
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
            <span className="k">Market</span> {m ? `${m.volatility}${m.sectorsUp.length ? ` · ${m.sectorsUp.join(", ")} up` : ""}${m.sectorsDown.length ? ` · ${m.sectorsDown.join(", ")} down` : ""}` : "…"}
          </div>
          <TraderPicker trader={trader} onPick={onTrader} locked />
          <div className="hint">
            {!daily?.online
              ? "Offline practice seed. Connect the game server for the real daily board."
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
            <div className="hint">Random seed. Each Ascension level adds a rule and keeps the ones below it.</div>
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
      <button type="button" className="play-btn" onClick={start} disabled={busy}>
        PLAY
        <span className="key">Enter ↵</span>
      </button>
    </div>
  );
}

function Events({ profile, daily }: { profile: Profile; daily: Daily | null }) {
  const goals = COSMETICS.filter((c) => c.unlock.kind === "stat");
  return (
    <div className="lb-panel">
      <div className="lb-panel-title">Events</div>
      <div className="event hot">
        <div className="event-h">
          Daily Market <span className="pill live">TODAY</span>
        </div>
        <div className="event-b">
          A fresh dungeon built from today's market moves{daily && !daily.online ? " (offline seed)" : ""}. One shared seed, one leaderboard.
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

function Locker({ profile, onEquip }: { profile: Profile; onEquip: (slot: Slot, id: string) => void }) {
  return (
    <div className="lb-panel wide">
      <div className="lb-panel-title">Locker</div>
      {(Object.keys(SLOT_NAMES) as Slot[]).map((slot) => (
        <div key={slot} className="slot">
          <div className="lb-h">{SLOT_NAMES[slot]}</div>
          <div className="items">
            {COSMETICS.filter((c) => c.slot === slot).map((c) => {
              const open = isUnlocked(c, profile.stats);
              const on = profile.loadout[slot] === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`item ${on ? "on" : ""} ${open ? "" : "locked"}`}
                  disabled={!open}
                  onClick={() => onEquip(slot, c.id)}
                  title={open ? c.name : c.unlock.kind === "stat" ? c.unlock.label : ""}
                >
                  <span className="swatch big" style={{ background: c.alt && slot !== "chips" ? `linear-gradient(135deg, ${c.color} 60%, ${c.alt} 60%)` : c.color }} />
                  <span className="item-n">{c.name}</span>
                  {!open && c.unlock.kind === "stat" && <span className="item-l">🔒 {c.unlock.label}</span>}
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

function Standings({ profile, daily }: { profile: Profile; daily: Daily | null }) {
  const [rows, setRows] = useState<StandingRow[] | null | "loading">("loading");
  useEffect(() => {
    if (!daily) return;
    void fetchStandings(daily.date).then(setRows);
  }, [daily]);
  const best = [...profile.history].sort((a, b) => b.score - a.score).slice(0, 10);
  return (
    <div className="lb-panel">
      <div className="lb-panel-title">Standings</div>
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
  pixelated,
  onTogglePixel,
  wallet,
}: {
  profile: Profile;
  onProfile: (p: Profile) => void;
  onPlay: (cfg: RunConfig) => void;
  pixelated: boolean;
  onTogglePixel: () => void;
  wallet: WalletProps;
}) {
  const [tab, setTab] = useState<Tab>("play");
  const [daily, setDaily] = useState<Daily | null>(null);
  useEffect(() => {
    void fetchDaily().then(setDaily);
  }, []);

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
          <ProfileCard profile={profile} wallet={wallet} onRename={(name) => onProfile({ ...profile, name })} />
          <div className="showcase-label">
            <div className="sc-name">{TRADERS[profile.trader]!.name}</div>
            <div className="sc-sub">
              YOUR TRADER · {TRADERS[profile.trader]!.capital} CAPITAL · {getRelic(TRADERS[profile.trader]!.startingRelic).name.toUpperCase()}
            </div>
          </div>
          <PlayCard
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
      {tab === "events" && <Events profile={profile} daily={daily} />}
      {tab === "locker" && <Locker profile={profile} onEquip={(slot, id) => onProfile({ ...profile, loadout: { ...profile.loadout, [slot]: id } })} />}
      {tab === "standings" && <Standings profile={profile} daily={daily} />}
    </div>
  );
}
