import { describe, it, expect } from 'vitest';
import { generateRandomPlayer, isBannerForbidden, getPlayerBannerChoices } from '../../../src/engine/names';

describe('NPC§10 Exam 2: Player Banner Uniqueness', () => {
  it('generates 1,000 players with no banner colliding with faction banners', () => {
    let rng = 987654;
    let prev = '';
    for (let i = 0; i < 1000; i++) {
      const { profile, nextRng } = generateRandomPlayer(rng, prev);
      rng = nextRng;
      prev = profile.nameTh;

      expect(profile.banner.length).toBe(1);
      expect(isBannerForbidden(profile.banner)).toBe(false);
    }

    // Also verify all 18 selectable custom banners are safe (NPC§2.3 + A-30)
    const choices = getPlayerBannerChoices();
    expect(choices.length).toBe(18);
    for (const c of choices) {
      expect(c.banner.length).toBe(1);
      expect(isBannerForbidden(c.banner)).toBe(false);
    }
  });
});
