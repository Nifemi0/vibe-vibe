import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { ActTheme } from "./themes";
import { MONO } from "./labels";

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
      <mesh>
        <boxGeometry args={[width + 0.15, height + 0.15, 0.1]} />
        <meshStandardMaterial color="#111" roughness={0.6} metalness={0.4} />
      </mesh>
      <mesh position={[0, 0, 0.055]}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
      <pointLight position={[0, 0, 0.8]} color={theme.boardUp} intensity={1.2} distance={5} decay={2} />
    </group>
  );
}

/** Shadowy traders pacing behind the glass. */
function Crowd() {
  const group = useRef<THREE.Group>(null);
  const people = useMemo(
    () =>
      Array.from({ length: 9 }, (_, i) => ({
        x: -6 + i * 1.5 + Math.random(),
        z: -4.2 - Math.random() * 1.8,
        speed: (0.4 + Math.random() * 0.9) * (Math.random() < 0.5 ? -1 : 1),
        h: 1.55 + Math.random() * 0.35,
        phase: Math.random() * 10,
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
      child.position.y = Math.abs(Math.sin(t * 6 + p.phase)) * 0.05;
      child.rotation.z = Math.sin(t * 3 + p.phase) * 0.08;
    });
  });
  return (
    <group ref={group}>
      {people.map((p, i) => (
        <group key={i} position={[p.x, 0, p.z]}>
          <mesh position={[0, p.h / 2, 0]}>
            <capsuleGeometry args={[0.22, p.h - 0.6, 4, 8]} />
            <meshBasicMaterial color="#000" />
          </mesh>
          <mesh position={[0, p.h + 0.05, 0]}>
            <sphereGeometry args={[0.15, 8, 6]} />
            <meshBasicMaterial color="#000" />
          </mesh>
        </group>
      ))}
    </group>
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
      dummy.position.set(d.x, d.y, -5.9);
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

export function Room({ theme }: { theme: ActTheme }) {
  const concrete = theme.id === 3;
  return (
    <group>
      {/* floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[30, 30]} />
        <meshStandardMaterial color={theme.floor} roughness={concrete ? 0.95 : 0.8} />
      </mesh>
      {/* back wall */}
      <mesh position={[0, 3, -6]} receiveShadow>
        <planeGeometry args={[30, 8]} />
        <meshStandardMaterial color={theme.wall} roughness={0.9} metalness={theme.id === 2 ? 0.6 : 0} />
      </mesh>
      {/* side walls */}
      <mesh position={[-6, 3, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[30, 8]} />
        <meshStandardMaterial color={theme.wall} roughness={0.9} />
      </mesh>
      <mesh position={[6, 3, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[30, 8]} />
        <meshStandardMaterial color={theme.wall} roughness={0.9} />
      </mesh>
      {/* ceiling beams (brutalist slabs in Act 3) */}
      {[-3, -1, 1].map((z) => (
        <mesh key={z} position={[0, 3.6, z]}>
          <boxGeometry args={[12, concrete ? 0.6 : 0.2, concrete ? 0.9 : 0.3]} />
          <meshStandardMaterial color={concrete ? "#46423d" : "#0d0906"} roughness={0.95} />
        </mesh>
      ))}

      <TickerBoard theme={theme} width={7.5} height={1.4} rows={3} position={[0, 3.1, -5.85]} />
      <TickerBoard theme={theme} width={2.4} height={1.6} rows={4} position={[-4.6, 2.2, -3.6]} rotation={[0, 0.7, 0]} speed={45} />
      <TickerBoard theme={theme} width={2.4} height={1.6} rows={4} position={[4.6, 2.2, -3.6]} rotation={[0, -0.7, 0]} speed={45} />

      {theme.extras.crowd && <Crowd />}
      {theme.extras.rain && <Rain color={theme.boardUp} />}
      {theme.extras.racks && <Racks color={theme.boardUp} />}
      {theme.extras.sirens && <Sirens />}
    </group>
  );
}
