import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import type { CombatState, EnemyState } from "@degen/engine";
import { enemyName, intentLabel } from "@/game/describe";
import type { Fx } from "@/game/useGame";

import { CHAR_SCALE, character, PART_NAMES, type Character, type PartName } from "./characters";
import { burst } from "./particles";

export type RigRefs = Partial<Record<PartName, THREE.Group | null>>;

/** A sculpted low-poly character: six meshes, each on its own joint. */
export function Rig({ ch, material, rig }: { ch: Character; material: THREE.Material; rig: React.RefObject<RigRefs> }) {
  return (
    <group>
      {PART_NAMES.map((name) => {
        const p = ch.parts[name];
        if (!p) return null;
        return (
          <group
            key={name}
            ref={(g) => {
              rig.current[name] = g;
            }}
            position={p.at}
            rotation={p.rest}
          >
            <mesh geometry={p.geometry} material={material} castShadow receiveShadow />
          </group>
        );
      })}
    </group>
  );
}

export function useRigMaterial() {
  const m = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.62, metalness: 0 }), []);
  useLayoutEffect(() => () => m.dispose(), [m]);
  return m;
}

const ease = (k: number) => k * k * (3 - 2 * k);

/**
 * Pose a rig for this frame. `atk` is seconds since the last attack (or large), `run` > 0 while
 * walking or fleeing. Shared by enemies and the lobby showcase.
 */
export function poseRig(rig: RigRefs, ch: Character, t: number, seed: number, o: { atk?: number; hurt?: number; run?: number; cheer?: number } = {}) {
  const atk = o.atk ?? 99;
  const run = o.run ?? 0;
  const set = (name: PartName, x: number, y: number, z: number) => {
    const g = rig[name];
    const p = ch.parts[name];
    if (!g || !p) return;
    g.rotation.set(p.rest.x + x, p.rest.y + y, p.rest.z + z);
  };
  const breathe = Math.sin(t * 1.8 + seed);
  // attack: wind up (0-0.22s), strike (0.22-0.36s), recover (0.36-0.8s)
  let swing = 0;
  if (atk < 0.22) swing = -ease(atk / 0.22) * 2.3;
  else if (atk < 0.36) swing = -2.3 + ease((atk - 0.22) / 0.14) * 3.1;
  else if (atk < 0.8) swing = 0.8 * (1 - ease((atk - 0.36) / 0.44));
  const stride = run > 0 ? Math.sin(t * 14) * 0.9 * run : 0;
  const hurt = o.hurt ?? 0;
  const cheer = o.cheer ?? 0;

  set("armL", breathe * 0.06 - stride - cheer * 2.6, 0, -0.05 - hurt * 0.5);
  set("armR", -breathe * 0.06 + stride + swing - cheer * 2.6, 0, 0.05 + hurt * 0.5);
  if (ch.gait === "walk") {
    set("legL", stride, 0, 0);
    set("legR", -stride, 0, 0);
  }
  set("head", Math.sin(t * 1.1 + seed) * 0.05 - hurt * 0.4 + (swing < -1 ? -0.15 : 0), Math.sin(t * 0.6 + seed) * 0.15, Math.sin(t * 1.3 + seed) * 0.06);
  const body = rig.body;
  const bp = ch.parts.body;
  if (body && bp) {
    body.rotation.set(-hurt * 0.25 + (swing < 0 ? swing * 0.06 : swing * 0.12), Math.sin(t * 0.5 + seed) * 0.05, 0);
    body.position.set(bp.at.x, bp.at.y + breathe * 0.008 + (ch.gait === "float" ? Math.sin(t * 1.6 + seed) * 0.03 : 0), bp.at.z);
  }
}

/** Which way is the player sitting? Enemies lunge toward +z. */
const CHEST = 0.62;

function EnemyFigure({
  e,
  x,
  combat,
  fx,
  pickable,
  onPick,
  relics,
}: {
  e: EnemyState;
  x: number;
  relics: readonly string[];
  combat: CombatState;
  fx: Fx[];
  pickable: boolean;
  onPick: (uid: number) => void;
}) {
  const root = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const rig = useRef<RigRefs>({});
  const material = useRigMaterial();
  const [hover, setHover] = useState(false);
  const ch = useMemo(() => character(e.defId), [e.defId]);
  const scale = CHAR_SCALE[e.defId] ?? 1;
  const seed = useMemo(() => e.uid * 1.7, [e.uid]);
  const seen = useRef(0);
  const shattered = useRef(false);

  const lastHit = [...fx].reverse().find((f) => f.kind === "enemyHit" && f.uid === e.uid) as Extract<Fx, { kind: "enemyHit" }> | undefined;
  const lastAtk = [...fx].reverse().find((f) => f.kind === "enemyAttack" && f.uid === e.uid);
  const down = fx.find((f) => f.kind === "enemyDown" && f.uid === e.uid) as Extract<Fx, { kind: "enemyDown" }> | undefined;
  const isDead = !e.alive;
  const fled = !!(down?.fled || e.fled);

  // Bursts for fresh hits and deaths.
  useEffect(() => {
    for (const f of fx) {
      if (f.id <= seen.current) continue;
      seen.current = f.id;
      if (f.kind === "enemyHit" && f.uid === e.uid) {
        const y = ch.top * scale * CHEST;
        burst({ at: [x, y, -1.2], colors: ch.debris, count: Math.min(26, 8 + f.amount), speed: 2.4, up: 1.4, size: 0.04, dir: [0, 0.2, 1], focus: 0.45 });
        burst({ at: [x, y, -1.05], colors: ["#fff6c0", "#ffd43b", "#ffffff"], count: 10 + Math.min(14, f.amount), speed: 3.2, up: 0.6, size: 0.025, life: 0.35, gravity: 2, glow: true });
      }
      if (f.kind === "enemyDown" && f.uid === e.uid && !f.fled && !shattered.current) {
        shattered.current = true;
        const h = ch.top * scale;
        for (let i = 0; i < 4; i++) {
          burst({ at: [x, h * (0.2 + i * 0.22), -1.4], colors: ch.debris, count: 28, speed: 2.2, up: 2.2, size: 0.06 * scale, life: 1.6, gravity: 9 });
        }
        burst({ at: [x, h * 0.5, -1.3], colors: ["#ffd43b", "#ffe98a", "#3ee08f"], count: 24, speed: 2.5, up: 2.5, size: 0.035, life: 1.2, glow: true });
      }
    }
  }, [fx, e.uid, ch, scale, x]);

  useFrame((state, dt) => {
    const g = root.current;
    if (!g) return;
    const t = state.clock.elapsedTime;
    const now = performance.now();
    const sinceHit = lastHit ? (now - lastHit.at) / 1000 : 99;
    const sinceAtk = lastAtk ? (now - lastAtk.at) / 1000 : 99;
    const recoil = sinceHit < 0.35 ? Math.sin((sinceHit / 0.35) * Math.PI) * 0.22 : 0;
    // lunge toward the player on the strike
    const lunge = sinceAtk < 0.22 ? -ease(sinceAtk / 0.22) * 0.12 : sinceAtk < 0.36 ? -0.12 + ease((sinceAtk - 0.22) / 0.14) * 0.62 : sinceAtk < 0.9 ? 0.5 * (1 - ease((sinceAtk - 0.36) / 0.54)) : 0;

    const hop = ch.gait === "hop" && !isDead ? Math.abs(Math.sin(t * 3 + seed)) * 0.06 : 0;
    g.position.x = THREE.MathUtils.damp(g.position.x, isDead && fled ? x + (x >= 0 ? 7 : -7) : x, isDead ? 1.4 : 6, dt);
    g.position.y = hop + (isDead && !fled ? THREE.MathUtils.damp(g.position.y, -0.4, 3, dt) : 0);
    g.position.z = -1.4 - recoil + lunge;
    // fleeing: turn tail
    const face = isDead && fled ? (x >= 0 ? -Math.PI / 2 : Math.PI / 2) : Math.sin(t * 0.7 + seed) * 0.12;
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, face, 6, dt);
    g.rotation.x = -recoil * 0.5;

    // shatter: the figure pops out of existence as its shards fly
    if (inner.current) {
      const goal = isDead && !fled ? 0.001 : scale;
      const s = THREE.MathUtils.damp(inner.current.scale.x, goal, isDead ? 14 : 10, dt);
      inner.current.scale.setScalar(s);
      inner.current.visible = s > 0.01;
    }

    poseRig(rig.current, ch, t, seed, { atk: sinceAtk, hurt: recoil * 2.5, run: isDead && fled ? 1 : 0 });

    const f = sinceHit < 0.25 ? 1 - sinceHit / 0.25 : 0;
    const hl = hover && pickable && e.alive ? 0.22 : 0;
    material.emissive.setRGB(f * 1.2 + hl, f * 0.2 + hl * 0.8, f * 0.1);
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

  // Tall bosses (hats, crowns) would push the name plate off screen; keep it in view.
  const headY = Math.min(ch.top * scale, 1.72);
  const pct = Math.max(0, e.hp / e.maxHp);
  const sinceHitMs = lastHit ? performance.now() - lastHit.at : 1e9;

  return (
    <group ref={root} position={[x, 0, -1.4]}>
      <group ref={inner} scale={scale} {...handlers}>
        <Rig ch={ch} material={material} rig={rig} />
        {/* generous invisible hit box so small characters are easy to tap on phones */}
        <mesh position={[0, ch.top / 2, 0]}>
          <boxGeometry args={[0.85, ch.top, 0.6]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      </group>
      {pickable && e.alive && (
        <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.5 * scale, 0.56 * scale, 32]} />
          <meshBasicMaterial color={hover ? "#ffe066" : "#b8962e"} toneMapped={false} />
        </mesh>
      )}
      {e.alive && (
        <Html position={[0, headY + 0.22, 0]} center zIndexRange={[20, 10]} style={{ pointerEvents: "none" }}>
          <div className={`plate ${pickable ? "plate-pick" : ""}`}>
            <div className="plate-intent">
              {intentLabel(combat, e, relics).map((p, i) => (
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
          <div className={`dmg ${lastHit.amount >= 15 ? "dmg-big" : ""}`}>-{lastHit.amount}</div>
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
  relics = [],
}: {
  relics?: readonly string[];
  combat: CombatState | null;
  fx: Fx[];
  pickable: boolean;
  onPick: (uid: number) => void;
}) {
  if (!combat) return null;
  const n = combat.enemies.length;
  const spread = n === 1 ? 0 : n === 2 ? 1.5 : n === 3 ? 1.25 : 1.05;
  return (
    <group>
      {combat.enemies.map((e, i) => (
        <EnemyFigure key={e.uid} e={e} relics={relics} x={(i - (n - 1) / 2) * spread} combat={combat} fx={fx} pickable={pickable} onPick={onPick} />
      ))}
    </group>
  );
}
