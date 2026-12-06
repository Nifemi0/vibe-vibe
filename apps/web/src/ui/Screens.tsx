import {
  availableNodes,
  canUpgrade,
  cardTags,
  EVENTS,
  getRelic,
  getTrader,
  summarize,
  type MapNode,
  type RunState,
} from "@degen/engine";
import type { Game } from "@/game/useGame";
import { BONUS_LABELS, cardView, ROOM_ICONS, ROOM_NAMES } from "@/game/describe";
import { Card } from "./Card";
import type { Submission } from "@/Game";
import { item } from "@/game/locker";

function Panel({ title, subtitle, children, wide }: { title: string; subtitle?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="screen">
      <div className={`panel ${wide ? "panel-wide" : ""}`}>
        <div className="panel-title">{title}</div>
        {subtitle && <div className="panel-sub">{subtitle}</div>}
        {children}
      </div>
    </div>
  );
}

function MapView({ run, onChoose }: { run: RunState; onChoose: (id: string) => void }) {
  const open = new Set(availableNodes(run));
  const nodes = Object.values(run.map.nodes);
  const floors = [...new Set(nodes.map((n) => n.floor))].sort((a, b) => a - b);
  const rows = new Map<number, MapNode[]>(floors.map((f) => [f, nodes.filter((n) => n.floor === f).sort((a, b) => a.lane - b.lane)]));
  const W = Math.min(560, window.innerWidth - 60);
  const rowH = Math.max(30, Math.min(54, (window.innerHeight - 190) / floors.length));
  const H = floors.length * rowH + 20;
  const pos = (n: MapNode) => {
    const row = rows.get(n.floor)!;
    const i = row.indexOf(n);
    return { x: ((i + 0.5) / row.length) * W, y: H - 30 - floors.indexOf(n.floor) * rowH };
  };
  return (
    <div className="map" style={{ width: W, height: H }}>
      <svg width={W} height={H}>
        {nodes.flatMap((n) =>
          n.next.map((id) => {
            const a = pos(n);
            const b = pos(run.map.nodes[id]!);
            const lit = n.id === run.currentNode;
            return <line key={`${n.id}-${id}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={lit ? "edge lit" : "edge"} />;
          }),
        )}
      </svg>
      {nodes.map((n) => {
        const p = pos(n);
        const can = open.has(n.id);
        const here = n.id === run.currentNode;
        return (
          <button
            key={n.id}
            type="button"
            className={`node node-${n.type} ${can ? "node-open" : ""} ${here ? "node-here" : ""}`}
            style={{ left: p.x, top: p.y }}
            disabled={!can}
            onClick={() => onChoose(n.id)}
            title={ROOM_NAMES[n.type]}
          >
            {ROOM_ICONS[n.type]}
          </button>
        );
      })}
    </div>
  );
}

function SubmissionLine({ s }: { s: Submission }) {
  switch (s.state) {
    case "none":
      return <div className="sub-line practice">Practice run, not ranked. Sign in with your wallet in the lobby to rank runs and earn VIBE.</div>;
    case "submitting":
      return <div className="sub-line">Verifying your run on the server…</div>;
    case "verified":
      return (
        <div className="sub-line ok">
          ✓ Verified · score {s.score.toLocaleString()}
          {s.vibe > 0 ? ` · +${s.vibe} VIBE` : ""}
          {s.sp > 0 ? ` · +${s.sp.toLocaleString()} SP` : ""}
          {s.items.length > 0 ? ` · 🎁 ${s.items.map((i) => item(i).name).join(", ")} unlocked` : ""}
        </div>
      );
    default:
      return <div className="sub-line bad">✗ {s.state === "rejected" ? "Rejected" : "Not submitted"}: {s.message}</div>;
  }
}

const COMBO_NAMES: Record<string, string> = {
  trend: "Ride the Trend",
  chain: "Zero-cost chain",
  junk: "Junk to gold",
  flip: "Hot streak",
  squeeze: "Soak and squeeze",
  wall: "Wall of money",
  leverage: "All in",
};

/** The combo a reward card fits, if the deck has already started it. */
function comboFit(run: RunState, id: string): string | null {
  const deck = new Set(run.deck.flatMap((c) => cardTags(c.id)));
  const t = cardTags(id).find((x) => deck.has(x));
  return t ? COMBO_NAMES[t] ?? t : null;
}

const ACT_NAMES: Record<number, string> = { 1: "The Trading Floor", 2: "The Dark Pool", 3: "The Liquidation Core" };

export function PhaseScreen({ game, submission, onRetry, onLobby }: { game: Game; submission: Submission; onRetry: () => void; onLobby: () => void }) {
  const { state, act } = game;
  const run = state.run;

  switch (run.phase) {
    case "bonus":
      return (
        <Panel title="Opening bell" subtitle={`${getTrader(run.config.trader).name} takes a seat. Pick a starting edge.`}>
          <div className="choices">
            {run.bonusOptions.map((id, i) => (
              <button key={id} type="button" className="choice" onClick={() => act({ type: "pick_bonus", index: i })}>
                <b>{BONUS_LABELS[id]?.name ?? id}</b>
                <span>{BONUS_LABELS[id]?.text}</span>
              </button>
            ))}
          </div>
        </Panel>
      );

    case "map":
      return (
        <Panel title={`Act ${run.act} · choose your next trade`} subtitle="Climb to the boss at the top. ⚔ fight · ☠ elite · $ shop · ☕ rest · ? rumor · ◆ vault · ♛ boss" wide>
          <MapView run={run} onChoose={(nodeId) => act({ type: "choose_node", nodeId })} />
        </Panel>
      );

    case "reward": {
      const r = run.reward!;
      return (
        <Panel
          title={r.fromBoss ? (run.act < run.config.acts ? `Act ${run.act} cleared` : "Boss down") : "Position closed in profit"}
          subtitle={`+${r.cash} Cash${r.relic ? ` · Relic: ${getRelic(r.relic).name}` : ""}${r.fromBoss && run.act < run.config.acts ? ` · Next: ${ACT_NAMES[run.act + 1]} (you heal ${run.config.ascension >= 5 ? "a quarter" : "half"} of your missing Capital)` : ""}`}
          wide
        >
          {state.best && state.best.amount >= 15 && (
            <div className="recap">
              Best play: {state.best.card} for {state.best.amount} damage
            </div>
          )}
          {r.relic && <div className="relic-get">{getRelic(r.relic).text}</div>}
          {r.cardChoices.length > 0 && <div className="panel-sub">Add a card to your deck. Glowing tags fit a combo you've started:</div>}
          <div className="card-row">
            {r.cardChoices.map((id, i) => {
              const combo = comboFit(run, id);
              return (
                <Card
                  key={id}
                  card={cardView({ uid: -i - 1, id, upgraded: false })}
                  footer={combo ? <span className="combo-tag">Combo: {combo}</span> : undefined}
                  onClick={() => act({ type: "pick_card_reward", index: i })}
                />
              );
            })}
          </div>
          <button type="button" className="btn" onClick={() => act({ type: "pick_card_reward", index: null })}>
            {r.cardChoices.length ? "Skip" : "Continue"}
          </button>
        </Panel>
      );
    }

    case "rest": {
      const up = run.deck.filter(canUpgrade);
      return (
        <Panel title="Break room" subtitle="Cold coffee, warm monitor. Heal or sharpen one card." wide>
          <button type="button" className="btn" onClick={() => act({ type: "rest_heal" })}>
            Rest (heal {Math.floor(run.maxCapital * (run.config.ascension >= 7 ? 0.2 : 0.3))} Capital)
          </button>
          <div className="panel-sub">…or upgrade:</div>
          <div className="card-row scroll">
            {up.map((c) => (
              <Card key={c.uid} card={cardView({ ...c, upgraded: true })} onClick={() => act({ type: "rest_upgrade", uid: c.uid })} />
            ))}
          </div>
        </Panel>
      );
    }

    case "shop": {
      const s = run.shop!;
      return (
        <Panel title="OTC desk" subtitle={`You have ${run.cash} Cash`} wide>
          <div className="card-row scroll">
            {s.cards.map((slot, i) => (
              <Card
                key={i}
                card={cardView({ uid: -i - 1, id: slot.id, upgraded: false })}
                disabled={slot.sold || slot.price > run.cash}
                onClick={() => !slot.sold && act({ type: "shop_buy_card", slot: i })}
                footer={slot.sold ? "SOLD" : `💵 ${slot.price}`}
              />
            ))}
          </div>
          {s.relic && (
            <button
              type="button"
              className="btn"
              disabled={s.relic.sold || s.relic.price > run.cash}
              onClick={() => act({ type: "shop_buy_relic" })}
              title={getRelic(s.relic.id).text}
            >
              {s.relic.sold ? "Relic sold" : `Buy ${getRelic(s.relic.id).name} (💵 ${s.relic.price}): ${getRelic(s.relic.id).text}`}
            </button>
          )}
          {!s.removeUsed && (
            <details className="remove">
              <summary>Remove a card (💵 {s.removePrice})</summary>
              <div className="card-row scroll">
                {run.deck.map((c) => (
                  <Card key={c.uid} card={cardView(c)} disabled={s.removePrice > run.cash} onClick={() => act({ type: "shop_remove_card", uid: c.uid })} />
                ))}
              </div>
            </details>
          )}
          <button type="button" className="btn" onClick={() => act({ type: "leave" })}>
            Leave
          </button>
        </Panel>
      );
    }

    case "event": {
      const ev = EVENTS[run.event!.id]!;
      return (
        <Panel title={ev.name} subtitle={ev.text}>
          <div className="choices">
            {ev.options.map((o, i) => (
              <button key={i} type="button" className="choice" onClick={() => act({ type: "event_choice", index: i })}>
                <b>{o.label}</b>
                <span>{o.text}</span>
              </button>
            ))}
          </div>
        </Panel>
      );
    }

    case "gameover":
    case "victory": {
      const s = summarize(run);
      const won = run.phase === "victory";
      return (
        <Panel
          title={won ? "Out of the crash, in profit" : "Margin called"}
          subtitle={won ? `All ${run.config.acts} acts cleared${run.config.ascension ? ` at Ascension ${run.config.ascension}` : ""}.` : `Your Capital hit zero in ${ACT_NAMES[run.act]}.`}
        >
          <div className="summary">
            <div>
              Score <b>{s.score}</b>
            </div>
            <div>Floors cleared {s.floorsCleared}</div>
            <div>Fights won {s.stats.fightsWon}</div>
            <div>Damage dealt {s.stats.damageDealt}</div>
            <div>Cards played {s.stats.cardsPlayed}</div>
            <SubmissionLine s={submission} />
            <div className="seed">Seed {run.config.seed} · {state.log.length} actions · checksum {s.checksum.slice(0, 10)}</div>
          </div>
          <div className="btn-row">
            <button type="button" className="btn primary" onClick={onRetry}>
              Retry this seed{submission.state !== "none" ? " (practice)" : ""}
            </button>
            <button type="button" className="btn" onClick={onLobby}>
              Back to lobby
            </button>
          </div>
        </Panel>
      );
    }

    default:
      return null;
  }
}

