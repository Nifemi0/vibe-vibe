import { useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { BASE_HYPE, LEVERAGE_STEPS, type CombatState, type Position } from "@degen/engine";
import type { ActTheme } from "./themes";
import { MONO, useCanvasTexture, useTextTexture } from "./labels";

export const DESK = { w: 3.4, d: 1.7, top: 0.78 };

function setCursor(on: boolean) {
  document.body.style.cursor = on ? "pointer" : "";
}

function Label({ text, color, position, scale = 0.32 }: { text: string; color: string; position: [number, number, number]; scale?: number }) {
  const map = useTextTexture(text, color, "rgba(0,0,0,0.55)", 56);
  return (
    <sprite position={position} scale={[scale, scale * 0.375, 1]}>
      <spriteMaterial map={map} transparent depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

function DeskBody({ theme }: { theme: ActTheme }) {
  const { w, d, top } = DESK;
  const metal = theme.id !== 1;
  return (
    <group>
      <mesh position={[0, top - 0.04, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, 0.08, d]} />
        <meshStandardMaterial color={theme.desk} roughness={metal ? 0.4 : 0.7} metalness={metal ? 0.5 : 0.05} />
      </mesh>
      {/* inset blotter */}
      <mesh position={[0, top + 0.001, 0.05]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[2.3, 1.15]} />
        <meshStandardMaterial color={theme.id === 1 ? "#24301f" : theme.id === 2 ? "#0b1220" : "#3c3a37"} roughness={0.95} />
      </mesh>
      {/* trim */}
      <mesh position={[0, top - 0.04, d / 2 + 0.01]}>
        <boxGeometry args={[w + 0.02, 0.1, 0.03]} />
        <meshStandardMaterial color={theme.deskTrim} metalness={0.9} roughness={0.3} emissive={theme.id === 2 ? theme.deskTrim : "#000"} emissiveIntensity={theme.id === 2 ? 0.6 : 0} />
      </mesh>
      {/* front panel & legs */}
      <mesh position={[0, top / 2 - 0.04, -d / 2 + 0.05]} receiveShadow>
        <boxGeometry args={[w - 0.1, top - 0.08, 0.05]} />
        <meshStandardMaterial color={theme.desk} roughness={0.8} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (w / 2 - 0.08), top / 2 - 0.04, 0]} castShadow>
          <boxGeometry args={[0.1, top - 0.08, d - 0.1]} />
          <meshStandardMaterial color={theme.desk} roughness={0.8} />
        </mesh>
      ))}
    </group>
  );
}

/** Desk lamp: the main light source and the reason the room feels small. */
function Lamp({ theme }: { theme: ActTheme }) {
  const light = useRef<THREE.SpotLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  useFrame((state) => {
    // A faint flicker sells the bulb.
    if (light.current) light.current.intensity = theme.lampIntensity * (0.96 + Math.sin(state.clock.elapsedTime * 23) * 0.02 + (Math.random() < 0.01 ? -0.25 : 0));
  });
  return (
    <group position={[-1.35, DESK.top, -0.55]}>
      <primitive object={target} position={[1.3, 0, 0.6]} />
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[0.12, 0.14, 0.04, 16]} />
        <meshStandardMaterial color={theme.deskTrim} metalness={0.8} roughness={0.35} />
      </mesh>
      <mesh position={[0.05, 0.3, 0]} rotation={[0, 0, -0.25]}>
        <cylinderGeometry args={[0.015, 0.015, 0.6, 8]} />
        <meshStandardMaterial color={theme.deskTrim} metalness={0.8} roughness={0.35} />
      </mesh>
      <mesh position={[0.25, 0.6, 0.1]} rotation={[0.3, 0, -1.0]}>
        <coneGeometry args={[0.13, 0.2, 16, 1, true]} />
        <meshStandardMaterial color={theme.id === 1 ? "#1d4d2e" : "#222"} metalness={0.4} roughness={0.5} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0.27, 0.57, 0.11]}>
        <sphereGeometry args={[0.04, 8, 8]} />
        <meshBasicMaterial color={theme.lamp} toneMapped={false} />
      </mesh>
      <spotLight
        ref={light}
        position={[0.28, 0.56, 0.11]}
        target={target}
        color={theme.lamp}
        intensity={theme.lampIntensity}
        angle={0.95}
        penumbra={0.6}
        distance={6}
        decay={2}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0005}
      />
    </group>
  );
}

/** A little CRT showing a price chart. */
function Terminal({ theme, leverageIndex }: { theme: ActTheme; leverageIndex: number }) {
  const candles = useRef(Array.from({ length: 28 }, () => Math.random()));
  const map = useCanvasTexture(
    320,
    240,
    (ctx, w, h) => {
      ctx.fillStyle = "#020702";
      ctx.fillRect(0, 0, w, h);
      let price = h / 2;
      candles.current.forEach((r, i) => {
        const move = (r - 0.5) * 40;
        const open = price;
        price = Math.min(h - 30, Math.max(30, price + move));
        const up = price < open;
        ctx.fillStyle = up ? theme.boardUp : theme.boardDown;
        const x = 10 + i * 11;
        ctx.fillRect(x + 3, Math.min(open, price) - 8, 1, Math.abs(price - open) + 16);
        ctx.fillRect(x, Math.min(open, price), 7, Math.max(2, Math.abs(price - open)));
      });
      ctx.fillStyle = theme.boardUp;
      ctx.font = `bold 22px ${MONO}`;
      ctx.fillText(`LEV ${LEVERAGE_STEPS[leverageIndex]}x`, 12, 26);
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = "#000";
      for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
      ctx.globalAlpha = 1;
    },
    [theme.id, leverageIndex],
  );
  return (
    <group position={[1.3, DESK.top, -0.62]} rotation={[0, -0.55, 0]}>
      <mesh position={[0, 0.24, 0]} castShadow>
        <boxGeometry args={[0.58, 0.46, 0.42]} />
        <meshStandardMaterial color={theme.id === 1 ? "#c9bfa6" : "#20252b"} roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.26, 0.212]}>
        <planeGeometry args={[0.46, 0.34]} />
        <meshBasicMaterial map={map} toneMapped={false} />
      </mesh>
      <pointLight position={[0, 0.26, 0.4]} color={theme.boardUp} intensity={0.6} distance={1.5} />
    </group>
  );
}

const LEVER_ANGLES = [-0.85, -0.3, 0.3, 0.85];

/** The brass leverage lever. Crank the handle up; tap the red release to bring it down. */
function Lever({
  theme,
  index,
  locked,
  onShift,
}: {
  theme: ActTheme;
  index: number;
  locked: boolean;
  onShift: (dir: "up" | "down") => void;
}) {
  const arm = useRef<THREE.Group>(null);
  const [hover, setHover] = useState<null | "up" | "down">(null);
  useFrame((_, dt) => {
    if (!arm.current) return;
    const goal = LEVER_ANGLES[index] ?? 0;
    arm.current.rotation.x = THREE.MathUtils.damp(arm.current.rotation.x, -goal, 10, dt);
  });
  const canUp = !locked && index < LEVERAGE_STEPS.length - 1;
  const canDown = !locked && index > 0;
  const plate = useCanvasTexture(
    256,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = "#1b140b";
      ctx.fillRect(0, 0, w, h);
      ctx.font = `bold 34px ${MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      LEVERAGE_STEPS.forEach((s, i) => {
        ctx.fillStyle = i === index ? (i === 0 ? "#f5e6b8" : "#ff4d3a") : "#6d5a3a";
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
  const brass = { color: theme.deskTrim, metalness: 0.9, roughness: 0.3 };
  return (
    <group position={[1.12, DESK.top, 0.18]} rotation={[0, -0.25, 0]}>
      <mesh position={[0, 0.05, 0]} castShadow>
        <boxGeometry args={[0.24, 0.1, 0.36]} />
        <meshStandardMaterial {...brass} />
      </mesh>
      <mesh position={[0, 0.101, 0.0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.04, 0.3]} />
        <meshStandardMaterial color="#050403" />
      </mesh>
      <group ref={arm} position={[0, 0.1, 0]}>
        <mesh position={[0, 0.2, 0]} castShadow>
          <cylinderGeometry args={[0.018, 0.022, 0.4, 8]} />
          <meshStandardMaterial {...brass} />
        </mesh>
        <mesh position={[0, 0.42, 0]} castShadow {...handle("up", canUp)}>
          <sphereGeometry args={[0.055, 16, 12]} />
          <meshStandardMaterial
            color={canUp ? "#c3261b" : "#4a1a16"}
            emissive={hover === "up" && canUp ? "#ff3020" : "#000"}
            emissiveIntensity={0.8}
            roughness={0.35}
          />
        </mesh>
      </group>
      {/* release button: lowers leverage */}
      <mesh position={[0, 0.11, 0.2]} {...handle("down", canDown)}>
        <cylinderGeometry args={[0.035, 0.035, 0.03, 16]} />
        <meshStandardMaterial
          color={canDown ? "#e8e2d2" : "#555"}
          emissive={hover === "down" && canDown ? "#ffffff" : "#000"}
          emissiveIntensity={0.5}
        />
      </mesh>
      <mesh position={[-0.02, 0.002, 0.33]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.36, 0.09]} />
        <meshBasicMaterial map={plate} toneMapped={false} />
      </mesh>
      {locked && <Label text="LOCKED" color="#c9a86a" position={[0, 0.03, 0.42]} scale={0.16} />}
    </group>
  );
}

/** Hype: a row of bulbs on the front rail. */
function HypeBulbs({ hype }: { hype: number }) {
  const n = Math.max(BASE_HYPE, hype);
  return (
    <group position={[0, DESK.top + 0.02, 0.24]}>
      {Array.from({ length: n }, (_, i) => {
        const lit = i < hype;
        return (
          <mesh key={i} position={[(i - (n - 1) / 2) * 0.11, 0.03, 0]}>
            <sphereGeometry args={[0.035, 12, 10]} />
            <meshStandardMaterial
              color={lit ? "#ffd75a" : "#3a3326"}
              emissive={lit ? "#ffb21a" : "#000"}
              emissiveIntensity={lit ? 2.5 : 0}
              toneMapped={!lit}
            />
          </mesh>
        );
      })}
    </group>
  );
}

/** Hedge: a stack of chips. Each chip is 2 Hedge. */
function HedgeChips({ hedge }: { hedge: number }) {
  const chips = Math.min(36, Math.ceil(hedge / 2));
  const perStack = 12;
  return (
    <group position={[-1.1, DESK.top, 0.0]}>
      {Array.from({ length: chips }, (_, i) => {
        const stack = Math.floor(i / perStack);
        const h = i % perStack;
        return (
          <mesh key={i} position={[stack * 0.12, 0.009 + h * 0.018, (stack % 2) * 0.05]} castShadow>
            <cylinderGeometry args={[0.05, 0.05, 0.016, 16]} />
            <meshStandardMaterial color={h % 3 === 0 ? "#e8e2d2" : "#2a5fb0"} roughness={0.5} />
          </mesh>
        );
      })}
      <Label text={`HEDGE ${hedge}`} color="#8fc3ff" position={[0.06, 0.3, 0]} scale={0.24} />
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
      <Label text={`${label} ${count}`} color="#e8dcc0" position={[0, h + 0.09, 0]} scale={0.17} />
    </group>
  );
}

/** Long/Short positions hover as holograms over a projector in the middle of the desk. */
function PositionToken({
  p,
  x,
  pickable,
  onPick,
}: {
  p: Position;
  x: number;
  pickable: boolean;
  onPick: (id: number) => void;
}) {
  const ref = useRef<THREE.Group>(null);
  const [hover, setHover] = useState(false);
  const color = p.kind === "long" ? "#39ff88" : "#ff3b3b";
  const s = Math.min(1.8, 0.7 + p.value / 20);
  useFrame((state) => {
    if (!ref.current) return;
    const t = state.clock.elapsedTime;
    ref.current.rotation.y = t * (p.kind === "long" ? 1.2 : -1.2);
    ref.current.position.y = 0.26 + Math.sin(t * 2 + p.id) * 0.02;
    const target = hover && pickable ? 1.25 : 1;
    ref.current.scale.lerp(new THREE.Vector3(target, target, target), 0.2);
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
          <meshBasicMaterial color={color} transparent opacity={0.55} toneMapped={false} />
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
      {/* projector beam */}
      <mesh position={[0, 0.12, 0]}>
        <cylinderGeometry args={[0.05, 0.02, 0.24, 12, 1, true]} />
        <meshBasicMaterial color={color} transparent opacity={0.12} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <Label text={`${p.kind === "long" ? "L" : "S"} ${p.value}`} color={color} position={[0, 0.5, 0]} scale={0.24} />
      <pointLight position={[0, 0.25, 0]} color={color} intensity={0.5} distance={1.2} />
    </group>
  );
}

function Projector({ positions, pickable, onPick, theme }: { positions: Position[]; pickable: boolean; onPick: (id: number) => void; theme: ActTheme }) {
  return (
    <group>
      <mesh position={[0, DESK.top + 0.01, -0.3]} receiveShadow>
        <cylinderGeometry args={[0.4, 0.43, 0.02, 32]} />
        <meshStandardMaterial color="#111" metalness={0.7} roughness={0.4} />
      </mesh>
      <mesh position={[0, DESK.top + 0.021, -0.3]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.36, 0.385, 48]} />
        <meshBasicMaterial color={pickable ? "#ffe066" : theme.boardUp} transparent opacity={pickable ? 0.9 : 0.4} toneMapped={false} />
      </mesh>
      {positions.map((p, i) => (
        <PositionToken key={p.id} p={p} x={(i - (positions.length - 1) / 2) * 0.26} pickable={pickable} onPick={onPick} />
      ))}
    </group>
  );
}

export function Desk({
  theme,
  combat,
  pickingPosition,
  onLeverage,
  onPickPosition,
}: {
  theme: ActTheme;
  combat: CombatState | null;
  pickingPosition: boolean;
  onLeverage: (dir: "up" | "down") => void;
  onPickPosition: (id: number) => void;
}) {
  const lev = combat?.leverageIndex ?? 0;
  return (
    <group>
      <DeskBody theme={theme} />
      <Lamp theme={theme} />
      <Terminal theme={theme} leverageIndex={lev} />
      <Lever theme={theme} index={lev} locked={!combat || combat.leverageShiftedThisTurn} onShift={onLeverage} />
      <HypeBulbs hype={combat?.hype ?? 0} />
      <HedgeChips hedge={combat?.hedge ?? 0} />
      <CardPile count={combat?.drawPile.length ?? 0} position={[-0.72, DESK.top, 0.32]} label="DRAW" color="#2a2018" />
      <CardPile count={combat?.discard.length ?? 0} position={[0.62, DESK.top, 0.38]} label="DISC" color="#3a2a1a" />
      <Projector positions={combat?.positions ?? []} pickable={pickingPosition} onPick={onPickPosition} theme={theme} />
    </group>
  );
}
