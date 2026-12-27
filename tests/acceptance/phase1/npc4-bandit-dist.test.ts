import { describe, it, expect } from 'vitest';
import { rollBanditType } from '../../../src/engine/bandits';

describe('NPC§10 Exam 4: Bandit Type Distribution', () => {
  it('matches 30/30/20/10/10 proportions across 1,000 rolls', () => {
    let rng = 1351 >>> 0;
    const counts: Record<string, number> = {
      hungry_peasants: 0,
      forest_bandits: 0,
      deserters: 0,
      raider_mobile: 0,
      salt_smugglers: 0,
    };
    const N = 1000;
    for (let i = 0; i < N; i++) {
      const { bandit, nextRng } = rollBanditType(rng, 'mid_yangtze');
      rng = nextRng;
      counts[bandit.id] = (counts[bandit.id] ?? 0) + 1;
    }

    expect(counts.hungry_peasants! / N).toBeGreaterThanOrEqual(0.25);
    expect(counts.hungry_peasants! / N).toBeLessThanOrEqual(0.35);
    expect(counts.forest_bandits! / N).toBeGreaterThanOrEqual(0.25);
    expect(counts.forest_bandits! / N).toBeLessThanOrEqual(0.35);
    expect(counts.deserters! / N).toBeGreaterThanOrEqual(0.16);
    expect(counts.deserters! / N).toBeLessThanOrEqual(0.24);
    expect(counts.raider_mobile! / N).toBeGreaterThanOrEqual(0.06);
    expect(counts.raider_mobile! / N).toBeLessThanOrEqual(0.14);
    expect(counts.salt_smugglers! / N).toBeGreaterThanOrEqual(0.06);
    expect(counts.salt_smugglers! / N).toBeLessThanOrEqual(0.14);
  });
});
