import { getRelic, type RunState } from "@degen/engine";
import type { ActTheme } from "@/scene/themes";
import { AudioToggles } from "./AudioToggles";

export function TopBar({
  run,
  theme,
  pixelated,
  onTogglePixel,
  onLobby,
  actions,
}: {
  run: RunState;
  theme: ActTheme;
  pixelated: boolean;
  onTogglePixel: () => void;
  onLobby: () => void;
  actions: number;
}) {
  return (
    <div className="topbar">
      <div className="tb-left">
        <span className="tb-title">DEGEN DESCENT</span>
        <span className="tb-act">
          Act {theme.id}
          <span className="tb-actname"> · {theme.name}</span>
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
        <AudioToggles />
        <button type="button" className={`retro ${pixelated ? "" : "off"}`} title="Retro pixel look" aria-pressed={pixelated} onClick={onTogglePixel}>
          <span className="full">{pixelated ? "Retro on" : "Retro off"}</span>
          <span className="short" aria-hidden>
            ▦
          </span>
        </button>
        <button type="button" title="Back to the lobby" onClick={onLobby}>
          <span className="full">Lobby</span>
          <span className="short" aria-hidden>
            ⌂
          </span>
        </button>
      </div>
    </div>
  );
}
