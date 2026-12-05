import { getRelic, type RunState } from "@degen/engine";
import type { ActTheme } from "@/scene/themes";

export function TopBar({
  run,
  theme,
  pixelated,
  onTogglePixel,
  onNewRun,
  actions,
}: {
  run: RunState;
  theme: ActTheme;
  pixelated: boolean;
  onTogglePixel: () => void;
  onNewRun: () => void;
  actions: number;
}) {
  return (
    <div className="topbar">
      <div className="tb-left">
        <span className="tb-title">DEGEN DESCENT</span>
        <span className="tb-act">
          Act {theme.id} · {theme.name}
        </span>
        <span>Floor {run.floor}</span>
        <span>💵 {run.cash}</span>
        <span>
          ❤ {run.capital}/{run.maxCapital}
        </span>
        <span>🂠 {run.deck.length}</span>
      </div>
      <div className="tb-relics">
        {run.relics.map((id) => {
          const r = getRelic(id);
          return (
            <span key={id} className="relic" title={`${r.name}: ${r.text}`}>
              {r.name}
            </span>
          );
        })}
      </div>
      <div className="tb-right">
        <span className="seed" title={`${actions} actions logged for replay`}>
          seed {run.config.seed}
        </span>
        <button type="button" onClick={onTogglePixel}>
          {pixelated ? "PS1 on" : "PS1 off"}
        </button>
        <button type="button" onClick={onNewRun}>
          New run
        </button>
      </div>
    </div>
  );
}
