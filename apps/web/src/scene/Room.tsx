import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { ActTheme } from "./themes";
import { MONO } from "./labels";
import { hash, tint, Voxels, type Box } from "./voxel";

const SYMBOLS = ["HOOD", "TSLA", "NVDA", "AAPL", "AMZN", "COIN", "MSTR", "PLTR", "META", "AMD", "ETH", "BTC", "SOL", "VIBE"];

interface Quote {
  sym: string;
  price: number;
  change: number;
}

function makeQuotes(): Quote[] {
  return SYMBOLS.map((sym) => ({ sym, price: 20 + Math.random() * 480, change: (Math.random() - 0.55) * 8 }));
}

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
  const quotes = useRef<Quote[]>(makeQuotes());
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

/** Voxel traders bustling across the floor behind the opponent. */
const SHIRTS = ["#2a4aa8", "#e0402f", "#2fb36b", "#ffcf3a", "#9a5ad2", "#ff8c2a", "#20a0c0"];
function trader(i: number): Box[] {
  const shirt = SHIRTS[i % SHIRTS.length]!;
  const skin = ["#f2c9a0", "#c98b5a", "#8a5a34", "#f7dcc0"][i % 4]!;
  const hair = ["#2a1a10", "#e8c547", "#5a3a20", "#111"][(i * 3) % 4]!;
  return [
    [-3, 0, -2, 2.5, 7, 3, "#2a2f3a"],
    [0.5, 0, -2, 2.5, 7, 3, "#2a2f3a"],
    [-3.5, 7, -2.5, 7, 8, 5, shirt],
    [-5, 8, -1.5, 1.5, 6, 3, shirt],
    [3.5, 8, -1.5, 1.5, 6, 3, shirt],
    [-3, 15, -2.5, 6, 6, 5, skin],
    [-3, 20, -2.5, 6, 1.5, 5, hair],
    [-2, 17.5, 2.5, 1, 1, 0.4, "#111"],
    [1, 17.5, 2.5, 1, 1, 0.4, "#111"],
    // paper ticket in hand
    [3.8, 10, 1.5, 2.5, 3, 0.3, "#ffffff"],
  ];
}
function Crowd() {
  const group = useRef<THREE.Group>(null);
  const people = useMemo(
    () =>
      Array.from({ length: 10 }, (_, i) => ({
        x: -7 + i * 1.5 + hash(i, 1),
        z: -4.2 - hash(i, 2) * 2,
        speed: (0.5 + hash(i, 3) * 1.1) * (hash(i, 4) < 0.5 ? -1 : 1),
        phase: hash(i, 5) * 10,
        boxes: trader(i),
      })),
    [],
  );
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    group.current?.children.forEach((child, i) => {
      const p = people[i]!;
      let x = p.x + t * p.speed;
      x = ((((x + 8) % 16) + 16) % 16) - 8;
      child.position.x = x;
      child.position.y = Math.abs(Math.sin(t * 7 + p.phase)) * 0.06;
      child.rotation.y = p.speed > 0 ? Math.PI / 2 : -Math.PI / 2;
    });
  });
  return (
    <group ref={group}>
      {people.map((p, i) => (
        <Voxels key={i} boxes={p.boxes} unit={0.075} position={[p.x, 0, p.z]} />
      ))}
    </group>
  );
}

/** Puffy voxel clouds drifting past the skylights. */
function Clouds() {
  const group = useRef<THREE.Group>(null);
  const clouds = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const boxes: Box[] = [];
        const n = 3 + Math.floor(hash(i, 9) * 3);
        for (let k = 0; k < n; k++) boxes.push([k * 4 - n * 2, hash(i, k) * 2, -2, 6, 3 + hash(k, i) * 2, 5, k % 2 ? "#ffffff" : "#f2f8ff"]);
        return { boxes, x: -14 + i * 4.5, y: 6 + hash(i, 7) * 2.5, z: -10 - hash(i, 8) * 6, speed: 0.15 + hash(i, 6) * 0.2 };
      }),
    [],
  );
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
        <Voxels key={i} boxes={c.boxes} unit={0.3} position={[c.x, c.y, c.z]} castShadow={false} receiveShadow={false} />
      ))}
    </group>
  );
}

/** Potted voxel plants: office ficus with chunky leaves. */
function Plant({ position }: { position: [number, number, number] }) {
  const boxes = useMemo<Box[]>(
    () => [
      [-3, 0, -3, 6, 5, 6, "#d9643a"],
      [-3.5, 5, -3.5, 7, 1, 7, "#b8502c"],
      [-0.5, 6, -0.5, 1, 6, 1, "#6a4a2a"],
      [-4, 10, -3, 8, 4, 6, "#3fbf5f"],
      [-3, 14, -2, 6, 3, 5, "#55d474"],
      [-5, 8, -1, 3, 3, 3, "#2fa34f"],
      [2, 9, -2, 3, 3, 3, "#2fa34f"],
      [-1.5, 17, -1, 3, 2, 3, "#6fe08a"],
    ],
    [],
  );
  return <Voxels boxes={boxes} unit={0.07} position={position} />;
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
      {rackXs.map((x) => (
        <mesh key={x} position={[x, 1.1, -3.2]}>
          <boxGeometry args={[0.8, 2.2, 0.8]} />
          <meshStandardMaterial color="#0b0f18" roughness={0.5} metalness={0.6} />
        </mesh>
      ))}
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

/** Checkerboard floor tiles as a single instanced mesh. */
function TiledFloor({ theme }: { theme: ActTheme }) {
  const boxes = useMemo<Box[]>(() => {
    const out: Box[] = [];
    for (let x = -12; x < 12; x++)
      for (let z = -10; z < 6; z++) out.push([x, -0.2, z, 1, 0.2, 1, (x + z) % 2 === 0 ? theme.floorA : tint(theme.floorB, (hash(x, z) - 0.5) * 0.04)]);
    return out;
  }, [theme]);
  return <Voxels boxes={boxes} unit={0.6} castShadow={false} />;
}

export function Room({ theme }: { theme: ActTheme }) {
  const wall = theme.wall;
  return (
    <group>
      <TiledFloor theme={theme} />
      {/* back wall with a band of colour and big windows onto the sky */}
      <mesh position={[0, 1.2, -6.2]} receiveShadow>
        <boxGeometry args={[16, 2.4, 0.3]} />
        <meshStandardMaterial color={wall} roughness={0.9} />
      </mesh>
      <mesh position={[0, 2.45, -6.05]}>
        <boxGeometry args={[16, 0.25, 0.1]} />
        <meshStandardMaterial color={theme.wallTrim} roughness={0.7} />
      </mesh>
      {[-7, -3.5, 0, 3.5, 7].map((x) => (
        <mesh key={x} position={[x, 3.6, -6.2]} castShadow receiveShadow>
          <boxGeometry args={[0.6, 2.6, 0.6]} />
          <meshStandardMaterial color={wall} roughness={0.9} />
        </mesh>
      ))}
      <mesh position={[0, 5.05, -6.2]}>
        <boxGeometry args={[16, 0.4, 0.7]} />
        <meshStandardMaterial color={tint(wall, -0.06)} roughness={0.9} />
      </mesh>
      {/* side walls */}
      {[-1, 1].map((sx) => (
        <group key={sx}>
          <mesh position={[sx * 7.5, 1.6, -1]} receiveShadow>
            <boxGeometry args={[0.3, 3.2, 12]} />
            <meshStandardMaterial color={tint(wall, -0.04)} roughness={0.9} />
          </mesh>
          <mesh position={[sx * 7.3, 2.7, -1]}>
            <boxGeometry args={[0.1, 0.25, 12]} />
            <meshStandardMaterial color={theme.wallTrim} roughness={0.7} />
          </mesh>
        </group>
      ))}

      <TickerBoard theme={theme} width={7} height={1.3} rows={3} position={[0, 3.55, -5.85]} />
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
