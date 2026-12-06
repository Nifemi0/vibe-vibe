import { useSyncExternalStore } from "react";
import { audio } from "@/game/audio";

const subscribe = (fn: () => void) => audio.subscribe(fn);

/** Music and sound effect switches, remembered on this device. */
export function AudioToggles() {
  const s = useSyncExternalStore(subscribe, () => audio.settings, () => audio.settings);
  return (
    <>
      <button type="button" className={s.music ? "" : "off"} title="Music" aria-pressed={s.music} onClick={() => audio.set({ music: !s.music })}>
        <span className="full">{s.music ? "♫ ON" : "♫ OFF"}</span>
        <span className="short" aria-hidden>
          ♫
        </span>
      </button>
      <button type="button" className={s.sfx ? "" : "off"} title="Sound effects" aria-pressed={s.sfx} onClick={() => audio.set({ sfx: !s.sfx })}>
        {s.sfx ? "🔊" : "🔇"}
      </button>
    </>
  );
}
