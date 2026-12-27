import { describe, it, expect } from 'vitest';
import { computeBanditForce } from '../../../src/engine/bandits';

describe('NPC§10 Exam 5: Bandit Force Formula & Single-Floor Rounding', () => {
  it('computes season 7 (autumn 1352, elapsed=6) base 33 -> forest=44, deserters=56 (not 55)', () => {
    // 33 * (1 + 0.06 * 6) * 1.00 = 33 * 1.36 = 44.88 -> 44
    expect(computeBanditForce(33, 6, 1.0)).toBe(44);
    // 33 * (1 + 0.06 * 6) * 1.25 = 56.10 -> 56 (must NOT round intermediate 44.88 to 44 first)
    expect(computeBanditForce(33, 6, 1.25)).toBe(56);
  });
});
