/**
 * Rounding helpers per ARCHITECTURE §4.
 */
export function floorSafe(x: number): number {
  return Math.floor(x + 1e-9);
}

export function clamp(x: number, min: number, max: number): number {
  if (x < min) return min;
  if (x > max) return max;
  return x;
}

/**
 * Largest-remainder rounding so displayed integer labor sectors always sum to Math.round(total).
 */
export function roundLargestRemainder(total: number, ratios: readonly number[]): number[] {
  const target = Math.round(total);
  const exact = ratios.map((r) => total * r);
  const floors = exact.map((v) => Math.floor(v));
  let remainder = target - floors.reduce((a, b) => a + b, 0);

  const order = exact
    .map((v, idx) => ({ idx, frac: v - floors[idx]! }))
    .sort((a, b) => (b.frac !== a.frac ? b.frac - a.frac : a.idx - b.idx));

  let i = 0;
  while (remainder > 0 && i < order.length) {
    floors[order[i]!.idx]! += 1;
    remainder -= 1;
    i += 1;
  }
  while (remainder < 0 && i < order.length) {
    const rev = order[order.length - 1 - i]!;
    if (floors[rev.idx]! > 0) {
      floors[rev.idx]! -= 1;
      remainder += 1;
    }
    i += 1;
  }
  return floors;
}
