import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { CombatState } from "@degen/engine";
import type { Fx } from "@/game/useGame";
import type { Loadout } from "@/game/locker";
import type { ActTheme } from "./themes";
import { Room } from "./Room";
import { Desk } from "./Desk";
import { Enemies, poseRig, Rig, useRigMaterial, type RigRefs } from "./Enemies";
import { CHAR_SCALE, character } from "./characters";
import { burst, Particles } from "./particles";
import { DESK } from "./Desk";
import { PerformanceMonitor } from "@react-three/drei";
import { device } from "@/game/device";

const EYE = new THREE.Vector3(0, 1.58, 1.7);
const LOOK_DESK = new THREE.Vector3(0, 1.0, -0.7);
const LOOK_ENEMIES = new THREE.Vector3(0, 1.35, -1.6);
const LOBBY_LOOK = new THREE.Vector3(0, 1.15, -1.0);

/**
 * In a run: first-person seat at the desk. The camera leans with the pointer, looks up when you
 * pick a target, and shakes with "trauma" when you get hit.
 * In the lobby: a slow orbit around the desk with your trader standing on the far side.
 */
function CameraRig({ fx, aiming, lobby, cast }: { fx: Fx[]; aiming: boolean; lobby: boolean; cast?: boolean }) {
  const { camera, pointer } = useThree();
  const trauma = useRef(0);
  const seen = useRef(0);
  const look = useRef(LOOK_DESK.clone());
  const pos = useRef(EYE.clone());
  const goal = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    for (const f of fx) {
      if (f.id <= seen.current) continue;
      seen.current = f.id;
      if (f.kind === "playerHit") trauma.current = Math.min(1, trauma.current + 0.25 + f.amount / 25);
      else if (f.kind === "hedgeHit") trauma.current = Math.min(1, trauma.current + 0.15);
      else if (f.kind === "enemyHit") trauma.current = Math.min(1, trauma.current + 0.08 + f.amount / 120);
      else if (f.kind === "leverage") trauma.current = Math.min(1, trauma.current + 0.12);
    }
  }, [fx]);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    // Portrait phones need a wider lens to fit the desk and the enemies.
    const cam = camera as THREE.PerspectiveCamera;
    const fov = state.size.width / state.size.height < 0.8 ? 84 : state.size.width / state.size.height < 1.3 ? 72 : 62;
    if (Math.abs(cam.fov - fov) > 0.1) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    if (cast) {
      camera.position.set(Math.sin(t * 0.3) * 0.8, 1.25, 1.6);
      camera.lookAt(0, 0.95, -2.2);
      return;
    }
    if (lobby) {
      const k = 1 - Math.exp(-dt * 2);
      const a = 0.35 + Math.sin(t * 0.15) * 0.45;
      goal.set(Math.sin(a) * 3.3, 2.0 + Math.sin(t * 0.3) * 0.08, Math.cos(a) * 3.3 - 0.8);
      pos.current.lerp(goal, k);
      look.current.lerp(LOBBY_LOOK, k);
      camera.position.copy(pos.current);
      camera.lookAt(look.current);
      return;
    }
    trauma.current = Math.max(0, trauma.current - dt * 1.4);
    const shake = trauma.current * trauma.current;
    pos.current.lerp(EYE, 1 - Math.exp(-dt * 5));
    look.current.lerp(aiming ? LOOK_ENEMIES : LOOK_DESK, 1 - Math.exp(-dt * 4));
    camera.position.set(
      pos.current.x + pointer.x * 0.12 + Math.sin(t * 41) * shake * 0.06,
      pos.current.y + pointer.y * 0.05 + Math.sin(t * 0.8) * 0.006 + Math.cos(t * 37) * shake * 0.05,
      pos.current.z,
    );
    camera.lookAt(look.current.x + pointer.x * 0.25, look.current.y + pointer.y * 0.12, look.current.z);
    camera.rotation.z += Math.sin(t * 29) * shake * 0.03;
  });
  return null;
}

function Atmosphere({ theme, low }: { theme: ActTheme; low: boolean }) {
  const { scene } = useThree();
  useEffect(() => {
    scene.background = new THREE.Color(theme.sky);
    scene.fog = new THREE.Fog(theme.fog, theme.fogNear, theme.fogFar);
  }, [scene, theme]);
  return (
    <>
      <hemisphereLight color={theme.hemiSky} groundColor={theme.hemiGround} intensity={theme.hemiIntensity} />
      {/* the sun: warm key light from over your right shoulder, with soft shadows on the desk */}
      <directionalLight
        position={[4, 8, 5]}
        color={theme.sun}
        intensity={theme.sunIntensity}
        castShadow
        shadow-mapSize={low ? [1024, 1024] : [2048, 2048]}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-camera-near={1}
        shadow-camera-far={25}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      {/* soft fill from the other side so shaded faces keep their colour */}
      <directionalLight position={[-5, 4, 2]} color={theme.hemiSky} intensity={0.5} />
      {/* rim: light from the windows behind the opponents, so they pop off the background */}
      <directionalLight position={[1.5, 3.5, -8]} color={theme.rim} intensity={theme.rimIntensity} />
    </>
  );
}

/** Your trader, standing across the desk in the lobby. */
function Showcase({ trader }: { trader: string }) {
  const ch = useMemo(() => character(trader), [trader]);
  const root = useRef<THREE.Group>(null);
  const rig = useRef<RigRefs>({});
  const material = useRigMaterial();
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (root.current) {
      root.current.position.y = Math.abs(Math.sin(t * 2)) * 0.02;
      root.current.rotation.y = Math.sin(t * 0.5) * 0.3;
    }
    // every few seconds, a little victory fist-pump
    const c = (t % 6) / 6;
    const cheer = c > 0.85 ? Math.sin(((c - 0.85) / 0.15) * Math.PI) * 0.5 : 0;
    poseRig(rig.current, ch, t, 0, { cheer });
  });
  return (
    <group ref={root} position={[0, 0, -1.35]} scale={1.05}>
      <Rig ch={ch} material={material} rig={rig} />
    </group>
  );
}

/** `?cast=1|2|3|traders`: a cast lined up behind the desk, posing (for art review). */
const CASTS: Record<string, string[]> = {
  "1": ["bull", "bear_cub", "paper_hands", "panic_seller", "fud_spreader", "leverage_shark", "bull_trap", "great_bear"],
  "2": ["shill_bot", "phisher", "front_runner", "pump_dumper", "rug_puller", "spoofer", "honeypot", "liquidity_pool", "rug_lord", "wash_trader"],
  "3": ["margin_clerk", "liquidation_bot", "risk_officer", "hft_bot", "margin_engine", "bear_raider", "hedge_fund", "liquidator", "central_banker", "black_swan"],
  traders: ["bull", "quant", "degen", "whale"],
};

function CastLineup() {
  const which = new URLSearchParams(window.location.search).get("cast") ?? "1";
  const ids = CASTS[which] ?? CASTS["1"]!;
  const gap = ids.length > 8 ? 0.82 : 0.95;
  return (
    <group position={[0, 0, -2.2]}>
      {ids.map((id, i) => (
        <CastMember key={id} id={id} x={(i - (ids.length - 1) / 2) * gap} />
      ))}
    </group>
  );
}

function CastMember({ id, x }: { id: string; x: number }) {
  const ch = useMemo(() => character(id), [id]);
  const rig = useRef<RigRefs>({});
  const material = useRigMaterial();
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const phase = (t + x) % 4;
    poseRig(rig.current, ch, t, x * 3, { atk: phase < 1 ? phase : 99 });
  });
  return (
    <group position={[x, 0, 0]} scale={CHAR_SCALE[id] ?? 1}>
      <Rig ch={ch} material={material} rig={rig} />
    </group>
  );
}

/** Sparks and chips for desk events that aren't tied to an enemy. */
function DeskFx({ fx }: { fx: Fx[] }) {
  const seen = useRef(0);
  useEffect(() => {
    for (const f of fx) {
      if (f.id <= seen.current) continue;
      seen.current = f.id;
      if (f.kind === "leverage")
        burst({ at: [1.12, DESK.top + 0.35, 0.18], colors: ["#ffd43b", "#ff8c2a", "#fff6c0"], count: 14 + f.index * 8, speed: 2.2, up: 1.5, size: 0.02, life: 0.5, gravity: 6, glow: true });
      else if (f.kind === "positionOpened")
        burst({ at: [0, DESK.top + 0.3, -0.3], colors: ["#3dff8f", "#a8ffd0", "#ffffff"], count: 22, speed: 1.4, up: 1.2, size: 0.022, life: 0.8, gravity: 1, glow: true });
      else if (f.kind === "positionClosed")
        burst({ at: [0, DESK.top + 0.3, -0.3], colors: ["#ffd43b", "#ffe98a", "#ffffff"], count: 26, speed: 2, up: 2, size: 0.03, life: 1, gravity: 7 });
      else if (f.kind === "hedgeHit")
        burst({ at: [-1.1, DESK.top + 0.15, 0.0], colors: ["#7fb8ff", "#dcecff", "#ffffff"], count: 16, speed: 1.8, up: 1.6, size: 0.025, life: 0.6, glow: true });
      else if (f.kind === "runEnd" && f.won)
        for (let i = 0; i < 3; i++)
          burst({ at: [-1 + i, 2.4, -1.2], colors: ["#ffd43b", "#3ee08f", "#8fd8ff", "#ff6fae"], count: 40, speed: 2.5, up: 1, size: 0.035, life: 2.4, gravity: 3 });
    }
  }, [fx]);
  return null;
}

export interface ArenaProps {
  theme: ActTheme;
  combat: CombatState | null;
  fx: Fx[];
  pixelated: boolean;
  lobby: boolean;
  loadout: Loadout;
  relics: readonly string[];
  trader: string;
  aimingEnemy: boolean;
  aimingPosition: boolean;
  onPickEnemy: (uid: number) => void;
  onPickPosition: (id: number) => void;
  onLeverage: (dir: "up" | "down") => void;
}

export function Arena(props: ArenaProps) {
  const { theme, combat, fx, pixelated, lobby } = props;
  const low = device().quality === "low";
  const [castView] = useState(() => new URLSearchParams(window.location.search).has("cast"));
  // Phones and wallet browsers render at a capped pixel ratio, and drop further if frames stall.
  const maxDpr = Math.min(low ? 1.5 : 2, window.devicePixelRatio || 1);
  const [dprScale, setDprScale] = useState(1);
  // Low internal resolution + nearest-neighbour upscale gives a retro crunch (optional).
  const dpr = pixelated ? 0.5 : Math.max(0.75, maxDpr * dprScale);
  return (
    <Canvas
      className={pixelated ? "arena pixelated" : "arena"}
      shadows={low ? "basic" : "percentage"}
      dpr={dpr}
      camera={{ fov: 62, near: 0.05, far: 60, position: EYE.toArray() }}
      gl={{ antialias: !pixelated && !low, powerPreference: "high-performance" }}
    >
      <PerformanceMonitor
        onDecline={() => setDprScale((s) => Math.max(0.5, s - 0.2))}
        onIncline={() => setDprScale((s) => Math.min(1, s + 0.1))}
        flipflops={3}
        onFallback={() => setDprScale(0.6)}
      />
      <Atmosphere theme={theme} low={low} />
      <Particles max={low ? 500 : 900} />
      <DeskFx fx={fx} />
      <CameraRig fx={fx} aiming={props.aimingEnemy} lobby={lobby} cast={lobby && castView} />
      <Room theme={theme} />
      {!(lobby && castView) && <Desk
        theme={theme}
        loadout={props.loadout}
        combat={lobby ? null : combat}
        pickingPosition={props.aimingPosition}
        onLeverage={props.onLeverage}
        onPickPosition={props.onPickPosition}
      />}
      {lobby && castView ? <CastLineup /> : lobby ? <Showcase trader={props.trader} /> : <Enemies combat={combat} relics={props.relics} fx={fx} pickable={props.aimingEnemy} onPick={props.onPickEnemy} />}
    </Canvas>
  );
}
