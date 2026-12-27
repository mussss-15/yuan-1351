/**
 * Mulberry32 single-seed PRNG (ARCHITECTURE §3).
 * Pure, deterministic, uint32 state stored in GameState.rngState.
 */
export function mulberry32Step(state: number): [number, number] {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(next ^ (next >>> 15), next | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [value, next];
}

/**
 * Inclusive integer roll in [min, max] per ARCHITECTURE §3.6.
 */
export function randInt(state: number, min: number, max: number): [number, number] {
  const [u, next] = mulberry32Step(state);
  const value = min + Math.floor(u * (max - min + 1));
  return [value, next];
}

/**
 * Uniform float roll in [min, max).
 */
export function randFloat(state: number, min: number, max: number): [number, number] {
  const [u, next] = mulberry32Step(state);
  return [min + u * (max - min), next];
}
