import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { CombatState } from "@degen/engine";
import type { Fx } from "@/game/useGame";
import type { Loadout } from "@/game/locker";
import type { ActTheme } from "./themes";
import { Room } from "./Room";
import { Desk } from "./Desk";
import { Enemies, Figure } from "./Enemies";
import { modelFor } from "./models";

const EYE = new THREE.Vector3(0, 1.58, 1.7);
const LOOK_DESK = new THREE.Vector3(0, 1.0, -0.7);
const LOOK_ENEMIES = new THREE.Vector3(0, 1.35, -1.6);
const LOBBY_LOOK = new THREE.Vector3(0, 1.15, -1.0);

/**
 * In a run: first-person seat at the desk. The camera leans with the pointer, looks up when you
 * pick a target, and shakes with "trauma" when you get hit.
 * In the lobby: a slow orbit around the desk with your trader standing on the far side.
 */
function CameraRig({ fx, aiming, lobby }: { fx: Fx[]; aiming: boolean; lobby: boolean }) {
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

function Atmosphere({ theme }: { theme: ActTheme }) {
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
        shadow-mapSize={[2048, 2048]}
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
    </>
  );
}

/** Your trader, standing across the desk in the lobby. */
function Showcase() {
  const model = useMemo(() => modelFor("bull"), []);
  const root = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (root.current) {
      root.current.position.y = Math.abs(Math.sin(t * 2)) * 0.03;
      root.current.rotation.y = Math.sin(t * 0.5) * 0.25;
    }
    if (head.current) head.current.rotation.z = Math.sin(t * 1.3) * 0.08;
  });
  return (
    <group ref={root} position={[0, 0, -1.35]} scale={1.05}>
      <Figure model={model} headRef={head} />
    </group>
  );
}

export interface ArenaProps {
  theme: ActTheme;
  combat: CombatState | null;
  fx: Fx[];
  pixelated: boolean;
  lobby: boolean;
  loadout: Loadout;
  aimingEnemy: boolean;
  aimingPosition: boolean;
  onPickEnemy: (uid: number) => void;
  onPickPosition: (id: number) => void;
  onLeverage: (dir: "up" | "down") => void;
}

export function Arena(props: ArenaProps) {
  const { theme, combat, fx, pixelated, lobby } = props;
  // Low internal resolution + nearest-neighbour upscale gives a retro crunch (optional).
  const dpr = useMemo(() => (pixelated ? 0.5 : Math.min(2, window.devicePixelRatio || 1)), [pixelated]);
  return (
    <Canvas
      className={pixelated ? "arena pixelated" : "arena"}
      shadows="percentage"
      dpr={dpr}
      camera={{ fov: 62, near: 0.05, far: 60, position: EYE.toArray() }}
      gl={{ antialias: !pixelated, powerPreference: "high-performance" }}
    >
      <Atmosphere theme={theme} />
      <CameraRig fx={fx} aiming={props.aimingEnemy} lobby={lobby} />
      <Room theme={theme} />
      <Desk
        theme={theme}
        loadout={props.loadout}
        combat={lobby ? null : combat}
        pickingPosition={props.aimingPosition}
        onLeverage={props.onLeverage}
        onPickPosition={props.onPickPosition}
      />
      {lobby ? <Showcase /> : <Enemies combat={combat} fx={fx} pickable={props.aimingEnemy} onPick={props.onPickEnemy} />}
    </Canvas>
  );
}
