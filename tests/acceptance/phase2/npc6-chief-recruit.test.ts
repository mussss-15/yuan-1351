import { describe, it, expect } from 'vitest';
import { computeBanditChiefRecruitChance } from '../../../src/engine/localMap';
import { applyAction, createInitialState, totalSoldiers } from '../../../src/engine/engine';

describe('NPC§10 Exam 6: Bandit Chief Recruitment', () => {
  it('yields exact 32% recruitment chance at prestige 6 and caps at 80%', () => {
    expect(computeBanditChiefRecruitChance(6)).toBeCloseTo(0.32, 6);
    expect(computeBanditChiefRecruitChance(0)).toBeCloseTo(0.2, 6);
    expect(computeBanditChiefRecruitChance(30)).toBeCloseTo(0.8, 6);
    expect(computeBanditChiefRecruitChance(60)).toBeCloseTo(0.8, 6);
  });

  it('converges to ~32% recruitment success across 1,000 trials through applyAction and grants +10 soldiers (A-23)', () => {
    let recruited = 0;
    const N = 1000;
    for (let i = 0; i < N; i++) {
      const s = createInitialState(5000 + i);
      s.prestige = 6;
      s.pendingChiefChoice = {
        chief: {
          alias: 'ขวานบิ่น',
          realNameTh: 'จางซานชี',
          realNameZh: '張三七',
          banditId: 'forest_bandits',
          banditTh: 'โจรป่า',
          banditZh: '山賊',
          skillId: 'defense',
        },
        source: 'den_5',
        recruitChancePct: 32,
      };
      const beforeS = totalSoldiers(s);
      const after = applyAction(s, { type: 'resolve_chief_choice', choice: 'recruit' }).state;
      if (totalSoldiers(after) === beforeS + 10) recruited++;
    }
    const rate = recruited / N;
    expect(rate).toBeGreaterThanOrEqual(0.28);
    expect(rate).toBeLessThanOrEqual(0.36);
  });
});
