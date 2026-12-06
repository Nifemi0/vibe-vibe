import * as THREE from "three";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";

/**
 * A tiny low-poly sculpting kit: the same hand-cut, faceted look as the Blender hero renders.
 * Every primitive is the convex hull of a handful of jittered points, so shapes come out chunky
 * and a little irregular. Parts are meshed into ONE flat-shaded BufferGeometry each, with a
 * slight per-facet brightness wobble baked into the vertex colours. No model files ship.
 *
 * Units are the old voxel units (UNIT metres each): x centred, y up from the floor, +z faces the player.
 */

export type V3 = [number, number, number];

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const colorCache = new Map<string, THREE.Color>();
function col(hex: string) {
  let c = colorCache.get(hex);
  if (!c) {
    c = new THREE.Color(hex);
    colorCache.set(hex, c);
  }
  return c;
}

interface Opts {
  rot?: V3;
  /** Jitter as a fraction of the smallest radius. */
  jit?: number;
}

export class Sculpt {
  private pos: number[] = [];
  private cols: number[] = [];
  readonly used: string[] = [];
  private rnd: () => number;

  constructor(seed = 1) {
    this.rnd = mulberry(seed);
  }

  private place(pts: THREE.Vector3[], c: V3, rot?: V3) {
    const q = rot ? new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])) : null;
    for (const p of pts) {
      if (q) p.applyQuaternion(q);
      p.add(new THREE.Vector3(c[0], c[1], c[2]));
    }
    return pts;
  }

  private jitter(pts: THREE.Vector3[], amt: number) {
    if (amt <= 0) return pts;
    for (const p of pts) p.add(new THREE.Vector3((this.rnd() - 0.5) * 2 * amt, (this.rnd() - 0.5) * 2 * amt, (this.rnd() - 0.5) * 2 * amt));
    return pts;
  }

  /** Add the convex hull of some points. */
  hull(pts: THREE.Vector3[], color: string) {
    if (pts.length < 4) return this;
    const g = new ConvexGeometry(pts);
    const p = g.getAttribute("position") as THREE.BufferAttribute;
    const c = col(color);
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.cols.push(c.r, c.g, c.b);
    }
    g.dispose();
    if (!this.used.includes(color)) this.used.push(color);
    return this;
  }

  /** Faceted ellipsoid. */
  ball(c: V3, r: V3 | number, color: string, o: Opts & { seg?: number; ring?: number } = {}) {
    const [rx, ry, rz] = typeof r === "number" ? [r, r, r] : r;
    const seg = o.seg ?? 8;
    const ring = o.ring ?? 6;
    const pts: THREE.Vector3[] = [new THREE.Vector3(0, ry, 0), new THREE.Vector3(0, -ry, 0)];
    for (let i = 1; i < ring; i++) {
      const v = (i / ring) * Math.PI;
      for (let j = 0; j < seg; j++) {
        const u = (j / seg) * Math.PI * 2 + (i % 2 ? Math.PI / seg : 0);
        pts.push(new THREE.Vector3(Math.sin(v) * Math.cos(u) * rx, Math.cos(v) * ry, Math.sin(v) * Math.sin(u) * rz));
      }
    }
    this.jitter(pts, Math.min(rx, ry, rz) * (o.jit ?? 0.08));
    return this.hull(this.place(pts, c, o.rot), color);
  }

  /** Tapered faceted pill from a to b (radii r1 at a, r2 at b). `flat` squashes the depth (z) of the cross-section. */
  limb(a: V3, b: V3, r1: number, r2: number, color: string, o: { seg?: number; flat?: number; jit?: number } = {}) {
    const A = new THREE.Vector3(...a);
    const B = new THREE.Vector3(...b);
    const d = B.clone().sub(A);
    const len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    const seg = o.seg ?? 7;
    const flat = o.flat ?? 1;
    const pts: THREE.Vector3[] = [];
    const cap = (r: number, y: number, dir: number) => {
      pts.push(new THREE.Vector3(0, y + dir * r * 0.9, 0));
      for (const [k, s] of [[0, 1], [0.55, 0.8]] as const) {
        for (let j = 0; j < seg; j++) {
          const u = (j / seg) * Math.PI * 2 + (k ? Math.PI / seg : 0);
          pts.push(new THREE.Vector3(Math.cos(u) * r * s, y + dir * r * k, Math.sin(u) * r * s * flat));
        }
      }
    };
    cap(r1, 0, -1);
    cap(r2, len, 1);
    this.jitter(pts, Math.min(r1, r2) * (o.jit ?? 0.06));
    for (const p of pts) p.applyQuaternion(q).add(A);
    return this.hull(pts, color);
  }

  /** Box centred on c with chamfered edges. */
  box(c: V3, size: V3, color: string, o: Opts & { bevel?: number } = {}) {
    const [w, h, d] = size.map((s) => s / 2) as V3;
    const b = Math.min(w, h, d) * 2 * (o.bevel ?? 0.22);
    const pts: THREE.Vector3[] = [];
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          if (b <= 0) {
            pts.push(new THREE.Vector3(sx * w, sy * h, sz * d));
            continue;
          }
          pts.push(new THREE.Vector3(sx * (w - b), sy * h, sz * (d - b)));
          pts.push(new THREE.Vector3(sx * w, sy * (h - b), sz * (d - b)));
          pts.push(new THREE.Vector3(sx * (w - b), sy * (h - b), sz * d));
        }
    this.jitter(pts, Math.min(w, h, d) * (o.jit ?? 0.04));
    return this.hull(this.place(pts, c, o.rot), color);
  }

  /** n-sided prism (or frustum / cone with r2) along y, centred on c. */
  prism(c: V3, r: number, h: number, sides: number, color: string, o: Opts & { r2?: number; rz?: number } = {}) {
    const r2 = o.r2 ?? r;
    const zs = o.rz ?? 1;
    const pts: THREE.Vector3[] = [];
    for (let j = 0; j < sides; j++) {
      const u = (j / sides) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(u) * r, -h / 2, Math.sin(u) * r * zs));
      pts.push(r2 > 0.001 ? new THREE.Vector3(Math.cos(u) * r2, h / 2, Math.sin(u) * r2 * zs) : new THREE.Vector3(0, h / 2, 0));
    }
    this.jitter(pts, Math.min(r, h) * (o.jit ?? 0.03));
    return this.hull(this.place(pts, c, o.rot), color);
  }

  /** A tube through points, tapering from r to r*tip, built from hulls between rings. */
  tube(points: V3[], r: number, tip: number, color: string, o: { sides?: number; closed?: boolean; jit?: number } = {}) {
    const sides = o.sides ?? 5;
    const P = points.map((p) => new THREE.Vector3(...p));
    const rings: THREE.Vector3[][] = [];
    const n = P.length;
    for (let i = 0; i < n; i++) {
      const prev = P[o.closed ? (i - 1 + n) % n : Math.max(0, i - 1)]!;
      const next = P[o.closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
      const t = next.clone().sub(prev).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), t);
      const rr = r * (1 + ((tip - 1) * i) / Math.max(1, n - 1));
      const ring: THREE.Vector3[] = [];
      for (let j = 0; j < sides; j++) {
        const u = (j / sides) * Math.PI * 2;
        ring.push(new THREE.Vector3(Math.cos(u) * rr, 0, Math.sin(u) * rr).applyQuaternion(q).add(P[i]!));
      }
      rings.push(this.jitter(ring, rr * (o.jit ?? 0.05)));
    }
    const segs = o.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) this.hull([...rings[i]!, ...rings[(i + 1) % n]!], color);
    return this;
  }

  /** Convex hull through horizontal elliptical rings: torsos, jars, barrels. */
  loft(c: V3, rings: { y: number; rx: number; rz: number }[], color: string, o: { seg?: number; jit?: number } = {}) {
    const seg = o.seg ?? 9;
    const pts: THREE.Vector3[] = [];
    rings.forEach((r, i) => {
      for (let j = 0; j < seg; j++) {
        const u = (j / seg) * Math.PI * 2 + (i % 2 ? Math.PI / seg : 0);
        pts.push(new THREE.Vector3(c[0] + Math.cos(u) * r.rx, c[1] + r.y, c[2] + Math.sin(u) * r.rz));
      }
    });
    this.jitter(pts, Math.min(...rings.map((r) => Math.min(r.rx, r.rz))) * (o.jit ?? 0.05));
    return this.hull(pts, color);
  }

  /** A faceted ring lying in the xz plane (rotate it with `rot`). */
  torus(c: V3, R: number, r: number, color: string, o: Opts & { seg?: number; sides?: number } = {}) {
    const seg = o.seg ?? 8;
    const q = o.rot ? new THREE.Quaternion().setFromEuler(new THREE.Euler(...o.rot)) : new THREE.Quaternion();
    const pts: V3[] = [];
    for (let j = 0; j < seg; j++) {
      const u = (j / seg) * Math.PI * 2;
      const v = new THREE.Vector3(Math.cos(u) * R, 0, Math.sin(u) * R).applyQuaternion(q);
      pts.push([v.x + c[0], v.y + c[1], v.z + c[2]]);
    }
    return this.tube(pts, r, 1, color, { sides: o.sides ?? 4, closed: true, jit: 0.02 });
  }

  /** A flat slab from a 2D outline (in the xy plane, extruded along z), e.g. arrows and signs. */
  slab(c: V3, outline: [number, number][], depth: number, color: string, o: Opts = {}) {
    // split into a fan of convex triangles so concave outlines still work
    const pts = outline.map(([x, y]) => [x, y] as const);
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      const tri: THREE.Vector3[] = [];
      for (const [x, y] of [a, b, [cx, cy] as const]) {
        tri.push(new THREE.Vector3(x, y, -depth / 2), new THREE.Vector3(x, y, depth / 2));
      }
      this.hull(this.place(tri, c, o.rot), color);
    }
    return this;
  }

  get empty() {
    return this.pos.length === 0;
  }

  /** Mesh into one flat-shaded geometry, offset so `pivot` is the origin, scaled to metres. */
  mesh(unit: number, pivot: V3 = [0, 0, 0]): THREE.BufferGeometry {
    const pos = new Float32Array(this.pos.length);
    const cols = new Float32Array(this.cols.length);
    for (let i = 0; i < this.pos.length; i += 3) {
      pos[i] = (this.pos[i]! - pivot[0]) * unit;
      pos[i + 1] = (this.pos[i + 1]! - pivot[1]) * unit;
      pos[i + 2] = (this.pos[i + 2]! - pivot[2]) * unit;
    }
    // per-facet brightness wobble, stable for a given facet
    for (let t = 0; t < this.pos.length; t += 9) {
      const h = Math.sin(this.pos[t]! * 12.9898 + this.pos[t + 1]! * 78.233 + this.pos[t + 5]! * 37.719) * 43758.5453;
      const k = 1 + ((h - Math.floor(h)) - 0.5) * 0.14;
      for (let v = 0; v < 9; v++) cols[t + v] = Math.min(1, this.cols[t + v]! * k);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}
