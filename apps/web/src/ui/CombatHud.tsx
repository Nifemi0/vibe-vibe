import { useLayoutEffect, useRef, useState } from "react";
import { findCard, getCard, LEVERAGE_STEPS, marketLongBonus, type CombatState, type RunState } from "@degen/engine";
import { combatConditions, handViews, incomingDamage, intentHidden, marketEffects, POWER_INFO, positionLine, STATUS_INFO, type CardView } from "@/game/describe";
import { audio } from "@/game/audio";
import { Card } from "./Card";

/** A card that just left the hand, animating toward the table (played) or the discard pile. */
interface Ghost {
  key: string;
  card: CardView;
  rect: DOMRect;
  kind: "fly" | "toss";
  delay: number;
}

/**
 * Cards deal in from the draw pile, fly up into the market when played, and get swept to the
 * discard pile at the end of a turn. Positions are measured from the DOM so ghosts start exactly
 * where the real card was.
 */
function useCardMotion(hand: CardView[], turn: number) {
  const els = useRef(new Map<number, HTMLElement>());
  const rects = useRef(new Map<number, DOMRect>());
  const prev = useRef<{ hand: CardView[]; turn: number } | null>(null);
  const seen = useRef(new Set<number>());
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const dealOrder = useRef(new Map<number, number>());

  useLayoutEffect(() => {
    const p = prev.current;
    const now = new Set(hand.map((c) => c.uid));
    if (p) {
      const gone = p.hand.filter((c) => !now.has(c.uid));
      const kind: Ghost["kind"] = turn !== p.turn ? "toss" : "fly";
      const fresh: Ghost[] = [];
      gone.forEach((c, i) => {
        const rect = rects.current.get(c.uid);
        if (rect) fresh.push({ key: `${c.uid}:${Date.now()}`, card: c, rect, kind, delay: kind === "toss" ? i * 40 : 0 });
      });
      if (fresh.length) {
        setGhosts((g) => [...g, ...fresh]);
        const keys = new Set(fresh.map((f) => f.key));
        setTimeout(() => setGhosts((g) => g.filter((x) => !keys.has(x.key))), 700);
      }
    }
    // stagger newly drawn cards
    let n = 0;
    for (const c of hand)
      if (!seen.current.has(c.uid)) {
        seen.current.add(c.uid);
        dealOrder.current.set(c.uid, n++);
        setTimeout(() => audio.play("deal"), 120 + (n - 1) * 70);
      }
    prev.current = { hand, turn };
  }, [hand, turn]);

  // Remember where every card is, after layout, for the next change.
  useLayoutEffect(() => {
    rects.current = new Map([...els.current].map(([uid, el]) => [uid, el.getBoundingClientRect()]));
  });

  const ref = (uid: number) => (el: HTMLElement | null) => {
    if (el) els.current.set(uid, el);
    else els.current.delete(uid);
  };
  return { ghosts, ref, dealIndex: (uid: number) => dealOrder.current.get(uid) ?? 0 };
}

export function CombatHud({
  run,
  combat,
  selected,
  prompt,
  onSelect,
  onEndTurn,
  onCancel,
  onLeverage,
  onReroll,
}: {
  onReroll: () => void;
  run: RunState;
  combat: CombatState;
  selected: number | null;
  prompt: string | null;
  onSelect: (uid: number) => void;
  onEndTurn: () => void;
  onCancel: () => void;
  onLeverage: (dir: "up" | "down") => void;
}) {
  const hand = handViews(run);
  const motion = useCardMotion(hand, combat.turn);
  const visible = combat.enemies.filter((e) => e.alive && !intentHidden(run.relics, e));
  const hiddenCount = combat.enemies.filter((e) => e.alive).length - visible.length;
  const incoming = visible.reduce((s, e) => s + incomingDamage(combat, e), 0);
  const conditions = combatConditions(run);
  // The Quant's Backtest: the next three draws, face up.
  const peek = run.relics.includes("backtest") ? combat.drawPile.slice(0, 3).map((uid) => getCard(findCard(run, uid).id).name) : null;
  const through = Math.max(0, incoming - combat.hedge);
  const lev = LEVERAGE_STEPS[combat.leverageIndex];
  const n = hand.length;
  const statuses = Object.entries(combat.statuses).filter(([, v]) => v > 0);
  const powers = Object.entries(combat.powers).filter(([, v]) => v);
  // Calm days have nothing to show in a fight.
  const market = run.config.modifiers.volatility === "calm" && !run.config.modifiers.sectorsUp.length && !run.config.modifiers.sectorsDown.length ? [] : marketEffects(run.config.modifiers);
  const played = combat.playedThisTurn;

  return (
    <>
      <div className="stats">
        <div className="stat capital" title="Capital is your health. Hit 0 and the run is over.">
          <span className="stat-label">Capital (health)</span>
          <div className="bar">
            <div className="bar-fill" style={{ width: `${(run.capital / run.maxCapital) * 100}%` }} />
            <span>
              {run.capital}/{run.maxCapital}
            </span>
          </div>
        </div>
        <div className="stat-row">
          <span className="chip hype" title="Hype is your energy: 3 a turn to play cards.">⚡ {combat.hype} Hype</span>
          <span className="chip hedge" title="Hedge blocks damage this turn, then it's gone.">🛡 {combat.hedge} Hedge</span>
          <span className={`chip lev lev-${combat.leverageIndex}`} title="Leverage multiplies the damage you deal AND take.">⚙ {lev}x</span>
          <span className="chip">Turn {combat.turn}</span>
        </div>
        <div className={`incoming ${through > 0 ? "danger" : ""}`}>
          Incoming {incoming}
          {hiddenCount > 0 && " + ?"}
          {incoming > 0 && (through > 0 ? ` → ${through} through Hedge` : " (fully hedged)")}
        </div>
        {combat.positions.length > 0 && (
          <div className="positions">
            {combat.positions.map((p) => (
              <div key={p.id} className={`pos-line ${p.kind}`}>
                {positionLine(combat, p, marketLongBonus(run))}
              </div>
            ))}
            <div className="pos-hint">Positions only deal damage when you close them with a Cash Out card.</div>
          </div>
        )}
        {(statuses.length > 0 || powers.length > 0 || conditions.length > 0 || market.length > 0) && (
          <div className="stat-row">
            {market.map((k) => (
              <span key={k.text} className="chip" title={k.text}>
                {k.icon} {k.text.split(":")[0]}
              </span>
            ))}
            {conditions.map((k) => (
              <span key={k.text} className="chip danger" title={k.text}>
                {k.icon} {k.text}
              </span>
            ))}
            {statuses.map(([k]) => (
              <span key={k} className="chip" title={STATUS_INFO[k]?.text}>
                {STATUS_INFO[k]?.name ?? k}
              </span>
            ))}
            {powers.map(([k]) => (
              <span key={k} className="chip power" title={POWER_INFO[k]?.text}>
                {POWER_INFO[k]?.name ?? k}
              </span>
            ))}
          </div>
        )}
      </div>

      {(peek || combat.rerollAvailable) && (
        <div className="trader-tools">
          {peek && (
            <div className="peek" title="Backtest: your next draws">
              <span className="peek-label">📈 Next draws</span>
              {peek.length === 0 ? <span className="peek-card">reshuffle</span> : peek.map((name, i) => (
                <span key={i} className="peek-card">
                  {name}
                </span>
              ))}
            </div>
          )}
          {combat.rerollAvailable && (
            <button type="button" className="reroll" onClick={onReroll} title="Lucky Dice: re-roll one enemy's intent (once per fight)">
              🎲 Re-roll an intent
            </button>
          )}
        </div>
      )}

      {prompt && (
        <div className="prompt">
          {prompt}
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      )}

      {played > 0 && (
        <div key={played} className={`combo-counter ${played >= 5 ? "fire" : played >= 3 ? "hot" : ""}`}>
          {played} card{played === 1 ? "" : "s"} this turn{played >= 5 ? " 🔥" : ""}
        </div>
      )}

      <div className="hand" style={{ ["--n" as string]: Math.max(1, n) }}>
        {hand.map((c, i) => {
          const mid = (n - 1) / 2;
          const rot = (i - mid) * 4;
          const lift = Math.abs(i - mid) * 6;
          return (
            <Card
              key={c.uid}
              ref={motion.ref(c.uid)}
              card={c}
              hotkey={i < 9 ? i + 1 : undefined}
              disabled={c.unplayable || c.cost > combat.hype}
              selected={selected === c.uid}
              onClick={() => onSelect(c.uid)}
              className="card-deal"
              style={{
                ["--fan" as string]: `translateY(${lift}px) rotate(${rot}deg)`,
                animationDelay: `${motion.dealIndex(c.uid) * 70}ms`,
              }}
            />
          );
        })}
      </div>
      <div className="ghosts" aria-hidden>
        {motion.ghosts.map((g) => (
          <Card
            key={g.key}
            card={g.card}
            className={`card-ghost card-${g.kind}`}
            style={{
              left: g.rect.left,
              top: g.rect.top,
              width: g.rect.width,
              height: g.rect.height,
              animationDelay: `${g.delay}ms`,
              ["--dx" as string]: `${window.innerWidth / 2 - (g.rect.left + g.rect.width / 2)}px`,
            }}
          />
        ))}
      </div>

      <div className="lever-pad">
        <button type="button" disabled={combat.leverageShiftedThisTurn || combat.leverageIndex >= LEVERAGE_STEPS.length - 1} onClick={() => onLeverage("up")}>
          ▲
        </button>
        <span>{lev}x</span>
        <button type="button" disabled={combat.leverageShiftedThisTurn || combat.leverageIndex === 0} onClick={() => onLeverage("down")}>
          ▼
        </button>
      </div>

      <button type="button" className="end-turn" onClick={onEndTurn} title="End turn (E)">
        END
        <br />
        TURN
      </button>
      <div className="help">
        Lever (↑/↓): 1x to 3x. Multiplies damage you deal AND take. The win bonus only pays on leverage you held through an enemy turn.
      </div>
    </>
  );
}
