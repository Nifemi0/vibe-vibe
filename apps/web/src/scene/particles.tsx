import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

/**
 * One pooled, instanced mesh of little faceted shards for every burst in the scene: hit chips, sparks,
 * shatter debris, coins. Anything can call `burst()`; the pool recycles the oldest shards.
 */
export interface Burst {
  at: [number, number, number];
  colors: string[];
  count: number;
  /** Initial speed in m/s. */
  speed?: number;
  /** Extra upward kick in m/s. */
  up?: number;
  /** Cube edge in metres. */
  size?: number;
  /** Lifetime in seconds. */
  life?: number;
  gravity?: number;
  /** Bias the spray toward the player (+z) or any direction. */
  dir?: [number, number, number];
  /** 0 = sphere, 1 = only along dir. */
  focus?: number;
  /** Glowy: ignores lighting. */
  glow?: boolean;
}

const queue: Burst[] = [];
export function burst(b: Burst) {
  queue.push(b);
}

const MAX = 900;

export function Particles({ max = MAX }: { max?: number }) {
  const solid = useRef<THREE.InstancedMesh>(null);
  const glow = useRef<THREE.InstancedMesh>(null);
  const state = useMemo(() => {
    const mk = () => ({
      pos: new Float32Array(max * 3),
      vel: new Float32Array(max * 3),
      rot: new Float32Array(max * 3),
      spin: new Float32Array(max * 3),
      age: new Float32Array(max).fill(1e9),
      life: new Float32Array(max).fill(1),
      size: new Float32Array(max),
      grav: new Float32Array(max),
      next: 0,
    });
    return { solid: mk(), glow: mk() };
  }, [max]);
  const o = useMemo(() => new THREE.Object3D(), []);
  const c = useMemo(() => new THREE.Color(), []);
  // faceted shards (an octahedron) to match the low-poly cast rather than voxel cubes
  const geo = useMemo(() => new THREE.OctahedronGeometry(0.7, 0), []);
  useLayoutEffect(() => () => geo.dispose(), [geo]);

  useLayoutEffect(() => {
    for (const m of [solid.current, glow.current]) {
      if (!m) continue;
      o.scale.setScalar(0);
      o.updateMatrix();
      for (let i = 0; i < max; i++) {
        m.setMatrixAt(i, o.matrix);
        m.setColorAt(i, c.set("#fff"));
      }
      m.instanceMatrix.needsUpdate = true;
    }
  }, [max, o, c]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20);
    while (queue.length) {
      const b = queue.shift()!;
      const pool = b.glow ? state.glow : state.solid;
      const mesh = b.glow ? glow.current : solid.current;
      if (!mesh) continue;
      const speed = b.speed ?? 2;
      const [dx, dy, dz] = b.dir ?? [0, 0, 0];
      const focus = b.focus ?? 0;
      for (let n = 0; n < b.count; n++) {
        const i = pool.next;
        pool.next = (pool.next + 1) % max;
        // random direction on a sphere, pulled toward `dir`
        const u = Math.random() * 2 - 1;
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(1 - u * u);
        let vx = r * Math.cos(a) * (1 - focus) + dx * focus;
        let vy = u * (1 - focus) + dy * focus;
        let vz = r * Math.sin(a) * (1 - focus) + dz * focus;
        const k = speed * (0.45 + Math.random() * 0.75);
        vx *= k;
        vy = vy * k + (b.up ?? 1);
        vz *= k;
        pool.pos.set([b.at[0] + (Math.random() - 0.5) * 0.12, b.at[1] + (Math.random() - 0.5) * 0.12, b.at[2] + (Math.random() - 0.5) * 0.12], i * 3);
        pool.vel.set([vx, vy, vz], i * 3);
        pool.rot.set([Math.random() * 6, Math.random() * 6, Math.random() * 6], i * 3);
        pool.spin.set([(Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14], i * 3);
        pool.age[i] = 0;
        pool.life[i] = (b.life ?? 0.9) * (0.7 + Math.random() * 0.6);
        pool.size[i] = (b.size ?? 0.045) * (0.6 + Math.random() * 0.7);
        pool.grav[i] = b.gravity ?? 9;
        mesh.setColorAt(i, c.set(b.colors[Math.floor(Math.random() * b.colors.length)] ?? "#fff"));
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    for (const [pool, mesh] of [
      [state.solid, solid.current],
      [state.glow, glow.current],
    ] as const) {
      if (!mesh) continue;
      let any = false;
      for (let i = 0; i < max; i++) {
        if (pool.age[i]! > pool.life[i]!) {
          if (pool.age[i]! < 1e8) {
            // retire once
            pool.age[i] = 1e9;
            o.scale.setScalar(0);
            o.updateMatrix();
            mesh.setMatrixAt(i, o.matrix);
            any = true;
          }
          continue;
        }
        any = true;
        pool.age[i]! += dt;
        const j = i * 3;
        pool.vel[j + 1]! -= pool.grav[i]! * dt;
        pool.pos[j]! += pool.vel[j]! * dt;
        pool.pos[j + 1]! += pool.vel[j + 1]! * dt;
        pool.pos[j + 2]! += pool.vel[j + 2]! * dt;
        // bounce off the floor and the desk top
        if (pool.pos[j + 1]! < 0.02 && pool.vel[j + 1]! < 0) {
          pool.pos[j + 1] = 0.02;
          pool.vel[j + 1]! *= -0.35;
          pool.vel[j]! *= 0.6;
          pool.vel[j + 2]! *= 0.6;
        }
        for (let a = 0; a < 3; a++) pool.rot[j + a]! += pool.spin[j + a]! * dt;
        const k = pool.age[i]! / pool.life[i]!;
        const s = pool.size[i]! * (k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25);
        o.position.set(pool.pos[j]!, pool.pos[j + 1]!, pool.pos[j + 2]!);
        o.rotation.set(pool.rot[j]!, pool.rot[j + 1]!, pool.rot[j + 2]!);
        o.scale.setScalar(Math.max(0, s));
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
      }
      if (any) mesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <>
      <instancedMesh ref={solid} args={[geo, undefined, max]} frustumCulled={false} castShadow={false}>
        <meshStandardMaterial roughness={0.6} flatShading />
      </instancedMesh>
      <instancedMesh ref={glow} args={[geo, undefined, max]} frustumCulled={false}>
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </>
  );
}
