import { useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import type { CombatState, EnemyState } from "@degen/engine";
import { enemyName, intentLabel } from "@/game/describe";
import type { Fx } from "@/game/useGame";

import { Voxels } from "./voxel";
import { MODEL_SCALE, modelFor, VOX, type Model } from "./models";

/** A voxel character: body plus a head on its own pivot so it can bob and flinch. */
export function Figure({ model, headRef }: { model: Model; headRef?: React.RefObject<THREE.Group | null> }) {
  return (
    <group>
      <Voxels boxes={model.body} unit={VOX} name="skin" />
      <group ref={headRef} position={[0, model.neck * VOX, 0]}>
        <Voxels boxes={model.head} unit={VOX} name="skin" />
      </group>
    </group>
  );
}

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
  const head = useRef<THREE.Group>(null);
  const model = useMemo(() => modelFor(e.defId), [e.defId]);
  const scale = MODEL_SCALE[e.defId] ?? 1;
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
    if (head.current) {
      head.current.rotation.z = Math.sin(t * 1.1 + seed) * 0.06;
      head.current.rotation.x = -recoil * 1.2 + (hover && pickable ? -0.15 : 0);
      head.current.position.y = model.neck * VOX + Math.max(0, Math.sin(t * 2.2 + seed)) * 0.015;
    }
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

  const headY = model.top * VOX * scale;
  const pct = Math.max(0, e.hp / e.maxHp);
  const sinceHitMs = lastHit ? performance.now() - lastHit.at : 1e9;

  return (
    <group ref={root} position={[x, 0, -1.4]}>
      <group scale={scale} {...handlers}>
        <Figure model={model} headRef={head} />
      </group>
      {pickable && e.alive && (
        <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.5 * scale, 0.56 * scale, 32]} />
          <meshBasicMaterial color={hover ? "#ffe066" : "#b8962e"} toneMapped={false} />
        </mesh>
      )}
      {e.alive && (
        <Html position={[0, headY + 0.28, 0]} center zIndexRange={[20, 10]} style={{ pointerEvents: "none" }}>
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
