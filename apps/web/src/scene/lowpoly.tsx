import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import type { ThreeElements } from "@react-three/fiber";
import { Sculpt } from "./facet";

/** Shared flat-shaded, vertex-coloured material for low-poly props. */
export function useFacetMaterial(o: { emissive?: string; emissiveIntensity?: number; name?: string; roughness?: number } = {}) {
  const m = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        name: o.name ?? "",
        vertexColors: true,
        flatShading: true,
        roughness: o.roughness ?? 0.7,
        metalness: 0,
        emissive: new THREE.Color(o.emissive ?? "#000"),
        emissiveIntensity: o.emissiveIntensity ?? 0,
      }),
    [o.name, o.emissive, o.emissiveIntensity, o.roughness],
  );
  useLayoutEffect(() => () => m.dispose(), [m]);
  return m;
}

/**
 * A low-poly model sculpted in code. `build` gets a fresh Sculpt (units are metres here) and
 * runs once per `deps` change; the result is one mesh, one draw call.
 */
export function Facets({
  build,
  deps,
  seed = 7,
  castShadow = true,
  receiveShadow = true,
  emissive,
  emissiveIntensity,
  roughness,
  ...group
}: {
  build: (s: Sculpt) => void;
  deps: unknown[];
  seed?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  emissive?: string;
  emissiveIntensity?: number;
  roughness?: number;
} & ThreeElements["group"]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const geometry = useMemo(() => {
    const s = new Sculpt(seed);
    build(s);
    return s.mesh(1);
  }, deps);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  const material = useFacetMaterial({ emissive, emissiveIntensity, roughness });
  return (
    <group {...group}>
      <mesh geometry={geometry} material={material} castShadow={castShadow} receiveShadow={receiveShadow} />
    </group>
  );
}
