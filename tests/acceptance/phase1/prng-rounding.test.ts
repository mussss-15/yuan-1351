import { describe, it, expect } from 'vitest';
import { mulberry32Step, randInt } from '../../../src/engine/rng';
import { floorSafe, roundLargestRemainder } from '../../../src/engine/math';

describe('PRNG & Rounding (ARCHITECTURE §3–§4)', () => {
  it('matches mulberry32 seed 1351 first 5 reference values', () => {
    const expected = [
      0.27692430187,
      0.35469340626,
      0.59181139478,
      0.16021210630,
      0.57736123982,
    ];
    let s = 1351 >>> 0;
    for (const exp of expected) {
      const [val, next] = mulberry32Step(s);
      s = next;
      expect(val).toBeCloseTo(exp, 10);
    }
  });

  it('randInt includes both endpoints [a, b]', () => {
    let s = 42 >>> 0;
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const [v, next] = randInt(s, 1, 5);
      s = next;
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(5);
      seen.add(v);
    }
    expect(seen.size).toBe(5);
  });

  it('floorSafe prevents floating-point edge drop', () => {
    expect(floorSafe(56.1)).toBe(56);
    expect(floorSafe(44.88)).toBe(44);
    expect(floorSafe(10 - 1e-12)).toBe(10);
    expect(floorSafe(9.999)).toBe(9);
  });

  it('roundLargestRemainder keeps 5 labor sectors summing to total', () => {
    const rounded = roundLargestRemainder(211, [0.7, 0.1, 0.05, 0.1, 0.05]);
    expect(rounded.reduce((a, b) => a + b, 0)).toBe(211);
    expect(rounded).toEqual([148, 21, 11, 21, 10]); // 147.7, 21.1, 10.55, 21.1, 10.55 -> idx 0 (.7) and idx 2 (.55) get +1
  });
});
