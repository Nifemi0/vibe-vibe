import { useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import type { CombatState, EnemyState } from "@degen/engine";
import { enemyName, intentLabel } from "@/game/describe";
import type { Fx } from "@/game/useGame";

/**
 * Greybox stand-ins built from primitives. Each enemy gets a readable silhouette so the
 * fight is legible before real low-poly models land. Swap `Silhouette` for GLTF models later.
 */
const GREY = "#8d8a85";

function Silhouette({ defId }: { defId: string }) {
  const mat = <meshStandardMaterial name="skin" color={GREY} roughness={0.85} flatShading />;
  const dark = <meshStandardMaterial color="#3d3a36" roughness={0.9} flatShading />;
  switch (defId) {
    case "bear_cub":
    case "great_bear":
      return (
        <group>
          <mesh position={[0, 0.55, 0]} castShadow>
            <boxGeometry args={[0.75, 0.85, 0.5]} />
            {mat}
          </mesh>
          <mesh position={[0, 1.18, 0.02]} castShadow>
            <icosahedronGeometry args={[0.3, 0]} />
            {mat}
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.2, 1.45, 0]} castShadow>
              <icosahedronGeometry args={[0.09, 0]} />
              {dark}
            </mesh>
          ))}
          <mesh position={[0, 1.12, 0.28]}>
            <boxGeometry args={[0.16, 0.1, 0.1]} />
            {dark}
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={`a${s}`} position={[s * 0.48, 0.65, 0.12]} rotation={[0.6, 0, s * 0.3]} castShadow>
              <boxGeometry args={[0.18, 0.6, 0.18]} />
              {mat}
            </mesh>
          ))}
        </group>
      );
    case "paper_hands":
      return (
        <group>
          <mesh position={[0, 0.7, 0]} castShadow>
            <cylinderGeometry args={[0.16, 0.22, 1.1, 6]} />
            {mat}
          </mesh>
          <mesh position={[0, 1.42, 0]} castShadow>
            <boxGeometry args={[0.28, 0.3, 0.26]} />
            {mat}
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.36, 1.0, 0.15]} rotation={[0, 0, s * 0.5]}>
              <planeGeometry args={[0.28, 0.36]} />
              <meshStandardMaterial color="#e9e4d8" side={THREE.DoubleSide} roughness={1} />
            </mesh>
          ))}
        </group>
      );
    case "panic_seller":
      return (
        <group rotation={[0.25, 0, 0]}>
          <mesh position={[0, 0.65, 0]} castShadow>
            <capsuleGeometry args={[0.3, 0.6, 3, 6]} />
            {mat}
          </mesh>
          <mesh position={[0, 1.3, 0.12]} castShadow>
            <icosahedronGeometry args={[0.22, 0]} />
            {mat}
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.25, 1.45, 0.12]} rotation={[0, 0, s * 0.8]}>
              <boxGeometry args={[0.08, 0.35, 0.08]} />
              {mat}
            </mesh>
          ))}
        </group>
      );
    case "fud_spreader":
      return (
        <group>
          <mesh position={[0, 0.6, 0]} castShadow>
            <coneGeometry args={[0.38, 1.2, 6]} />
            {mat}
          </mesh>
          <mesh position={[0, 1.3, 0]} castShadow>
            <icosahedronGeometry args={[0.2, 0]} />
            {mat}
          </mesh>
          <mesh position={[0.2, 1.3, 0.3]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <coneGeometry args={[0.14, 0.4, 8, 1, true]} />
            {dark}
          </mesh>
        </group>
      );
    case "leverage_shark":
      return (
        <group>
          <mesh position={[0, 0.9, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <capsuleGeometry args={[0.32, 0.9, 3, 8]} />
            {mat}
          </mesh>
          <mesh position={[0, 1.35, 0]} castShadow>
            <coneGeometry args={[0.18, 0.45, 4]} />
            {dark}
          </mesh>
          <mesh position={[0.62, 0.8, 0.22]}>
            <boxGeometry args={[0.25, 0.06, 0.06]} />
            <meshStandardMaterial color="#f5f5f5" />
          </mesh>
          <mesh position={[0, 0.25, 0]}>
            <cylinderGeometry args={[0.05, 0.05, 0.5, 6]} />
            {dark}
          </mesh>
        </group>
      );
    case "bull_trap":
      return (
        <group>
          <mesh position={[0, 0.6, 0]} castShadow>
            <boxGeometry args={[0.95, 0.9, 0.7]} />
            {mat}
          </mesh>
          <mesh position={[0, 1.25, 0.05]} castShadow>
            <boxGeometry args={[0.5, 0.42, 0.46]} />
            {mat}
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.38, 1.45, 0.05]} rotation={[0, 0, s * -0.9]} castShadow>
              <coneGeometry args={[0.06, 0.4, 6]} />
              <meshStandardMaterial color="#d8d0bc" flatShading />
            </mesh>
          ))}
        </group>
      );
    default:
      return (
        <mesh position={[0, 0.8, 0]} castShadow>
          <capsuleGeometry args={[0.3, 1, 3, 8]} />
          {mat}
        </mesh>
      );
  }
}

const SCALE: Record<string, number> = { great_bear: 1.75, bull_trap: 1.2, leverage_shark: 1.15 };

function EnemyFigure({
  e,
  x,
  combat,
  fx,
  pickable,
  onPick,
}: {
  e: EnemyState;
  x: number;
  combat: CombatState;
  fx: Fx[];
  pickable: boolean;
  onPick: (uid: number) => void;
}) {
  const root = useRef<THREE.Group>(null);
  const skins = useRef<THREE.MeshStandardMaterial[] | null>(null);
  const [hover, setHover] = useState(false);
  const scale = SCALE[e.defId] ?? 1;
  const seed = useMemo(() => e.uid * 1.7, [e.uid]);

  const lastHit = [...fx].reverse().find((f) => f.kind === "enemyHit" && f.uid === e.uid) as Extract<Fx, { kind: "enemyHit" }> | undefined;
  const down = fx.find((f) => f.kind === "enemyDown" && f.uid === e.uid) as Extract<Fx, { kind: "enemyDown" }> | undefined;
  const isDead = !e.alive;

  useFrame((state, dt) => {
    const g = root.current;
    if (!g) return;
    const t = state.clock.elapsedTime;
    const now = performance.now();
    const sinceHit = lastHit ? (now - lastHit.at) / 1000 : 99;
    const recoil = sinceHit < 0.35 ? Math.sin((sinceHit / 0.35) * Math.PI) * 0.25 : 0;
    const fled = down?.fled || e.fled;
    // breathe / loom
    const targetY = isDead ? (fled ? 0 : -2.2 * scale) : Math.sin(t * 1.4 + seed) * 0.03;
    const targetX = isDead && fled ? x + (x >= 0 ? 6 : -6) : x;
    g.position.y = THREE.MathUtils.damp(g.position.y, targetY, isDead ? 2.2 : 8, dt);
    g.position.x = THREE.MathUtils.damp(g.position.x, targetX, isDead ? 1.5 : 6, dt);
    g.position.z = -1.4 - recoil;
    g.rotation.x = -recoil * 0.6 + (isDead && !fled ? 0.5 : 0);
    g.rotation.y = Math.sin(t * 0.7 + seed) * 0.12;
    if (!skins.current) {
      const found: THREE.MeshStandardMaterial[] = [];
      g.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m && m.name === "skin") found.push(m);
      });
      skins.current = found;
    }
    const f = sinceHit < 0.25 ? 1 - sinceHit / 0.25 : 0;
    const hl = hover && pickable && e.alive ? 0.22 : 0;
    for (const m of skins.current) m.emissive.setRGB(f * 1.2 + hl, f * 0.15 + hl * 0.8, f * 0.1);
  });

  const handlers = {
    onClick: (ev: ThreeEvent<MouseEvent>) => {
      ev.stopPropagation();
      if (pickable && e.alive) onPick(e.uid);
    },
    onPointerOver: (ev: ThreeEvent<PointerEvent>) => {
      ev.stopPropagation();
      setHover(true);
      if (pickable && e.alive) document.body.style.cursor = "crosshair";
    },
    onPointerOut: () => {
      setHover(false);
      document.body.style.cursor = "";
    },
  };

  const headY = 1.75 * scale;
  const pct = Math.max(0, e.hp / e.maxHp);
  const sinceHitMs = lastHit ? performance.now() - lastHit.at : 1e9;

  return (
    <group ref={root} position={[x, 0, -1.4]}>
      <group scale={scale} {...handlers}>
        <Silhouette defId={e.defId} />
      </group>
      {pickable && e.alive && (
        <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.5 * scale, 0.56 * scale, 32]} />
          <meshBasicMaterial color={hover ? "#ffe066" : "#b8962e"} toneMapped={false} />
        </mesh>
      )}
      {e.alive && (
        <Html position={[0, headY + 0.1, 0]} center zIndexRange={[20, 10]} style={{ pointerEvents: "none" }}>
          <div className={`plate ${pickable ? "plate-pick" : ""}`}>
            <div className="plate-intent">
              {intentLabel(combat, e).map((p, i) => (
                <span key={i} className={p.danger ? "intent danger" : "intent"} title={p.text}>
                  {p.icon} {p.text}
                </span>
              ))}
            </div>
            <div className="plate-name">{enemyName(e)}</div>
            <div className="hpbar">
              <div className="hpfill" style={{ width: `${pct * 100}%` }} />
              {e.block > 0 && <span className="hpblock">🛡{e.block}</span>}
              <span className="hptext">
                {e.hp}/{e.maxHp}
              </span>
            </div>
          </div>
        </Html>
      )}
      {lastHit && sinceHitMs < 1100 && (
        <Html key={lastHit.id} position={[0.3, headY - 0.3, 0.3]} center zIndexRange={[30, 20]} style={{ pointerEvents: "none" }}>
          <div className="dmg">-{lastHit.amount}</div>
        </Html>
      )}
    </group>
  );
}

export function Enemies({
  combat,
  fx,
  pickable,
  onPick,
}: {
  combat: CombatState | null;
  fx: Fx[];
  pickable: boolean;
  onPick: (uid: number) => void;
}) {
  if (!combat) return null;
  const n = combat.enemies.length;
  const spread = n === 1 ? 0 : n === 2 ? 1.5 : 1.25;
  return (
    <group>
      {combat.enemies.map((e, i) => (
        <EnemyFigure key={e.uid} e={e} x={(i - (n - 1) / 2) * spread} combat={combat} fx={fx} pickable={pickable} onPick={onPick} />
      ))}
    </group>
  );
}
