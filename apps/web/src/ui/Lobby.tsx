import { useEffect, useState } from "react";
import type { RunConfig } from "@degen/engine";
import { fetchDaily, fetchStandings, type Daily, type StandingRow } from "@/game/api";
import { COSMETICS, isUnlocked, SEASON, tierFor, type Profile, type Slot } from "@/game/locker";
import { freeRunConfig, newSeed } from "@/game/useGame";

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

function ProfileCard({ profile, onRename }: { profile: Profile; onRename: (name: string) => void }) {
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
          <div className="sub">Guest trader · progress saved on this device</div>
        </div>
      </div>
      <button type="button" className="btn-x" disabled title="X sign-in needs the project's X app keys; coming soon">
        𝕏 Sign in with X <span className="soon">soon</span>
      </button>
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

function PlayCard({ daily, onPlay }: { daily: Daily | null; onPlay: (cfg: RunConfig) => void }) {
  const [mode, setMode] = useState<"daily" | "free">("daily");
  const [asc, setAsc] = useState(0);
  const start = () => {
    if (mode === "daily" && daily) onPlay({ ...freeRunConfig(daily.seed), mode: "daily", modifiers: daily.modifiers });
    else onPlay({ ...freeRunConfig(newSeed()), ascension: asc });
  };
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
          <span className="pill alt">ACT 1</span>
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
          <div className="hint">{daily?.online ? "Everyone plays the same dungeon today." : "Offline practice seed. Connect the API for the real daily board."}</div>
        </div>
      ) : (
        <div className="mode-info">
          <div className="asc">
            <span className="k">Ascension</span>
            <button type="button" onClick={() => setAsc((a) => Math.max(0, a - 1))}>
              −
            </button>
            <b>{asc}</b>
            <button type="button" onClick={() => setAsc((a) => Math.min(10, a + 1))}>
              +
            </button>
          </div>
          <div className="hint">Random seed. Higher ascension hits harder and heals less.</div>
        </div>
      )}
      <button type="button" className="play-btn" onClick={start}>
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
}: {
  profile: Profile;
  onProfile: (p: Profile) => void;
  onPlay: (cfg: RunConfig) => void;
  pixelated: boolean;
  onTogglePixel: () => void;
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
          <button type="button" onClick={onTogglePixel} title="Retro low-res rendering">
            {pixelated ? "RETRO ON" : "RETRO OFF"}
          </button>
        </div>
      </header>

      {tab === "play" && (
        <>
          <ProfileCard profile={profile} onRename={(name) => onProfile({ ...profile, name })} />
          <div className="showcase-label">
            <div className="sc-name">The Bull</div>
            <div className="sc-sub">YOUR TRADER · 70 CAPITAL · LUCKY HORN</div>
          </div>
          <PlayCard daily={daily} onPlay={onPlay} />
        </>
      )}
      {tab === "events" && <Events profile={profile} daily={daily} />}
      {tab === "locker" && <Locker profile={profile} onEquip={(slot, id) => onProfile({ ...profile, loadout: { ...profile.loadout, [slot]: id } })} />}
      {tab === "standings" && <Standings profile={profile} daily={daily} />}
    </div>
  );
}
