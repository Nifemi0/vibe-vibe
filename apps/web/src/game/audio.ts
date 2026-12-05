/**
 * All game audio is synthesized with the Web Audio API: no sound files to download, license or
 * cache, which keeps phones and wallet browsers fast. SFX are tiny recipes (oscillators, noise,
 * filters); music is a small step sequencer with one bouncy loop per act. Drums only come in
 * during fights, so the map and reward screens feel calmer.
 */

export type Sfx =
  | "click"
  | "deal"
  | "play_order"
  | "play_hedge"
  | "play_position"
  | "play_close"
  | "play_play"
  | "hit"
  | "hurt"
  | "shield"
  | "lever_up"
  | "lever_down"
  | "down"
  | "flee"
  | "turn"
  | "fight"
  | "coin"
  | "victory"
  | "defeat"
  | "error"
  | "swing";

export type Track = "lobby" | "act1" | "act2" | "act3";

export interface AudioSettings {
  music: boolean;
  sfx: boolean;
}

const KEY = "dd:audio";
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

interface Song {
  bpm: number;
  swing?: number;
  /** Chords per bar (root-position MIDI triads). */
  chords: number[][];
  /** 16-step bass line per bar as offsets from the chord root (null = rest). */
  bass: (number | null)[];
  /** 16-step arpeggio pattern: index into the chord (null = rest), octave up. */
  arp: (number | null)[];
  kick: string;
  snare: string;
  hat: string;
  cutoff: number;
  lead: OscillatorType;
}

const C = (root: number, minor = false) => [root, root + (minor ? 3 : 4), root + 7];

const SONGS: Record<Track, Song> = {
  lobby: {
    bpm: 104,
    chords: [C(60), C(57, true), C(53), C(55)],
    bass: [0, null, null, 0, null, null, 7, null, 0, null, null, 0, null, 12, 7, null],
    arp: [0, null, 1, null, 2, null, 1, null, 0, null, 2, null, 1, null, 2, 1],
    kick: "x.......x.......",
    snare: "....x.......x...",
    hat: "..x...x...x...x.",
    cutoff: 2200,
    lead: "triangle",
  },
  act1: {
    bpm: 118,
    chords: [C(53), C(50, true), C(58), C(60)],
    bass: [0, null, 0, null, 12, null, 0, 7, 0, null, 0, null, 12, null, 10, 7],
    arp: [0, 1, 2, 1, 0, 1, 2, null, 2, 1, 0, 1, 2, null, 1, null],
    kick: "x...x...x...x...",
    snare: "....x.......x..x",
    hat: "x.x.x.x.x.x.x.xx",
    cutoff: 2800,
    lead: "square",
  },
  act2: {
    bpm: 96,
    swing: 0.12,
    chords: [C(57, true), C(53), C(60), C(55)],
    bass: [0, null, null, null, 0, null, 12, null, null, null, 0, null, 7, null, 5, null],
    arp: [2, null, null, 1, null, null, 0, null, 2, null, null, 1, null, 0, null, null],
    kick: "x.....x...x.....",
    snare: "....x.......x...",
    hat: "..x...x...x...xx",
    cutoff: 1400,
    lead: "sawtooth",
  },
  act3: {
    bpm: 132,
    chords: [C(50, true), C(58), C(55, true), C(57)],
    bass: [0, 0, 12, 0, 0, 12, 0, 0, 0, 0, 12, 0, 10, 0, 7, 0],
    arp: [0, 2, 1, 2, 0, 2, 1, 2, 0, 2, 1, 2, 0, 2, 1, 2],
    kick: "x..xx...x..xx...",
    snare: "....x.......x.x.",
    hat: "xxxxxxxxxxxxxxxx",
    cutoff: 2000,
    lead: "square",
  },
};

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private drumBus!: GainNode;
  private noise!: AudioBuffer;
  settings: AudioSettings = { music: true, sfx: true };
  private listeners = new Set<() => void>();

  // sequencer
  private track: Track | null = null;
  private wantTrack: Track | null = null;
  private drums = false;
  private step = 0;
  private nextAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    if (typeof window === "undefined") return;
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as AudioSettings | null;
      if (s) this.settings = { music: !!s.music, sfx: !!s.sfx };
    } catch {
      /* defaults */
    }
    // Browsers only allow audio after a gesture; unlock on the first one.
    const unlock = () => {
      this.unlock();
      if (this.ctx?.state === "running") {
        window.removeEventListener("pointerdown", unlock, true);
        window.removeEventListener("keydown", unlock, true);
        window.removeEventListener("touchend", unlock, true);
      }
    };
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    window.addEventListener("touchend", unlock, true);
    // Phones: stop everything when the tab or the wallet app goes to the background.
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  set(s: Partial<AudioSettings>) {
    this.settings = { ...this.settings, ...s };
    localStorage.setItem(KEY, JSON.stringify(this.settings));
    if (this.ctx) {
      this.musicBus.gain.setTargetAtTime(this.settings.music ? 0.2 : 0, this.ctx.currentTime, 0.05);
      this.sfxBus.gain.setTargetAtTime(this.settings.sfx ? 0.55 : 0, this.ctx.currentTime, 0.02);
    }
    if (this.settings.music) this.startSeq();
    for (const l of this.listeners) l();
  }

  private unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor({ latencyHint: "interactive" });
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.9;
      // gentle limiter so stacked hits never clip
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.ratio.value = 6;
      this.master.connect(comp).connect(ctx.destination);
      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = this.settings.sfx ? 0.55 : 0;
      this.sfxBus.connect(this.master);
      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = this.settings.music ? 0.2 : 0;
      this.musicBus.connect(this.master);
      this.drumBus = ctx.createGain();
      this.drumBus.gain.value = 0;
      this.drumBus.connect(this.musicBus);
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      // iOS wants a sound started inside the gesture
      const s = ctx.createBufferSource();
      s.buffer = ctx.createBuffer(1, 1, 22050);
      s.connect(ctx.destination);
      s.start();
    }
    if (this.ctx.state !== "running") void this.ctx.resume();
    if (this.wantTrack) this.music(this.wantTrack, this.drums);
  }

  // --- building blocks -------------------------------------------------------------------

  private tone(o: { f: number; f2?: number; type?: OscillatorType; t?: number; dur: number; vol?: number; attack?: number; bus?: AudioNode; cutoff?: number; detune?: number }) {
    const ctx = this.ctx!;
    const t = o.t ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = o.type ?? "square";
    osc.frequency.setValueAtTime(o.f, t);
    if (o.detune) osc.detune.value = o.detune;
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f2), t + o.dur);
    const g = ctx.createGain();
    const v = o.vol ?? 0.3;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + (o.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    let node: AudioNode = osc;
    if (o.cutoff) {
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = o.cutoff;
      node = node.connect(lp);
    }
    node.connect(g).connect(o.bus ?? this.sfxBus);
    osc.start(t);
    osc.stop(t + o.dur + 0.05);
  }

  private hiss(o: { t?: number; dur: number; vol?: number; type?: BiquadFilterType; f: number; f2?: number; q?: number; bus?: AudioNode }) {
    const ctx = this.ctx!;
    const t = o.t ?? ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = o.type ?? "bandpass";
    bp.Q.value = o.q ?? 1;
    bp.frequency.setValueAtTime(o.f, t);
    if (o.f2) bp.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.vol ?? 0.3, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(bp).connect(g).connect(o.bus ?? this.sfxBus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + o.dur + 0.05);
  }

  private notes(ms: number[], o: { gap: number; dur: number; type?: OscillatorType; vol?: number }) {
    const t0 = this.ctx!.currentTime;
    ms.forEach((m, i) => this.tone({ f: mtof(m), t: t0 + i * o.gap, dur: o.dur, type: o.type, vol: o.vol }));
  }

  // --- sound effects ---------------------------------------------------------------------

  play(name: Sfx, amount = 0) {
    if (!this.ctx || this.ctx.state !== "running" || !this.settings.sfx) return;
    const now = this.ctx.currentTime;
    switch (name) {
      case "click":
        return this.tone({ f: 1100, f2: 700, dur: 0.05, vol: 0.12 });
      case "deal":
        return this.hiss({ dur: 0.09, f: 2500, f2: 5000, q: 2, vol: 0.18 });
      case "swing":
        return this.hiss({ dur: 0.18, f: 600, f2: 2400, q: 1.5, vol: 0.25 });
      case "play_order":
        this.hiss({ dur: 0.14, f: 900, f2: 3500, q: 1.2, vol: 0.22 });
        return this.tone({ f: 660, f2: 990, dur: 0.12, vol: 0.12 });
      case "play_hedge":
        this.tone({ f: 1320, type: "triangle", dur: 0.35, vol: 0.2 });
        return this.tone({ f: 1980, type: "triangle", dur: 0.25, vol: 0.12, detune: 8 });
      case "play_position":
        return this.notes([72, 76, 79, 84], { gap: 0.05, dur: 0.12, vol: 0.12 });
      case "play_close":
        this.notes([84, 88], { gap: 0.07, dur: 0.18, type: "square", vol: 0.12 });
        return this.hiss({ t: now + 0.12, dur: 0.25, f: 6000, type: "highpass", vol: 0.12 });
      case "play_play":
        return this.notes([67, 71, 74], { gap: 0.06, dur: 0.15, type: "triangle", vol: 0.16 });
      case "hit": {
        const k = Math.min(1, amount / 25);
        this.tone({ f: 180, f2: 45, type: "sine", dur: 0.18 + k * 0.2, vol: 0.5 + k * 0.3 });
        this.hiss({ dur: 0.1 + k * 0.12, f: 1800, f2: 400, q: 0.8, vol: 0.35 + k * 0.2 });
        return this.tone({ f: 420 + Math.random() * 60, f2: 120, type: "square", dur: 0.07, vol: 0.12, cutoff: 1800 });
      }
      case "hurt": {
        const k = Math.min(1, amount / 20);
        this.tone({ f: 120, f2: 35, type: "sine", dur: 0.35, vol: 0.7 });
        this.tone({ f: 320, f2: 70, type: "sawtooth", dur: 0.25 + k * 0.15, vol: 0.18, cutoff: 1200 });
        return this.hiss({ dur: 0.25, f: 900, f2: 200, q: 0.7, vol: 0.4 });
      }
      case "shield":
        this.tone({ f: 1500, type: "triangle", dur: 0.3, vol: 0.18 });
        this.tone({ f: 2240, type: "sine", dur: 0.4, vol: 0.1 });
        return this.hiss({ dur: 0.12, f: 4000, q: 3, vol: 0.15 });
      case "lever_up":
      case "lever_down": {
        for (let i = 0; i < 4; i++) this.hiss({ t: now + i * 0.035, dur: 0.025, f: 3000, q: 6, vol: 0.25 });
        return this.tone({ t: now + 0.15, f: name === "lever_up" ? 160 : 120, f2: 60, type: "square", dur: 0.12, vol: 0.18, cutoff: 900 });
      }
      case "down":
        this.notes([79, 74, 71, 67, 60], { gap: 0.05, dur: 0.1, vol: 0.12 });
        return this.hiss({ dur: 0.4, f: 800, f2: 150, q: 0.6, vol: 0.3 });
      case "flee":
        return this.tone({ f: 400, f2: 1600, type: "triangle", dur: 0.35, vol: 0.18 });
      case "turn":
        this.tone({ f: mtof(81), type: "sine", dur: 0.5, vol: 0.16 });
        return this.tone({ f: mtof(88), type: "sine", dur: 0.4, vol: 0.08, t: now + 0.03 });
      case "fight":
        return this.notes([60, 64, 67, 72], { gap: 0.07, dur: 0.16, vol: 0.14 });
      case "coin":
        this.tone({ f: mtof(83), dur: 0.07, vol: 0.12 });
        return this.tone({ f: mtof(88), dur: 0.3, vol: 0.12, t: now + 0.07 });
      case "victory":
        return this.notes([60, 64, 67, 72, 67, 72, 76, 79, 84], { gap: 0.09, dur: 0.22, vol: 0.13 });
      case "defeat":
        return this.notes([67, 63, 60, 55, 51, 48], { gap: 0.16, dur: 0.3, type: "triangle", vol: 0.18 });
      case "error":
        this.tone({ f: 140, type: "square", dur: 0.08, vol: 0.12, cutoff: 800 });
        return this.tone({ f: 120, type: "square", dur: 0.1, vol: 0.12, t: now + 0.1, cutoff: 800 });
    }
  }

  // --- music -----------------------------------------------------------------------------

  /** Switch the loop. `drums` brings in the beat (fights). */
  music(track: Track | null, drums = false) {
    this.wantTrack = track;
    this.drums = drums;
    if (!this.ctx) return;
    this.drumBus.gain.setTargetAtTime(drums ? 1 : 0, this.ctx.currentTime, 0.4);
    if (track !== this.track) {
      this.track = track;
      this.step = 0;
      this.nextAt = this.ctx.currentTime + 0.1;
    }
    this.startSeq();
  }

  private startSeq() {
    if (this.timer || !this.ctx) return;
    this.timer = setInterval(() => this.tick(), 25);
  }

  private tick() {
    const ctx = this.ctx;
    if (!ctx || !this.track || ctx.state !== "running") return;
    if (!this.settings.music) return;
    const song = SONGS[this.track];
    const sixteenth = 60 / song.bpm / 4;
    if (this.nextAt < ctx.currentTime - 0.2) this.nextAt = ctx.currentTime + 0.05; // fell behind (tab was hidden)
    while (this.nextAt < ctx.currentTime + 0.12) {
      this.schedule(song, this.step, this.nextAt);
      const swing = song.swing && this.step % 2 === 0 ? sixteenth * song.swing : song.swing ? -sixteenth * song.swing : 0;
      this.nextAt += sixteenth + swing;
      this.step = (this.step + 1) % (16 * song.chords.length);
    }
  }

  private schedule(song: Song, step: number, t: number) {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const chord = song.chords[bar % song.chords.length]!;
    const sixteenth = 60 / song.bpm / 4;
    const bus = this.musicBus;
    // pad: chord on each bar
    if (s === 0)
      for (const n of chord) this.tone({ f: mtof(n), type: "sawtooth", t, dur: sixteenth * 15, vol: 0.05, attack: 0.15, cutoff: song.cutoff * 0.5, bus, detune: (Math.random() - 0.5) * 10 });
    const b = song.bass[s];
    if (b !== null && b !== undefined) this.tone({ f: mtof(chord[0]! - 24 + b), type: "triangle", t, dur: sixteenth * 1.6, vol: 0.35, bus });
    const a = song.arp[s];
    if (a !== null && a !== undefined) this.tone({ f: mtof(chord[a]! + 12), type: song.lead, t, dur: sixteenth * 0.9, vol: 0.06, cutoff: song.cutoff, bus });
    // drums (faded by drumBus)
    const d = this.drumBus;
    if (song.kick[s] === "x") this.tone({ f: 150, f2: 40, type: "sine", t, dur: 0.18, vol: 0.7, bus: d });
    if (song.snare[s] === "x") this.hiss({ t, dur: 0.14, f: 1800, q: 0.7, vol: 0.32, bus: d });
    if (song.hat[s] === "x") this.hiss({ t, dur: 0.035, f: 8000, type: "highpass", vol: 0.13, bus: d });
  }
}

export const audio = new AudioEngine();
