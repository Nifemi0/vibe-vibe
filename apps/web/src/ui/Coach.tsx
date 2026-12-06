import { LEVERAGE_STEPS, type RunState } from "@degen/engine";

export const TUTORIAL_DONE_KEY = "dd:tutorial-done";

export function tutorialDone(): boolean {
  try {
    return localStorage.getItem(TUTORIAL_DONE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markTutorialDone(): void {
  try {
    localStorage.setItem(TUTORIAL_DONE_KEY, "1");
  } catch {
    /* private mode: they'll just see the offer again */
  }
}

/** What the coach says right now, read straight from the game state. */
function coachLine(run: RunState): { step: string; text: React.ReactNode } | null {
  const c = run.combat;
  if (run.phase === "reward") {
    return {
      step: "Done",
      text: (
        <>
          That was a <b>combo</b>: grow a Long, raise leverage, cash it out. Reward cards that fit a combo you&apos;ve started
          show a yellow tag. This run carries on as practice: climb the map to the boss.
        </>
      ),
    };
  }
  if (!c || run.phase !== "combat") return null;
  const long = c.positions.find((p) => p.kind === "long");
  const incoming = c.enemies.find((e) => e.alive)?.intent.attack?.damage ?? 0;
  if (c.turn === 1) {
    if (c.hedge === 0 && !long) {
      return {
        step: "Step 1 of 5",
        text: (
          <>
            <b>Capital</b> is your health and <b>Hype</b> (3 a turn) pays for cards. The Bear Cub will hit you for {incoming}.
            Play <b>Hedge</b>, a blue Defend card, to block 5 of it.
          </>
        ),
      };
    }
    if (!long) {
      return {
        step: "Step 2 of 5",
        text: (
          <>
            Play <b>Open Long</b>, the green Position card. A Long grows every turn, but only hurts the enemy when you cash
            it out. Your Lucky Horn doubles your first one.
          </>
        ),
      };
    }
    if (c.hype > 0) {
      return { step: "Step 3 of 5", text: <>Spend your last Hype on <b>Market Order</b>, a red Attack card.</> };
    }
    return { step: "Step 3 of 5", text: <>Press <b>END TURN</b>. The Bear Cub attacks, then your Long grows.</> };
  }
  if (c.turn === 2 && long) {
    if (c.leverageIndex === 0) {
      return {
        step: "Step 4 of 5",
        text: (
          <>
            Your Long grew to <b>{long.value}</b>. Pull the brass lever up (or press ↑) to <b>2x</b>. Leverage multiplies the
            damage you deal <i>and</i> the damage you take.
          </>
        ),
      };
    }
    const lev = LEVERAGE_STEPS[c.leverageIndex]!;
    return {
      step: "Step 5 of 5",
      text: (
        <>
          Now cash out with <b>Take Profit</b>, the glowing yellow card: {long.value} × {lev} = <b>{long.value * lev}</b> damage.
        </>
      ),
    };
  }
  if (c.turn === 2) return { step: "Step 5 of 5", text: <>Finish the Bear Cub off with your attacks.</> };
  return null;
}

export function Coach({ run, onClose }: { run: RunState; onClose: () => void }) {
  const line = coachLine(run);
  if (!line) return null;
  return (
    <div className="coach" role="status">
      <div className="coach-step">Tutorial · {line.step}</div>
      <div>{line.text}</div>
      {run.phase === "reward" && (
        <button type="button" className="btn" onClick={onClose}>
          Got it
        </button>
      )}
    </div>
  );
}

/** One-screen rules summary for the lobby. */
export function HowToPlay({ onTutorial, onClose }: { onTutorial: () => void; onClose: () => void }) {
  return (
    <div className="screen">
      <div className="panel howto">
        <div className="panel-title">How to play</div>
        <ul>
          <li>
            <b>Capital</b> is your health. <b>Hype</b> is your energy: 3 a turn to play cards.
          </li>
          <li>
            Enemies show what they'll do next turn above their heads. <b>Hedge</b> (blue Defend cards) blocks that damage, then
            it's gone.
          </li>
          <li>
            <b>Longs</b> (green Position cards) grow every turn. They only deal damage when you <b>cash them out</b> (yellow
            cards). Wait longer for a bigger hit, but a <b>Liquidate</b> move can take your biggest one unless your Hedge covers it.
          </li>
          <li>
            The brass <b>lever</b> sets leverage: 1x, 2x or 3x. It multiplies the damage you deal <i>and</i> take. Hold it
            through an enemy turn and you win extra Cash and score.
          </li>
          <li>
            <b>Combos</b>: build a deck around a plan, such as grow a Long, lever up, cash out. Payoff cards glow when they're ready.
          </li>
          <li>
            Climb 3 acts of the map to the final boss. The <b>Daily Market</b> uses real prices: everyone plays the same dungeon.
          </li>
        </ul>
        <div className="btn-row">
          <button type="button" className="btn" onClick={onTutorial}>
            Play the 2-minute tutorial
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
