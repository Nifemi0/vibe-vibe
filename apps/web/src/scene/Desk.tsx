import { useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { BASE_HYPE, LEVERAGE_STEPS, type CombatState, type Position } from "@degen/engine";
import { item, type Loadout } from "@/game/locker";
import type { ActTheme } from "./themes";
import { MONO, useCanvasTexture, useTextTexture } from "./labels";
import { hash, tint, Voxels, type Box } from "./voxel";

export const DESK = { w: 3.4, d: 1.7, top: 0.78 };

function setCursor(on: boolean) {
  document.body.style.cursor = on ? "pointer" : "";
}

function Label({ text, color, position, scale = 0.32 }: { text: string; color: string; position: [number, number, number]; scale?: number }) {
  const map = useTextTexture(text, color, "rgba(20,20,30,0.78)", 56);
  return (
    <sprite position={position} scale={[scale, scale * 0.375, 1]}>
      <spriteMaterial map={map} transparent depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

/** Chunky plank desk cut from faceted blocks; the finish comes from your locker. */
function DeskBody({ theme, wood }: { theme: ActTheme; wood: string }) {
  const boxes = useMemo<Box[]>(() => {
    const U = 0.1; // 10 cm grid
    const w = DESK.w / U;
    const d = DESK.d / U;
    const top = DESK.top / U;
    const b: Box[] = [];
    const planks = 6;
    for (let i = 0; i < planks; i++) {
      const pd = d / planks;
      b.push([-w / 2, top - 0.8, -d / 2 + i * pd, w, 0.8, pd - 0.04, tint(wood, (hash(i, 3) - 0.5) * 0.08)]);
    }
    // trim lip on the player's edge
    b.push([-w / 2 - 0.1, top - 1.1, d / 2 - 0.2, w + 0.2, 1.1, 0.4, theme.deskTrim]);
    // side panels and modesty panel
    b.push([-w / 2, 0, -d / 2 + 0.5, 1.2, top - 0.8, d - 1, tint(wood, -0.1)]);
    b.push([w / 2 - 1.2, 0, -d / 2 + 0.5, 1.2, top - 0.8, d - 1, tint(wood, -0.1)]);
    b.push([-w / 2 + 1.2, 1, -d / 2 + 0.6, w - 2.4, top - 2, 0.6, tint(wood, -0.16)]);
    // drawers on the far side (seen in the lobby)
    for (let i = 0; i < 3; i++) {
      b.push([-w / 2 + 2 + i * 10.5, 3, -d / 2 + 0.3, 8, 3, 0.4, tint(wood, -0.05)]);
      b.push([-w / 2 + 5.5 + i * 10.5, 4.3, -d / 2 + 0.1, 1, 0.5, 0.3, theme.deskTrim]);
    }
    return b;
  }, [theme.deskTrim, wood]);
  return (
    <group>
      <Voxels boxes={boxes} unit={0.1} />
      <mesh position={[0, DESK.top + 0.004, 0.05]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[2.3, 1.15]} />
        <meshStandardMaterial color={theme.blotter} roughness={0.95} />
      </mesh>
    </group>
  );
}

/** Voxel desk lamp: an accent light that pools warmth on the blotter. */
function Lamp({ theme }: { theme: ActTheme }) {
  const target = useMemo(() => new THREE.Object3D(), []);
  const boxes = useMemo<Box[]>(
    () => [
      [-2, 0, -2, 4, 1, 4, theme.deskTrim],
      [-0.5, 1, -0.5, 1, 8, 1, tint(theme.deskTrim, -0.1)],
      [-0.5, 8, -0.5, 6, 1, 1, tint(theme.deskTrim, -0.1)],
      [3, 6, -2, 4, 3, 4, theme.id === 1 ? "#2f9e64" : theme.deskTrim],
      [3.5, 5.5, -1.5, 3, 0.5, 3, "#fff3c0"],
    ],
    [theme.deskTrim, theme.id],
  );
  return (
    <group position={[-1.35, DESK.top, -0.55]}>
      <primitive object={target} position={[1.3, 0, 0.6]} />
      <Voxels boxes={boxes} unit={0.06} />
      <spotLight position={[0.3, 0.33, 0]} target={target} color={theme.lamp} intensity={theme.lampIntensity} angle={0.9} penumbra={0.8} distance={4} decay={2} />
    </group>
  );
}

/** A chunky CRT showing a price chart and the current leverage. */
function Terminal({ theme, leverageIndex }: { theme: ActTheme; leverageIndex: number }) {
  const candles = useRef(Array.from({ length: 28 }, () => Math.random()));
  const map = useCanvasTexture(
    320,
    240,
    (ctx, w, h) => {
      ctx.fillStyle = theme.boardBg;
      ctx.fillRect(0, 0, w, h);
      let price = h / 2;
      candles.current.forEach((r, i) => {
        const move = (r - 0.5) * 40;
        const open = price;
        price = Math.min(h - 30, Math.max(40, price + move));
        const up = price < open;
        ctx.fillStyle = up ? theme.boardUp : theme.boardDown;
        const x = 10 + i * 11;
        ctx.fillRect(x + 3, Math.min(open, price) - 8, 1, Math.abs(price - open) + 16);
        ctx.fillRect(x, Math.min(open, price), 7, Math.max(2, Math.abs(price - open)));
      });
      ctx.fillStyle = theme.boardUp;
      ctx.font = `bold 26px ${MONO}`;
      ctx.fillText(`LEV ${LEVERAGE_STEPS[leverageIndex]}x`, 12, 30);
    },
    [theme.id, leverageIndex],
  );
  const shell = theme.id === 2 ? "#3a3f86" : "#efe6d2";
  const boxes = useMemo<Box[]>(
    () => [
      [-6, 0, -4, 12, 1, 8, tint(shell, -0.1)],
      [-1.5, 1, -1.5, 3, 1.5, 3, tint(shell, -0.15)],
      [-5.5, 2.5, -4.5, 11, 9, 8, shell],
      [-4.5, 3.5, -6, 9, 7, 2, tint(shell, -0.08)],
      [3.5, 3, 3.5, 1, 1, 0.3, "#3dff8f"],
    ],
    [shell],
  );
  return (
    <group position={[1.3, DESK.top, -0.62]} rotation={[0, -0.55, 0]}>
      <Voxels boxes={boxes} unit={0.05} />
      <mesh position={[0, 0.35, 0.192]}>
        <planeGeometry args={[0.42, 0.34]} />
        <meshBasicMaterial map={map} toneMapped={false} />
      </mesh>
    </group>
  );
}

const LEVER_ANGLES = [-0.85, -0.3, 0.3, 0.85];

/** The brass leverage lever. Crank the knob to raise leverage; tap the white button to lower it. */
function Lever({
  theme,
  index,
  locked,
  showLock,
  knob,
  onShift,
}: {
  theme: ActTheme;
  index: number;
  locked: boolean;
  showLock: boolean;
  knob: string;
  onShift: (dir: "up" | "down") => void;
}) {
  const arm = useRef<THREE.Group>(null);
  const [hover, setHover] = useState<null | "up" | "down">(null);
  useFrame((_, dt) => {
    if (!arm.current) return;
    arm.current.rotation.x = THREE.MathUtils.damp(arm.current.rotation.x, -(LEVER_ANGLES[index] ?? 0), 10, dt);
  });
  const canUp = !locked && index < LEVERAGE_STEPS.length - 1;
  const canDown = !locked && index > 0;
  const plate = useCanvasTexture(
    256,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = "#1d1d2a";
      ctx.fillRect(0, 0, w, h);
      ctx.font = `bold 34px ${MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      LEVERAGE_STEPS.forEach((s, i) => {
        ctx.fillStyle = i === index ? (i === 0 ? "#ffffff" : "#ff5a4a") : "#6d6a80";
        ctx.fillText(`${s}x`, (w / 4) * (i + 0.5), h / 2 + 2);
      });
    },
    [index],
  );
  const handle = (dir: "up" | "down", ok: boolean) => ({
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (ok) onShift(dir);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      setHover(dir);
      setCursor(ok);
    },
    onPointerOut: () => {
      setHover(null);
      setCursor(false);
    },
  });
  const base = useMemo<Box[]>(
    () => [
      [-2.5, 0, -3.5, 5, 2, 7, theme.deskTrim],
      [-3, 0, -4, 6, 0.6, 8, tint(theme.deskTrim, -0.15)],
      [-0.4, 2, -3, 0.8, 0.1, 6, "#1d1d2a"],
    ],
    [theme.deskTrim],
  );
  return (
    <group position={[1.12, DESK.top, 0.18]} rotation={[0, -0.25, 0]}>
      <Voxels boxes={base} unit={0.05} />
      <group ref={arm} position={[0, 0.1, 0]}>
        <mesh position={[0, 0.2, 0]} castShadow>
          <boxGeometry args={[0.04, 0.4, 0.04]} />
          <meshStandardMaterial color={tint(theme.deskTrim, -0.05)} roughness={0.5} />
        </mesh>
        <mesh position={[0, 0.43, 0]} castShadow {...handle("up", canUp)}>
          <boxGeometry args={[0.11, 0.11, 0.11]} />
          <meshStandardMaterial color={canUp ? knob : tint(knob, -0.3)} emissive={hover === "up" && canUp ? knob : "#000"} emissiveIntensity={0.7} roughness={0.5} />
        </mesh>
      </group>
      <mesh position={[0, 0.11, 0.2]} {...handle("down", canDown)} castShadow>
        <boxGeometry args={[0.07, 0.04, 0.07]} />
        <meshStandardMaterial color={canDown ? "#ffffff" : "#8a8a8a"} emissive={hover === "down" && canDown ? "#ffffff" : "#000"} emissiveIntensity={0.5} />
      </mesh>
      <mesh position={[-0.02, 0.004, 0.33]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.36, 0.09]} />
        <meshBasicMaterial map={plate} toneMapped={false} />
      </mesh>
      {showLock && <Label text="LOCKED" color="#ffcf3a" position={[0, 0.03, 0.42]} scale={0.16} />}
    </group>
  );
}

/** Hype: a row of light cubes on the front of the desk. */
function HypeBulbs({ hype }: { hype: number }) {
  const n = Math.max(BASE_HYPE, hype);
  return (
    <group position={[0, DESK.top + 0.035, 0.24]}>
      {Array.from({ length: n }, (_, i) => {
        const lit = i < hype;
        return (
          <mesh key={i} position={[(i - (n - 1) / 2) * 0.11, 0, 0]} castShadow>
            <boxGeometry args={[0.07, 0.07, 0.07]} />
            <meshStandardMaterial color={lit ? "#ffe066" : "#6a6250"} emissive={lit ? "#ffb21a" : "#000"} emissiveIntensity={lit ? 1.6 : 0} />
          </mesh>
        );
      })}
    </group>
  );
}

/** Hedge: stacks of chunky chips. Each chip is 2 Hedge. */
function HedgeChips({ hedge, color, stripe }: { hedge: number; color: string; stripe: string }) {
  const chips = Math.min(36, Math.ceil(hedge / 2));
  const boxes = useMemo<Box[]>(() => {
    const out: Box[] = [];
    for (let i = 0; i < chips; i++) {
      const stack = Math.floor(i / 12);
      const h = i % 12;
      out.push([stack * 2.6 - 1, h * 0.4, (stack % 2) * 1.2 - 1, 2, 0.36, 2, h % 3 === 0 ? stripe : color]);
    }
    return out;
  }, [chips, color, stripe]);
  return (
    <group position={[-1.1, DESK.top, 0.0]}>
      {chips > 0 && <Voxels boxes={boxes} unit={0.05} />}
      <Label text={`HEDGE ${hedge}`} color="#8fc3ff" position={[0.06, 0.32, 0]} scale={0.24} />
    </group>
  );
}

function CardPile({ count, position, label, color }: { count: number; position: [number, number, number]; label: string; color: string }) {
  const h = Math.max(0.004, count * 0.006);
  return (
    <group position={position}>
      {count > 0 && (
        <mesh position={[0, h / 2, 0]} rotation={[0, 0.08, 0]} castShadow>
          <boxGeometry args={[0.2, h, 0.28]} />
          <meshStandardMaterial color={color} roughness={0.8} />
        </mesh>
      )}
      <Label text={`${label} ${count}`} color="#ffffff" position={[0, h + 0.09, 0]} scale={0.17} />
    </group>
  );
}

/** Long/Short positions hover as holograms over a projector in the middle of the desk. */
function PositionToken({ p, x, pickable, onPick }: { p: Position; x: number; pickable: boolean; onPick: (id: number) => void }) {
  const ref = useRef<THREE.Group>(null);
  const [hover, setHover] = useState(false);
  const color = p.kind === "long" ? "#3dff8f" : "#ff5a4a";
  const s = Math.min(1.8, 0.7 + p.value / 20);
  const scaleGoal = useMemo(() => new THREE.Vector3(), []);
  useFrame((state) => {
    if (!ref.current) return;
    const t = state.clock.elapsedTime;
    ref.current.rotation.y = t * (p.kind === "long" ? 1.2 : -1.2);
    ref.current.position.y = 0.26 + Math.sin(t * 2 + p.id) * 0.02;
    const k = hover && pickable ? 1.25 : 1;
    ref.current.scale.lerp(scaleGoal.set(k, k, k), 0.2);
  });
  return (
    <group position={[x, DESK.top, -0.3]}>
      <group
        ref={ref}
        onClick={(e) => {
          e.stopPropagation();
          if (pickable) onPick(p.id);
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHover(true);
          setCursor(pickable);
        }}
        onPointerOut={() => {
          setHover(false);
          setCursor(false);
        }}
      >
        <mesh rotation={[p.kind === "long" ? 0 : Math.PI, 0, 0]} scale={[0.07 * s, 0.1 * s, 0.07 * s]}>
          <octahedronGeometry args={[1, 0]} />
          <meshBasicMaterial color={color} transparent opacity={0.6} toneMapped={false} />
        </mesh>
        <mesh rotation={[p.kind === "long" ? 0 : Math.PI, 0, 0]} scale={[0.07 * s, 0.1 * s, 0.07 * s]}>
          <octahedronGeometry args={[1.02, 0]} />
          <meshBasicMaterial color={color} wireframe toneMapped={false} />
        </mesh>
        {p.protected && (
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.12 * s, 0.006, 6, 24]} />
            <meshBasicMaterial color="#a8e4ff" toneMapped={false} />
          </mesh>
        )}
      </group>
      <mesh position={[0, 0.12, 0]}>
        <cylinderGeometry args={[0.05, 0.02, 0.24, 12, 1, true]} />
        <meshBasicMaterial color={color} transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <Label text={`${p.kind === "long" ? "L" : "S"} ${p.value}`} color={color} position={[0, 0.5, 0]} scale={0.24} />
    </group>
  );
}

function Projector({ positions, pickable, onPick }: { positions: Position[]; pickable: boolean; onPick: (id: number) => void }) {
  const base = useMemo<Box[]>(
    () => [
      [-7, 0, -7, 14, 0.6, 14, "#2a2d3a"],
      [-6, 0.6, -6, 12, 0.3, 12, "#3a3f52"],
    ],
    [],
  );
  return (
    <group>
      <Voxels boxes={base} unit={0.05} position={[0, DESK.top, -0.3]} />
      <mesh position={[0, DESK.top + 0.047, -0.3]} rotation={[-Math.PI / 2, 0, Math.PI / 4]}>
        <ringGeometry args={[0.24, 0.28, 4]} />
        <meshBasicMaterial color={pickable ? "#ffe066" : "#3dff8f"} toneMapped={false} />
      </mesh>
      {positions.map((p, i) => (
        <PositionToken key={p.id} p={p} x={(i - (positions.length - 1) / 2) * 0.26} pickable={pickable} onPick={onPick} />
      ))}
    </group>
  );
}

export function Desk({
  theme,
  loadout,
  combat,
  pickingPosition,
  onLeverage,
  onPickPosition,
}: {
  theme: ActTheme;
  loadout: Loadout;
  combat: CombatState | null;
  pickingPosition: boolean;
  onLeverage: (dir: "up" | "down") => void;
  onPickPosition: (id: number) => void;
}) {
  const lev = combat?.leverageIndex ?? 0;
  const chips = item(loadout.chips);
  return (
    <group>
      <DeskBody theme={theme} wood={item(loadout.desk).color} />
      <Lamp theme={theme} />
      <Terminal theme={theme} leverageIndex={lev} />
      <Lever theme={theme} index={lev} knob={item(loadout.knob).color} locked={!combat || combat.leverageShiftedThisTurn} showLock={!!combat?.leverageShiftedThisTurn} onShift={onLeverage} />
      <HypeBulbs hype={combat?.hype ?? 0} />
      <HedgeChips hedge={combat?.hedge ?? 0} color={chips.color} stripe={chips.alt ?? "#ffffff"} />
      <CardPile count={combat?.drawPile.length ?? 0} position={[-0.72, DESK.top, 0.32]} label="DRAW" color="#f3ead2" />
      <CardPile count={combat?.discard.length ?? 0} position={[0.62, DESK.top, 0.38]} label="DISC" color="#d8cdb0" />
      <Projector positions={combat?.positions ?? []} pickable={pickingPosition} onPick={onPickPosition} />
    </group>
  );
}
