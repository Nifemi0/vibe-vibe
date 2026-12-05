import { LEVERAGE_STEPS, type CombatState, type RunState } from "@degen/engine";
import { handViews, incomingDamage } from "@/game/describe";
import { Card } from "./Card";

export function CombatHud({
  run,
  combat,
  selected,
  prompt,
  onSelect,
  onEndTurn,
  onCancel,
}: {
  run: RunState;
  combat: CombatState;
  selected: number | null;
  prompt: string | null;
  onSelect: (uid: number) => void;
  onEndTurn: () => void;
  onCancel: () => void;
}) {
  const hand = handViews(run);
  const incoming = combat.enemies.filter((e) => e.alive).reduce((s, e) => s + incomingDamage(combat, e), 0);
  const through = Math.max(0, incoming - combat.hedge);
  const lev = LEVERAGE_STEPS[combat.leverageIndex];
  const n = hand.length;
  const statuses = Object.entries(combat.statuses).filter(([, v]) => v > 0);
  const powers = Object.entries(combat.powers).filter(([, v]) => v);

  return (
    <>
      <div className="stats">
        <div className="stat capital">
          <span className="stat-label">Capital</span>
          <div className="bar">
            <div className="bar-fill" style={{ width: `${(run.capital / run.maxCapital) * 100}%` }} />
            <span>
              {run.capital}/{run.maxCapital}
            </span>
          </div>
        </div>
        <div className="stat-row">
          <span className="chip hype">⚡ {combat.hype} Hype</span>
          <span className="chip hedge">🛡 {combat.hedge} Hedge</span>
          <span className={`chip lev lev-${combat.leverageIndex}`}>⚙ {lev}x</span>
          <span className="chip">Turn {combat.turn}</span>
        </div>
        <div className={`incoming ${through > 0 ? "danger" : ""}`}>
          Incoming {incoming}
          {incoming > 0 && (through > 0 ? ` → ${through} through Hedge` : " (fully hedged)")}
        </div>
        {(statuses.length > 0 || powers.length > 0 || combat.bearMarket) && (
          <div className="stat-row">
            {combat.bearMarket && <span className="chip danger">🐻 Bear market</span>}
            {statuses.map(([k, v]) => (
              <span key={k} className="chip">
                {k} {v}
              </span>
            ))}
            {powers.map(([k]) => (
              <span key={k} className="chip power">
                {k}
              </span>
            ))}
          </div>
        )}
      </div>

      {prompt && (
        <div className="prompt">
          {prompt}
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      )}

      <div className="hand">
        {hand.map((c, i) => {
          const mid = (n - 1) / 2;
          const rot = (i - mid) * 4;
          const lift = Math.abs(i - mid) * 6;
          return (
            <Card
              key={c.uid}
              card={c}
              hotkey={i < 9 ? i + 1 : undefined}
              disabled={c.unplayable || c.cost > combat.hype}
              selected={selected === c.uid}
              onClick={() => onSelect(c.uid)}
              style={{ transform: `translateY(${lift}px) rotate(${rot}deg)` }}
            />
          );
        })}
      </div>

      <button type="button" className="end-turn" onClick={onEndTurn} title="End turn (E)">
        END
        <br />
        TURN
      </button>
      <div className="help">Crank the brass lever to raise leverage (↑/↓). Damage in and out scales with it.</div>
    </>
  );
}
