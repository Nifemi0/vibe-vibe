/**
 * Seeded random numbers.
 *
 * Everything random in a run comes from here, and the generator state is a plain
 * array of four 32-bit numbers, so it can be stored inside the JSON run state and
 * replayed bit-for-bit on the server.
 *
 * Generator: sfc32. Seeding: cyrb128 string hash.
 */

export type RngState = [number, number, number, number];

/** Hash any string into four 32-bit seeds (cyrb128). */
export function hash128(str: string): RngState {
  let h1 = 1779033703,
    h2 = 3144134277,
    h3 = 1013904242,
    h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** Short hex digest of a string, handy for seeds and checksums (not cryptographic). */
export function hashHex(str: string): string {
  return hash128(str)
    .map((n) => n.toString(16).padStart(8, "0"))
    .join("");
}

/** Create a fresh generator state for a named stream of a seed. */
export function seedRng(seed: string, stream: string): RngState {
  const s = hash128(`${seed}::${stream}`);
  // Warm up so similar seeds diverge quickly.
  const st: RngState = [...s] as RngState;
  for (let i = 0; i < 12; i++) nextU32(st);
  return st;
}

/** Advance the state in place and return a 32-bit unsigned integer. */
export function nextU32(s: RngState): number {
  let [a, b, c, d] = s;
  a >>>= 0;
  b >>>= 0;
  c >>>= 0;
  d >>>= 0;
  const t = (((a + b) | 0) + d) | 0;
  d = (d + 1) | 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) | 0;
  c = (c << 21) | (c >>> 11);
  c = (c + t) | 0;
  s[0] = a >>> 0;
  s[1] = b >>> 0;
  s[2] = c >>> 0;
  s[3] = d >>> 0;
  return t >>> 0;
}

/** Float in [0, 1). */
export function nextFloat(s: RngState): number {
  return nextU32(s) / 4294967296;
}

/** Integer in [min, max] inclusive. */
export function nextInt(s: RngState, min: number, max: number): number {
  if (max < min) throw new Error(`nextInt: max ${max} < min ${min}`);
  return min + Math.floor(nextFloat(s) * (max - min + 1));
}

export function pick<T>(s: RngState, items: readonly T[]): T {
  if (items.length === 0) throw new Error("pick: empty list");
  return items[nextInt(s, 0, items.length - 1)] as T;
}

/** Weighted pick. Weights must be non-negative and not all zero. */
export function pickWeighted<T>(s: RngState, items: readonly { item: T; weight: number }[]): T {
  const total = items.reduce((acc, i) => acc + Math.max(0, i.weight), 0);
  if (total <= 0) throw new Error("pickWeighted: no positive weights");
  let r = nextFloat(s) * total;
  for (const i of items) {
    r -= Math.max(0, i.weight);
    if (r < 0) return i.item;
  }
  return items[items.length - 1]!.item;
}

/** Fisher-Yates shuffle in place. */
export function shuffle<T>(s: RngState, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = nextInt(s, 0, i);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

/** Pick `n` distinct items. */
export function sample<T>(s: RngState, items: readonly T[], n: number): T[] {
  return shuffle(s, [...items]).slice(0, Math.min(n, items.length));
}
