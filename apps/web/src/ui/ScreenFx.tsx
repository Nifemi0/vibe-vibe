import { useEffect, useRef, useState } from "react";
import { PAYOFF_MIN, type Fx } from "@/game/useGame";
import { audio, type Sfx } from "@/game/audio";

/**
 * Screen-space feedback: a red flash and a big number when you take damage, a blue shimmer when
 * your hedge soaks a hit, and banners for a new fight and a new turn. It also plays every Fx's sound.
 */
type Flash = { id: number; kind: "hurt" | "shield" | "banner" | "payoff"; text?: string; amount?: number };

const PLAY_SFX: Record<string, Sfx> = {
  order: "play_order",
  hedge: "play_hedge",
  position: "play_position",
  close: "play_close",
  play: "play_play",
};

export function ScreenFx({ fx }: { fx: Fx[] }) {
  const seen = useRef(0);
  const [flashes, setFlashes] = useState<Flash[]>([]);

  useEffect(() => {
    const fresh = fx.filter((f) => f.id > seen.current);
    if (!fresh.length) return;
    seen.current = fresh[fresh.length - 1]!.id;
    const add: Flash[] = [];
    let delay = 0;
    const later = (fn: () => void, ms: number) => setTimeout(fn, ms);
    for (const f of fresh) {
      switch (f.kind) {
        case "cardPlayed":
          audio.play(PLAY_SFX[f.cardType] ?? "play_play");
          break;
        case "enemyHit":
          later(() => audio.play("hit", f.amount), 60);
          break;
        case "enemyDown":
          later(() => audio.play(f.fled ? "flee" : "down"), 180);
          break;
        case "enemyAttack":
          // stagger swings so several attackers read as separate blows
          later(() => audio.play("swing"), 120 + delay);
          delay += 140;
          break;
        case "playerHit":
          later(() => audio.play("hurt", f.amount), 300);
          add.push({ id: f.id, kind: "hurt", amount: f.amount });
          break;
        case "hedgeHit":
          later(() => audio.play("shield"), 280);
          add.push({ id: f.id, kind: "shield" });
          break;
        case "leverage":
          audio.play(f.index > 0 ? "lever_up" : "lever_down");
          break;
        case "positionClosed":
          later(() => audio.play("coin"), 150);
          break;
        case "turnStart":
          later(() => audio.play("turn"), 650);
          add.push({ id: f.id, kind: "banner", text: "Your turn" });
          break;
        case "combatStart":
          audio.play("fight");
          add.push({ id: f.id, kind: "banner", text: "Market open!" });
          break;
        case "payoff":
          if (f.amount >= PAYOFF_MIN) {
            add.push({ id: f.id, kind: "payoff", text: `${f.label} ${f.amount}` });
            later(() => audio.play("coin"), 120);
            const root = document.querySelector("main.game");
            if (root) {
              root.classList.remove("shake");
              void (root as HTMLElement).offsetWidth;
              root.classList.add("shake");
              later(() => root.classList.remove("shake"), 400);
            }
          }
          break;
        case "runEnd":
          later(() => audio.play(f.won ? "victory" : "defeat"), 400);
          break;
      }
    }
    if (add.length) {
      setFlashes((cur) => [...cur, ...add]);
      const ids = new Set(add.map((a) => a.id));
      later(() => setFlashes((cur) => cur.filter((x) => !ids.has(x.id))), 1500);
    }
  }, [fx]);

  return (
    <div className="screenfx" aria-hidden>
      {flashes.map((f) =>
        f.kind === "hurt" ? (
          <div key={f.id} className="fx-hurt">
            <div className="fx-hurt-num">-{f.amount}</div>
          </div>
        ) : f.kind === "payoff" ? (
          <div key={f.id} className="fx-payoff">
            {f.text}
          </div>
        ) : f.kind === "shield" ? (
          <div key={f.id} className="fx-shield" />
        ) : (
          <div key={f.id} className="fx-banner">
            {f.text}
          </div>
        ),
      )}
    </div>
  );
}
