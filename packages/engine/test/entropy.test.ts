import { describe, expect, it } from "vitest";
import {
  applyAction,
  availableNodes,
  createRun,
  EngineError,
  hashHex,
  needsEntropy,
  playBotRun,
  replayRun,
  stripEntropy,
  withEntropy,
  type Action,
} from "../src/index.js";
import { config, fightWith, uidOf } from "./helpers.js";

const ent = (tag: string) => hashHex(tag);
const sealed = config({ entropy: "server" });

function firstFight(entropy: string) {
  const run = createRun({ ...sealed });
  applyAction(run, { type: "pick_bonus", index: 2 });
  applyAction(run, { type: "choose_node", nodeId: availableNodes(run)[0]!, entropy });
  return run;
}

describe("sealed (server entropy) runs", () => {
  it("refuse entropy actions without entropy", () => {
    const run = createRun({ ...sealed });
    applyAction(run, { type: "pick_bonus", index: 2 });
    expect(() => applyAction(run, { type: "choose_node", nodeId: availableNodes(run)[0]! })).toThrow(EngineError);
    expect(() => applyAction(run, { type: "choose_node", nodeId: availableNodes(run)[0]!, entropy: "nothex" })).toThrow(/Malformed/);
  });

  it("practice runs refuse entropy", () => {
    const run = createRun(config());
    applyAction(run, { type: "pick_bonus", index: 2 });
    expect(() => applyAction(run, { type: "choose_node", nodeId: availableNodes(run)[0]!, entropy: ent("x") })).toThrow(/doesn't use/);
  });

  it("share the dungeon but not the draws", () => {
    const a = firstFight(ent("a"));
    const b = firstFight(ent("b"));
    // Same enemies with the same HP...
    expect(a.combat!.enemies.map((e) => [e.defId, e.hp])).toEqual(b.combat!.enemies.map((e) => [e.defId, e.hp]));
    // ...but a different shuffle (the starter deck has 10 cards; equal orders are vanishingly unlikely).
    const order = (r: typeof a) => [...r.combat!.hand, ...r.combat!.drawPile].join(",");
    expect(order(a)).not.toEqual(order(b));
    // Same entropy, same fight.
    expect(firstFight(ent("a"))).toEqual(a);
  });

  it("only committed action types need entropy (plus gamble cards, checked against the run)", () => {
    const acts: Action[] = [
      { type: "choose_node", nodeId: "1-1-0" },
      { type: "end_turn" },
      { type: "event_choice", index: 0 },
      { type: "play_card", uid: 1 },
      { type: "pick_card_reward", index: null },
      { type: "reroll_intent", target: 1 },
    ];
    const sealedRun = createRun(sealed);
    const seedRun = createRun(config());
    expect(acts.map((a) => needsEntropy(sealedRun, a))).toEqual([true, true, true, false, false, true]);
    expect(acts.map((a) => needsEntropy(seedRun, a))).toEqual([false, false, false, false, false, false]);
    expect(stripEntropy(withEntropy({ type: "end_turn" }, ent("z")))).toEqual({ type: "end_turn" });
  });

  it("replays bit-for-bit with the same entropy, and a log can't be reused under other entropy", () => {
    const start = createRun({ ...sealed });
    const { actions, state } = playBotRun(start, "bot", 5000, (i) => ent(`run1:${i}`));
    expect(state.phase === "gameover" || state.phase === "victory").toBe(true);
    const replay = replayRun({ ...sealed }, actions);
    expect(replay.ok && replay.summary.checksum).toBeTruthy();
    // Someone else copying the log gets their own entropy at each step: it diverges.
    const copied = actions.map((a, i) => ("entropy" in a && a.entropy ? withEntropy(a, ent(`run2:${i}`)) : a));
    const other = replayRun({ ...sealed }, copied);
    expect(other.ok && other.summary.checksum === (replay.ok && replay.summary.checksum)).toBe(false);
  });
});

describe("balance fixes", () => {
  it("Roll Over keeps the old growth rate instead of growing by the full value", () => {
    const run = fightWith({ hand: ["roll_over"] });
    const c = run.combat!;
    c.positions = [{ id: 1, kind: "long", value: 20, growthPerTurn: 4, protected: false }];
    c.nextPositionId = 2;
    c.hype = 3;
    applyAction(run, { type: "play_card", uid: uidOf(run, "roll_over"), positionId: 1 });
    expect(c.positions).toHaveLength(1);
    expect(c.positions[0]).toMatchObject({ kind: "long", value: 20, growthPerTurn: 4 });
  });

  it("FOMO In goes to the discard pile (only powers leave the deck)", () => {
    const run = fightWith({ hand: ["fomo_in", "copy_trader"] });
    const c = run.combat!;
    const fomo = uidOf(run, "fomo_in");
    const copy = uidOf(run, "copy_trader");
    applyAction(run, { type: "play_card", uid: fomo });
    applyAction(run, { type: "play_card", uid: copy });
    expect(c.discard).toContain(fomo);
    expect(c.exhausted).toContain(copy);
  });
});
