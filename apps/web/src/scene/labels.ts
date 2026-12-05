import { useEffect, useMemo } from "react";
import * as THREE from "three";

export const MONO = `"IBM Plex Mono", "SFMono-Regular", Menlo, Consolas, monospace`;

/** A canvas-backed texture that is redrawn whenever `deps` change. Cheap way to put crisp text on 3D props. */
export function useCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  deps: unknown[],
): THREE.CanvasTexture {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [width, height]);

  useEffect(() => {
    const canvas = texture.image as HTMLCanvasElement;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, width, height);
    draw(ctx, width, height);
    texture.needsUpdate = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texture, ...deps]);

  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

/** Simple centered text label, for sprites that float over props. */
export function useTextTexture(text: string, color = "#ffffff", bg = "rgba(0,0,0,0)", size = 64): THREE.CanvasTexture {
  return useCanvasTexture(
    256,
    96,
    (ctx, w, h) => {
      if (bg !== "rgba(0,0,0,0)") {
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.roundRect(4, 4, w - 8, h - 8, 18);
        ctx.fill();
      }
      ctx.fillStyle = color;
      ctx.font = `bold ${size}px ${MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = color;
      ctx.shadowBlur = 12;
      ctx.fillText(text, w / 2, h / 2 + 3);
    },
    [text, color, bg, size],
  );
}
