import * as THREE from "three";

/**
 * A tiny voxel sculpting kit. Characters are carved on an integer grid with a few primitives
 * (rounded boxes, ellipsoids, cylinders), then meshed into ONE BufferGeometry per body part
 * with only the visible faces, per-vertex ambient occlusion and slight per-voxel colour jitter.
 * That gives the chunky, hand-made look of a MagicaVoxel model without shipping any model files.
 */

export type Paint = string | ((x: number, y: number, z: number) => string | null);

const OFF = 128;
const key = (x: number, y: number, z: number) => ((x + OFF) << 16) | ((y + OFF) << 8) | (z + OFF);
const unkey = (k: number): [number, number, number] => [(k >> 16) - OFF, ((k >> 8) & 0xff) - OFF, (k & 0xff) - OFF];

export class Grid {
  readonly cells = new Map<number, string>();

  set(x: number, y: number, z: number, c: string | null) {
    if (c === null) this.cells.delete(key(x, y, z));
    else this.cells.set(key(x, y, z), c);
    return this;
  }
  get(x: number, y: number, z: number) {
    return this.cells.get(key(x, y, z));
  }
  has(x: number, y: number, z: number) {
    return this.cells.has(key(x, y, z));
  }

  /** Fill [x0, x0+w) × [y0, y0+h) × [z0, z0+d). `bevel` trims edges and corners for a softer silhouette. */
  box(x0: number, y0: number, z0: number, w: number, h: number, d: number, paint: Paint, bevel = 0) {
    [x0, y0, z0] = [Math.floor(x0), Math.floor(y0), Math.floor(z0)];
    [w, h, d] = [Math.round(w), Math.round(h), Math.round(d)];
    for (let x = x0; x < x0 + w; x++)
      for (let y = y0; y < y0 + h; y++)
        for (let z = z0; z < z0 + d; z++) {
          if (bevel) {
            const ex = Math.min(x - x0, x0 + w - 1 - x) < bevel ? 1 : 0;
            const ey = Math.min(y - y0, y0 + h - 1 - y) < bevel ? 1 : 0;
            const ez = Math.min(z - z0, z0 + d - 1 - z) < bevel ? 1 : 0;
            if (ex + ey + ez >= 2) continue;
          }
          this.put(x, y, z, paint);
        }
    return this;
  }

  /** Ellipsoid centred on (cx, cy, cz) with radii (rx, ry, rz). Half-voxel centres allowed. */
  ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, paint: Paint) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++)
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
        for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++) {
          const dx = (x + 0.5 - cx) / rx;
          const dy = (y + 0.5 - cy) / ry;
          const dz = (z + 0.5 - cz) / rz;
          if (dx * dx + dy * dy + dz * dz <= 1) this.put(x, y, z, paint);
        }
    return this;
  }

  /** Vertical cylinder (elliptical section) from y0 for h voxels. */
  cylinder(cx: number, y0: number, cz: number, rx: number, h: number, rz: number, paint: Paint) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++)
      for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++) {
        const dx = (x + 0.5 - cx) / rx;
        const dz = (z + 0.5 - cz) / rz;
        if (dx * dx + dz * dz > 1) continue;
        for (let y = y0; y < y0 + h; y++) this.put(x, y, z, paint);
      }
    return this;
  }

  /** Recolour voxels that already exist inside a box (decals, stripes, faces). */
  paint(x0: number, y0: number, z0: number, w: number, h: number, d: number, paint: Paint) {
    [x0, y0, z0] = [Math.floor(x0), Math.floor(y0), Math.floor(z0)];
    for (let x = x0; x < x0 + w; x++)
      for (let y = y0; y < y0 + h; y++)
        for (let z = z0; z < z0 + d; z++) if (this.has(x, y, z)) this.put(x, y, z, paint);
    return this;
  }

  /** Recolour the front-most voxel of each column in the rectangle (draw on a face). */
  front(x0: number, y0: number, w: number, h: number, paint: Paint, depth = 1) {
    for (let x = x0; x < x0 + w; x++)
      for (let y = y0; y < y0 + h; y++) {
        let zMax = -Infinity;
        for (let z = 100; z > -100; z--)
          if (this.has(x, y, z)) {
            zMax = z;
            break;
          }
        if (zMax === -Infinity) continue;
        for (let i = 0; i < depth; i++) if (this.has(x, y, zMax - i)) this.put(x, y, zMax - i, paint);
      }
    return this;
  }

  /** Remove voxels in a box. */
  carve(x0: number, y0: number, z0: number, w: number, h: number, d: number) {
    [x0, y0, z0] = [Math.floor(x0), Math.floor(y0), Math.floor(z0)];
    for (let x = x0; x < x0 + w; x++) for (let y = y0; y < y0 + h; y++) for (let z = z0; z < z0 + d; z++) this.set(x, y, z, null);
    return this;
  }

  /** Copy every voxel with x < 0 onto x >= 0, mirrored (author one side, get both). */
  mirror() {
    for (const [k, c] of [...this.cells]) {
      const [x, y, z] = unkey(k);
      if (x < 0) this.set(-x - 1, y, z, c);
    }
    return this;
  }

  get size() {
    return this.cells.size;
  }

  private put(x: number, y: number, z: number, paint: Paint) {
    const c = typeof paint === "function" ? paint(x, y, z) : paint;
    if (c) this.cells.set(key(x, y, z), c);
  }

  forEach(fn: (x: number, y: number, z: number, c: string) => void) {
    for (const [k, c] of this.cells) {
      const [x, y, z] = unkey(k);
      fn(x, y, z, c);
    }
  }
}

// Each face: normal, the two in-plane axes (u, v) and the 4 corners as (du, dv).
const FACES: { n: [number, number, number]; u: [number, number, number]; v: [number, number, number]; shade: number }[] = [
  { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1], shade: 0.9 },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], shade: 0.9 },
  { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0], shade: 1.0 },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], shade: 0.7 },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], shade: 0.95 },
  { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0], shade: 0.85 },
];

function jitter(x: number, y: number, z: number) {
  let h = Math.imul(x * 73856093 ^ y * 19349663 ^ z * 83492791, 2654435761) >>> 0;
  h ^= h >>> 13;
  return ((h % 1000) / 1000 - 0.5) * 0.07;
}

const tmp = new THREE.Color();

/**
 * Mesh a grid into a geometry, shifted so `pivot` (in voxels) sits at the origin.
 * Only faces between a voxel and empty space are emitted; each corner gets classic voxel AO.
 */
export function meshGrid(grid: Grid, unit: number, pivot: [number, number, number] = [0, 0, 0]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const colorCache = new Map<string, THREE.Color>();
  const [px, py, pz] = pivot;

  grid.forEach((x, y, z, c) => {
    let base = colorCache.get(c);
    if (!base) colorCache.set(c, (base = new THREE.Color(c)));
    const j = jitter(x, y, z);
    for (const f of FACES) {
      const [nx, ny, nz] = f.n;
      if (grid.has(x + nx, y + ny, z + nz)) continue;
      // Corner of the face at the max side of the normal axis.
      const ox = x + (nx > 0 ? 1 : 0);
      const oy = y + (ny > 0 ? 1 : 0);
      const oz = z + (nz > 0 ? 1 : 0);
      const ao: number[] = [];
      const start = pos.length / 3;
      for (const [du, dv] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ] as const) {
        const vx = ox + f.u[0] * du + f.v[0] * dv;
        const vy = oy + f.u[1] * du + f.v[1] * dv;
        const vz = oz + f.u[2] * du + f.v[2] * dv;
        pos.push((vx - px) * unit, (vy - py) * unit, (vz - pz) * unit);
        nor.push(nx, ny, nz);
        // AO: look at the 3 voxels touching this corner in front of the face.
        const su = du ? 1 : -1;
        const sv = dv ? 1 : -1;
        const ax = x + nx, ay = y + ny, az = z + nz;
        const s1 = grid.has(ax + f.u[0] * su, ay + f.u[1] * su, az + f.u[2] * su) ? 1 : 0;
        const s2 = grid.has(ax + f.v[0] * sv, ay + f.v[1] * sv, az + f.v[2] * sv) ? 1 : 0;
        const cc = grid.has(ax + f.u[0] * su + f.v[0] * sv, ay + f.u[1] * su + f.v[1] * sv, az + f.u[2] * su + f.v[2] * sv) ? 1 : 0;
        const occ = s1 && s2 ? 3 : s1 + s2 + cc;
        ao.push(occ);
        const k = (1 - occ * 0.14) * f.shade * (1 + j);
        tmp.copy(base).multiplyScalar(k);
        col.push(tmp.r, tmp.g, tmp.b);
      }
      // Flip the quad's diagonal so AO interpolates without a crease.
      if (ao[0]! + ao[2]! > ao[1]! + ao[3]!) idx.push(start + 1, start + 2, start + 3, start + 1, start + 3, start);
      else idx.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }
  });

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** Sample voxel colours from a grid, for debris when a model shatters. */
export function sampleColors(grid: Grid, n: number): string[] {
  const all: string[] = [];
  grid.forEach((_x, _y, _z, c) => all.push(c));
  if (all.length === 0) return ["#888"];
  const out: string[] = [];
  const step = Math.max(1, Math.floor(all.length / n));
  for (let i = 0; i < all.length && out.length < n; i += step) out.push(all[i]!);
  return out;
}
