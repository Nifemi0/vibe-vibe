import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import type { ThreeElements } from "@react-three/fiber";
import { Sculpt } from "./facet";
import { useFacetMaterial } from "./lowpoly";

/**
 * A prop authored as a list of axis-aligned boxes in "voxel" units:
 * [x, y, z, width, height, depth, color]. (x, y, z) is the box's min corner.
 * Each box is cut as a chamfered, slightly irregular low-poly block, and the whole list is
 * merged into ONE flat-shaded mesh, so a prop is a single draw call.
 */
export type Box = [number, number, number, number, number, number, string];

export function Voxels({
  boxes,
  unit = 0.05,
  name,
  castShadow = true,
  receiveShadow = true,
  emissive,
  emissiveIntensity = 0,
  bevel = 0.18,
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
  /** Chamfer as a fraction of each box's smallest side. */
  bevel?: number;
} & Omit<ThreeElements["group"], "name">) {
  const material = useFacetMaterial({ name, emissive, emissiveIntensity });
  const geometry = useMemo(() => {
    const s = new Sculpt(boxes.length + 3);
    for (const [x, y, z, w, h, d, color] of boxes) {
      s.box([(x + w / 2) * unit, (y + h / 2) * unit, (z + d / 2) * unit], [w * unit, h * unit, d * unit], color, { bevel, jit: 0.03 });
    }
    return s.mesh(1);
  }, [boxes, unit, bevel]);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <group {...group}>
      <mesh geometry={geometry} material={material} castShadow={castShadow} receiveShadow={receiveShadow} />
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
