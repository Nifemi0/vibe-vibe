import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { ThreeElements } from "@react-three/fiber";

/**
 * A voxel model is a list of axis-aligned boxes in voxel units:
 * [x, y, z, width, height, depth, color]. (x, y, z) is the box's min corner.
 * Each list renders as ONE instanced mesh, so a whole character or prop is a single draw call.
 */
export type Box = [number, number, number, number, number, number, string];

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

export function Voxels({
  boxes,
  unit = 0.05,
  name,
  castShadow = true,
  receiveShadow = true,
  emissive,
  emissiveIntensity = 0,
  ...group
}: {
  boxes: Box[];
  unit?: number;
  /** Material name; enemies use "skin" so hits can flash it. */
  name?: string;
  castShadow?: boolean;
  receiveShadow?: boolean;
  emissive?: string;
  emissiveIntensity?: number;
} & Omit<ThreeElements["group"], "name">) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        name: name ?? "",
        roughness: 0.85,
        metalness: 0,
        emissive: new THREE.Color(emissive ?? "#000"),
        emissiveIntensity,
      }),
    [name, emissive, emissiveIntensity],
  );
  useLayoutEffect(() => () => material.dispose(), [material]);

  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    boxes.forEach(([x, y, z, w, h, d, color], i) => {
      o.position.set((x + w / 2) * unit, (y + h / 2) * unit, (z + d / 2) * unit);
      o.scale.set(w * unit, h * unit, d * unit);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, c.set(color));
    });
    m.count = boxes.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }, [boxes, unit]);

  return (
    <group {...group}>
      <instancedMesh
        key={boxes.length}
        ref={mesh}
        args={[UNIT_BOX, material, Math.max(1, boxes.length)]}
        castShadow={castShadow}
        receiveShadow={receiveShadow}
      />
    </group>
  );
}

/** Mirror a model across x = 0 (models are authored centered on x). */
export function mirrorX(boxes: Box[]): Box[] {
  return boxes.map(([x, y, z, w, h, d, c]) => [-x - w, y, z, w, h, d, c]);
}

/** Offset every box. */
export function shift(boxes: Box[], dx: number, dy: number, dz: number): Box[] {
  return boxes.map(([x, y, z, w, h, d, c]) => [x + dx, y + dy, z + dz, w, h, d, c]);
}

/** Lighten or darken a hex color, for cheap per-voxel shading variety. */
export function tint(hex: string, amount: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amount)));
  return `#${c.getHexString()}`;
}

/** Deterministic pseudo-random in [0, 1) from integers, for stable "noise" in models. */
export function hash(...n: number[]): number {
  let h = 2166136261;
  for (const v of n) {
    h ^= Math.floor(v * 1000) | 0;
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}
