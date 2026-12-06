import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { ActTheme } from "./themes";
import { MONO } from "./labels";
import { hash, tint, Voxels, type Box } from "./voxel";
import { Facets } from "./lowpoly";
import { character } from "./characters";
import { poseRig, Rig, useRigMaterial, type RigRefs } from "./Enemies";

const SYMBOLS = ["HOOD", "TSLA", "NVDA", "AAPL", "AMZN", "COIN", "MSTR", "PLTR", "META", "AMD", "ETH", "BTC", "SOL"];

interface Quote {
  sym: string;
  price: number;
  change: number;
}

function makeQuotes(): Quote[] {
  return SYMBOLS.map((sym) => ({ sym, price: 20 + Math.random() * 480, change: (Math.random() - 0.55) * 8 }));
}

// One tape shared by every board, so the same symbol never shows two different prices.
let sharedQuotes: Quote[] | null = null;
const tape = () => (sharedQuotes ??= makeQuotes());

/** A scrolling LED ticker board. Purely decorative: it doesn't read the market seed (yet). */
function TickerBoard({
  theme,
  width,
  height,
  rows,
  position,
  rotation,
  speed = 60,
}: {
  theme: ActTheme;
  width: number;
  height: number;
  rows: number;
  position: [number, number, number];
  rotation?: [number, number, number];
  speed?: number;
}) {
  const quotes = useRef<Quote[]>(tape());
  const offset = useRef(Math.random() * 1000);
  const lastDraw = useRef(0);
  const { canvas, texture } = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = Math.round((1024 * height) / width);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    return { canvas, texture };
  }, [width, height]);
  useEffect(() => () => texture.dispose(), [texture]);

  useFrame((_, dt) => {
    offset.current += dt * speed;
    lastDraw.current += dt;
    if (lastDraw.current < 1 / 20) return;
    lastDraw.current = 0;
    if (Math.random() < 0.15) {
      const q = quotes.current[Math.floor(Math.random() * quotes.current.length)]!;
      const move = (Math.random() - 0.52) * 2.5;
      q.change += move;
      q.price = Math.max(0.5, q.price * (1 + move / 100));
    }
    const ctx = canvas.getContext("2d")!;
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = theme.boardBg;
    ctx.fillRect(0, 0, w, h);
    const rowH = h / rows;
    ctx.font = `bold ${Math.floor(rowH * 0.62)}px ${MONO}`;
    ctx.textBaseline = "middle";
    const n = quotes.current.length;
    for (let r = 0; r < rows; r++) {
      // Each row is one long tape of quotes, scrolled and repeated to fill the board.
      const dir = r % 2 === 0 ? 1 : -1;
      const y = r * rowH + rowH / 2;
      const items = Array.from({ length: n }, (_, i) => quotes.current[(i + r * 4) % n]!);
      const gap = rowH * 0.9;
      const widths = items.map((q) => ctx.measureText(`${q.sym} ${q.price.toFixed(2)} ▲${Math.abs(q.change).toFixed(1)}%`).width + gap);
      const total = widths.reduce((a, b) => a + b, 0);
      let x = -((((offset.current * dir + r * 211) % total) + total) % total);
      while (x < w) {
        items.forEach((q, i) => {
          const up = q.change >= 0;
          ctx.fillStyle = up ? theme.boardUp : theme.boardDown;
          if (x + widths[i]! > 0 && x < w) {
            ctx.fillText(`${q.sym} ${q.price.toFixed(2)} ${up ? "▲" : "▼"}${Math.abs(q.change).toFixed(1)}%`, x, y);
          }
          x += widths[i]!;
        });
      }
    }
    // LED scanlines
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = "#000";
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 2);
    ctx.globalAlpha = 1;
    texture.needsUpdate = true;
  });

  return (
    <group position={position} rotation={rotation}>
      <mesh castShadow>
        <boxGeometry args={[width + 0.3, height + 0.3, 0.2]} />
        <meshStandardMaterial color={theme.boardFrame} roughness={0.8} />
      </mesh>
      {[-1, 1].map((sx) => (
        <mesh key={sx} position={[sx * (width / 2 + 0.05), -height / 2 - 0.35, -0.02]}>
          <boxGeometry args={[0.18, 0.5, 0.18]} />
          <meshStandardMaterial color={theme.boardFrame} roughness={0.8} />
        </mesh>
      ))}
      <mesh position={[0, 0, 0.105]}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
      
    </group>
  );
}

/** Traders from the cast hurrying across the floor behind the opponent. */
const CROWD = ["quant", "degen", "panic_seller", "paper_hands", "whale", "quant", "degen", "panic_seller"];
function Walker({ id, x0, z, speed, phase }: { id: string; x0: number; z: number; speed: number; phase: number }) {
  const ch = useMemo(() => character(id), [id]);
  const root = useRef<THREE.Group>(null);
  const rig = useRef<RigRefs>({});
  const material = useRigMaterial();
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const g = root.current;
    if (!g) return;
    let x = x0 + t * speed;
    x = ((((x + 8) % 16) + 16) % 16) - 8;
    g.position.set(x, Math.abs(Math.sin(t * 7 + phase)) * 0.03, z);
    g.rotation.y = speed > 0 ? Math.PI / 2 : -Math.PI / 2;
    poseRig(rig.current, ch, t + phase, phase, { run: 0.6 });
  });
  return (
    <group ref={root} scale={0.82}>
      <Rig ch={ch} material={material} rig={rig} />
    </group>
  );
}
function Crowd() {
  const people = useMemo(
    () =>
      CROWD.map((id, i) => ({
        id,
        x0: -7 + i * 1.9 + hash(i, 1),
        z: -4.4 - hash(i, 2) * 1.6,
        speed: (0.5 + hash(i, 3) * 0.9) * (hash(i, 4) < 0.5 ? -1 : 1),
        phase: hash(i, 5) * 10,
      })),
    [],
  );
  return (
    <group>
      {people.map((p, i) => (
        <Walker key={i} {...p} />
      ))}
    </group>
  );
}

/** Puffy low-poly clouds drifting past the windows. */
function Clouds() {
  const group = useRef<THREE.Group>(null);
  const clouds = useMemo(() => Array.from({ length: 6 }, (_, i) => ({ x: -14 + i * 5.5, y: 6.5 + hash(i, 7) * 2.5, z: -14 - hash(i, 8) * 5, speed: 0.12 + hash(i, 6) * 0.15, n: 3 + Math.floor(hash(i, 9) * 3) })), []);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    group.current?.children.forEach((c, i) => {
      const cl = clouds[i]!;
      c.position.x = ((((cl.x + t * cl.speed + 18) % 36) + 36) % 36) - 18;
    });
  });
  return (
    <group ref={group}>
      {clouds.map((c, i) => (
        <Facets
          key={i}
          seed={i + 40}
          position={[c.x, c.y, c.z]}
          castShadow={false}
          receiveShadow={false}
          deps={[c.n]}
          build={(s) => {
            for (let k = 0; k < c.n; k++) s.ball([k * 0.9 - c.n * 0.45, hash(i, k) * 0.3, 0], [0.9 + hash(k, i) * 0.4, 0.55 + hash(k, i + 1) * 0.3, 0.7], k % 2 ? "#ffd8c8" : "#ffc4b4", { seg: 7, ring: 4, jit: 0.15 });
          }}
        />
      ))}
    </group>
  );
}

/** A potted office tree: a hex pot and stacked faceted cones. */
function Plant({ position }: { position: [number, number, number] }) {
  return (
    <Facets
      position={position}
      seed={Math.round(position[0] * 10 + 100)}
      deps={[]}
      build={(s) => {
        s.prism([0, 0.2, 0], 0.22, 0.4, 6, "#d6603f", { r2: 0.17 });
        s.prism([0, 0.42, 0], 0.24, 0.05, 6, "#b8502c");
        for (let t = 0; t < 4; t++) s.prism([0, 0.7 + t * 0.22, 0], 0.4 - t * 0.075, 0.44, 6, t % 2 ? "#4f9a63" : "#3b7f52", { r2: 0, rot: [0, t * 0.7, 0] });
      }}
    />
  );
}

/** Rain streaks sliding down a dark glass wall (Act 2). */
function Rain({ color }: { color: string }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const count = 220;
  const drops = useMemo(
    () => Array.from({ length: count }, () => ({ x: (Math.random() - 0.5) * 14, y: Math.random() * 6, v: 2 + Math.random() * 4 })),
    [],
  );
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useFrame((_, dt) => {
    if (!mesh.current) return;
    drops.forEach((d, i) => {
      d.y -= d.v * dt;
      if (d.y < -0.2) d.y = 6;
      dummy.position.set(d.x, d.y, -5.4);
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(i, dummy.matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, count]}>
      <planeGeometry args={[0.012, 0.35]} />
      <meshBasicMaterial color={color} transparent opacity={0.35} />
    </instancedMesh>
  );
}

/** Server racks with blinking status LEDs (Act 2). */
function Racks({ color }: { color: string }) {
  const leds = useRef<THREE.Group>(null);
  useFrame((state) => {
    leds.current?.children.forEach((m, i) => {
      const mat = (m as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.opacity = Math.sin(state.clock.elapsedTime * (3 + (i % 7)) + i) > 0.2 ? 1 : 0.15;
    });
  });
  const rackXs = [-4.2, -3.2, 3.2, 4.2];
  return (
    <group>
      <Facets
        deps={[]}
        build={(s) => {
          for (const x of rackXs) {
            s.box([x, 1.1, -3.2], [0.8, 2.2, 0.8], "#0b0f18", { bevel: 0.08 });
            s.box([x, 2.24, -3.2], [0.84, 0.08, 0.84], "#22264a", { bevel: 0.2 });
          }
        }}
      />
      <group ref={leds}>
        {rackXs.flatMap((x) =>
          Array.from({ length: 10 }, (_, j) => (
            <mesh key={`${x}-${j}`} position={[x + ((j % 2) - 0.5) * 0.4, 0.3 + j * 0.18, -2.79]}>
              <planeGeometry args={[0.05, 0.03]} />
              <meshBasicMaterial color={color} transparent toneMapped={false} />
            </mesh>
          )),
        )}
      </group>
    </group>
  );
}

/** Rotating margin-call sirens (Act 3): a spinning beam plus a pulsing red wash. */
function Sirens() {
  const beams = useRef<THREE.Group>(null);
  const wash = useRef<THREE.PointLight>(null);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    beams.current?.children.forEach((g, i) => {
      g.rotation.y = t * 4 + i * Math.PI;
    });
    if (wash.current) wash.current.intensity = 6 + Math.max(0, Math.sin(t * 8)) * 30;
  });
  return (
    <group>
      <pointLight ref={wash} position={[0, 3, -1.2]} color="#ff1a1a" distance={14} decay={1.6} />
      <group ref={beams}>
        {[-2.2, 2.2].map((x) => (
          <group key={x} position={[x, 2.7, -2.6]}>
            <mesh>
              <cylinderGeometry args={[0.18, 0.22, 0.3, 10]} />
              <meshBasicMaterial color="#ff2020" toneMapped={false} />
            </mesh>
            <mesh position={[0.9, -0.1, 0]} rotation={[0, 0, Math.PI / 2]}>
              <coneGeometry args={[0.35, 1.8, 12, 1, true]} />
              <meshBasicMaterial color="#ff2020" transparent opacity={0.12} depthWrite={false} side={THREE.DoubleSide} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

/** Floor: warm planks, glossy night tiles or riveted steel plates, depending on the act. */
function Floor({ theme }: { theme: ActTheme }) {
  const boxes = useMemo<Box[]>(() => {
    const out: Box[] = [];
    if (theme.floor === "planks") {
      // 1.6 m x 0.4 m planks in a running bond
      for (let z = -26; z < 16; z++)
        for (let x = -8; x < 8; x++) {
          const off = z % 2 ? 2 : 0;
          const c = [theme.floorA, theme.floorB, tint(theme.floorA, 0.03), tint(theme.floorB, -0.03)][Math.floor(hash(x, z) * 4)]!;
          out.push([x * 4 + off - 1, -0.5, z, 3.94, 0.5, 0.96, c]);
        }
    } else {
      const step = theme.floor === "tiles" ? 2 : 3;
      for (let x = -12; x < 12; x += step / 2)
        for (let z = -10; z < 6; z += step / 2) {
          const c = (Math.round(x / (step / 2)) + Math.round(z / (step / 2))) % 2 === 0 ? theme.floorA : tint(theme.floorB, (hash(x, z) - 0.5) * 0.05);
          out.push([x * 2.4, -0.5, z * 2.4, (step / 2) * 2.4 - 0.06, 0.5, (step / 2) * 2.4 - 0.06, c]);
        }
    }
    return out;
  }, [theme]);
  return <Voxels boxes={boxes} unit={0.4} castShadow={false} bevel={0.25} />;
}

/** Sky gradient, horizon disc and a faceted city skyline beyond the back windows. */
function Outside({ theme }: { theme: ActTheme }) {
  const sky = useMemo(() => {
    const g = new THREE.PlaneGeometry(60, 18, 1, 6);
    const top = new THREE.Color(theme.skyTop);
    const bot = new THREE.Color(theme.skyBottom);
    const mid = new THREE.Color(theme.sky);
    const p = g.getAttribute("position") as THREE.BufferAttribute;
    const cols: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const k = (p.getY(i) + 9) / 18;
      const c = k < 0.4 ? bot.clone().lerp(mid, k / 0.4) : mid.clone().lerp(top, (k - 0.4) / 0.6);
      cols.push(c.r, c.g, c.b);
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    return g;
  }, [theme]);
  useEffect(() => () => sky.dispose(), [sky]);
  return (
    <group>
      <mesh geometry={sky} position={[0, 6, -24]}>
        <meshBasicMaterial vertexColors fog={false} toneMapped={false} />
      </mesh>
      {theme.disc && (
        <mesh position={[-5, 2.6, -22]}>
          <icosahedronGeometry args={[1.6, 1]} />
          <meshBasicMaterial color={theme.disc} fog={false} toneMapped={false} />
        </mesh>
      )}
      <Facets
        castShadow={false}
        receiveShadow={false}
        deps={[theme.id]}
        seed={theme.id * 13}
        build={(s) => {
          for (const [layer, z, hmax] of [[0, -11, 6], [1, -16, 9]] as const) {
            let x = -16;
            let i = 0;
            while (x < 16) {
              const w = 1 + hash(i, layer) * 1.6;
              const h = 2.2 + hash(layer, i) * hmax;
              s.box([x + w / 2, h / 2, z + hash(i, 9) * 1.2], [w * 0.92, h, 1.4], theme.skyline[(i + layer) % theme.skyline.length]!, { bevel: 0.02 });
              if (hash(i, 3) < 0.3) s.prism([x + w / 2, h + 0.4, z], w * 0.25, 0.8, 4, theme.skyline[i % theme.skyline.length]!, { r2: 0 });
              if (layer === 0)
                for (let k = 0; k < h / 0.6; k++)
                  if (hash(i, k) < 0.28) s.box([x + w / 2 + (hash(k, i) - 0.5) * w * 0.6, 0.5 + k * 0.6, z + 0.75], [0.16, 0.22, 0.05], theme.skylineLit, { bevel: 0 });
              x += w;
              i++;
            }
          }
        }}
      />
    </group>
  );
}

export function Room({ theme }: { theme: ActTheme }) {
  const wall = theme.wall;
  return (
    <group>
      <Floor theme={theme} />
      <Outside theme={theme} />
      <Facets
        deps={[theme.id]}
        seed={theme.id}
        build={(s) => {
          // back wall: low wall, sill, tall windows between mullions, and a header beam
          s.box([0, 0.6, -6.2], [16, 1.2, 0.3], wall, { bevel: 0.05 });
          s.box([0, 1.24, -6.0], [16, 0.08, 0.4], tint(wall, 0.12), { bevel: 0.2 });
          for (const x of [-7.5, -5, -2.5, 0, 2.5, 5, 7.5]) s.box([x, 3, -6.2], [x % 5 === 0 ? 0.5 : 0.22, 3.6, 0.34], theme.wallTrim, { bevel: 0.08 });
          s.box([0, 2.9, -6.2], [16, 0.08, 0.3], theme.wallTrim, { bevel: 0 });
          s.box([0, 5.2, -6.2], [16, 0.9, 0.6], tint(wall, -0.06), { bevel: 0.06 });
          // side walls
          for (const sx of [-1, 1]) {
            s.box([sx * 7.5, 1.6, -1], [0.3, 3.2, 12], tint(wall, -0.04), { bevel: 0.03 });
            s.box([sx * 7.3, 2.7, -1], [0.1, 0.18, 12], theme.wallTrim, { bevel: 0 });
          }
        }}
      />

      <TickerBoard theme={theme} width={7} height={1.3} rows={3} position={[0, 3.55, -5.6]} />
      <TickerBoard theme={theme} width={2.4} height={1.5} rows={4} position={[-4.4, 2.4, -3.6]} rotation={[0, 0.6, 0]} speed={45} />
      <TickerBoard theme={theme} width={2.4} height={1.5} rows={4} position={[4.4, 2.4, -3.6]} rotation={[0, -0.6, 0]} speed={45} />

      {theme.extras.plants && (
        <>
          <Plant position={[-3.2, 0, -2.4]} />
          <Plant position={[3.2, 0, -2.4]} />
          <Plant position={[-6.6, 0, -5.4]} />
          <Plant position={[6.6, 0, -5.4]} />
        </>
      )}
      {theme.extras.clouds && <Clouds />}
      {theme.extras.crowd && <Crowd />}
      {theme.extras.rain && <Rain color={theme.boardUp} />}
      {theme.extras.racks && <Racks color={theme.boardUp} />}
      {theme.extras.sirens && <Sirens />}
    </group>
  );
}
