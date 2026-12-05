import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { CombatState } from "@degen/engine";
import type { Fx } from "@/game/useGame";
import type { ActTheme } from "./themes";
import { Room } from "./Room";
import { Desk } from "./Desk";
import { Enemies } from "./Enemies";

const EYE = new THREE.Vector3(0, 1.58, 1.7);
const LOOK_DESK = new THREE.Vector3(0, 1.0, -0.7);
const LOOK_ENEMIES = new THREE.Vector3(0, 1.35, -1.6);

/**
 * First-person seat at the desk. The camera leans with the pointer, looks up when you are
 * picking a target, and shakes with "trauma" when you get hit.
 */
function CameraRig({ fx, aiming }: { fx: Fx[]; aiming: boolean }) {
  const { camera, pointer } = useThree();
  const trauma = useRef(0);
  const seen = useRef(0);
  const look = useRef(LOOK_DESK.clone());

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
    trauma.current = Math.max(0, trauma.current - dt * 1.4);
    const shake = trauma.current * trauma.current;
    const t = state.clock.elapsedTime;
    const goal = aiming ? LOOK_ENEMIES : LOOK_DESK;
    look.current.lerp(goal, 1 - Math.exp(-dt * 4));
    camera.position.set(
      EYE.x + pointer.x * 0.12 + Math.sin(t * 41) * shake * 0.06,
      EYE.y + pointer.y * 0.05 + Math.sin(t * 0.8) * 0.006 + Math.cos(t * 37) * shake * 0.05,
      EYE.z,
    );
    camera.lookAt(look.current.x + pointer.x * 0.25, look.current.y + pointer.y * 0.12, look.current.z);
    camera.rotation.z += Math.sin(t * 29) * shake * 0.03;
  });
  return null;
}

function Atmosphere({ theme }: { theme: ActTheme }) {
  const { scene } = useThree();
  useEffect(() => {
    scene.background = new THREE.Color(theme.fog);
    scene.fog = new THREE.Fog(theme.fog, theme.fogNear, theme.fogFar);
  }, [scene, theme]);
  return (
    <>
      <ambientLight color={theme.ambient} intensity={theme.ambientIntensity} />
      <hemisphereLight color={theme.boardUp} groundColor="#000" intensity={0.08} />
      {/* cold rim light from behind the enemies so silhouettes read against the dark */}
      <directionalLight position={[0, 4, -6]} color={theme.boardUp} intensity={0.6} />
      <EnemyLight theme={theme} />
    </>
  );
}

/** A hanging bulb over the opponent's side, so whoever sits across reads clearly in the gloom. */
function EnemyLight({ theme }: { theme: ActTheme }) {
  const target = useMemo(() => new THREE.Object3D(), []);
  return (
    <group>
      <primitive object={target} position={[0, 0.9, -1.5]} />
      <mesh position={[0, 3.0, -0.8]}>
        <coneGeometry args={[0.25, 0.2, 12, 1, true]} />
        <meshStandardMaterial color="#111" side={THREE.DoubleSide} />
      </mesh>
      <spotLight
        position={[0, 2.95, -0.8]}
        target={target}
        color={theme.id === 1 ? "#ffd9a0" : theme.lamp}
        intensity={35}
        angle={0.75}
        penumbra={0.7}
        distance={8}
        decay={1.6}
        castShadow
        shadow-mapSize={[512, 512]}
      />
    </group>
  );
}

export interface ArenaProps {
  theme: ActTheme;
  combat: CombatState | null;
  fx: Fx[];
  pixelated: boolean;
  aimingEnemy: boolean;
  aimingPosition: boolean;
  onPickEnemy: (uid: number) => void;
  onPickPosition: (id: number) => void;
  onLeverage: (dir: "up" | "down") => void;
}

export function Arena(props: ArenaProps) {
  const { theme, combat, fx, pixelated } = props;
  // Low internal resolution + nearest-neighbour upscale gives the PS1-era crunch.
  const dpr = useMemo(() => (pixelated ? 0.5 : Math.min(2, window.devicePixelRatio || 1)), [pixelated]);
  return (
    <Canvas
      className={pixelated ? "arena pixelated" : "arena"}
      shadows="percentage"
      dpr={dpr}
      camera={{ fov: 62, near: 0.05, far: 40, position: EYE.toArray() }}
      gl={{ antialias: !pixelated, powerPreference: "high-performance" }}
    >
      <Atmosphere theme={theme} />
      <CameraRig fx={fx} aiming={props.aimingEnemy} />
      <Room theme={theme} />
      <Desk
        theme={theme}
        combat={combat}
        pickingPosition={props.aimingPosition}
        onLeverage={props.onLeverage}
        onPickPosition={props.onPickPosition}
      />
      <Enemies combat={combat} fx={fx} pickable={props.aimingEnemy} onPick={props.onPickEnemy} />
    </Canvas>
  );
}
