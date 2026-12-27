import { describe, it, expect } from 'vitest';
import { resolveBeat1, resolveBeat2, rollEnemyTactic } from '../../../src/engine/battle';
import type { TacticId } from '../../../src/engine/types';

const COUNTER: Record<TacticId, TacticId> = {
  cavalry_charge: 'spear_wall',
  spear_wall: 'volley',
  volley: 'cavalry_charge',
};

describe('BP§26 Exam 2: 2-Beat Battle', () => {
  it('computes exact Beat 1 & Beat 2 numbers for R=1.0, morale 60/60, spear_wall vs cavalry_charge', () => {
    const b1 = resolveBeat1({
      r: 1.0,
      ourMorale: 60,
      enemyMorale: 60,
      ourTactic: 'spear_wall',
      enemyTactic: 'cavalry_charge',
    });

    expect(b1.outcome).toBe('win');
    expect(b1.r1).toBeCloseTo(1.35, 6);
    expect(b1.ourLossRate * 100).toBeCloseTo(5.34, 1); // 5.3%
    expect(b1.enemyLossRate * 100).toBeCloseTo(9.17, 1); // 9.2%
    expect(b1.ourMoraleAfter).toBeCloseTo(54.7, 1);
    expect(b1.enemyMoraleAfter).toBeCloseTo(42.8, 1);
    expect(b1.r2).toBeCloseTo(1.042, 3);
    expect(b1.baseV).toBeCloseTo(1.17, 2);
    expect(1 / b1.baseV).toBeCloseTo(0.8547, 2); // ~0.854
    expect(b1.winProbAdvance).toBeCloseTo(0.79, 2); // 79%
  });

  it('matches BP§18 win rate table across R=0.7..1.25 (3,000 runs per cell)', () => {
    const expected: Record<string, [number, number, number]> = {
      '0.7': [0.0, 0.0, 0.0],
      '0.8': [0.11, 0.16, 0.31],
      '0.9': [0.28, 0.35, 0.58],
      '1.0': [0.48, 0.56, 0.79],
      '1.1': [0.69, 0.76, 0.96],
      '1.25': [0.87, 0.9, 1.0],
    };

    let rng = 1351 >>> 0;
    const N = 3000;
    for (const [rKey, [expRand, expHabit, expOracle]] of Object.entries(expected)) {
      const r = Number(rKey);
      let winsRand = 0;
      let winsHabit = 0;
      let winsOracle = 0;
      const allTactics: TacticId[] = ['spear_wall', 'cavalry_charge', 'volley'];

      for (let i = 0; i < N; i++) {
        // Enemy prefers charge 50%, wall 25%, volley 25% (BP§18 & bat.py)
        const e1 = rollEnemyTactic(rng, [50, 25, 25]);
        rng = e1.nextRng;

        // 1. Random tactic
        const randTac = allTactics[i % 3]!;
        const bRand = resolveBeat1({ r, ourMorale: 60, enemyMorale: 60, ourTactic: randTac, enemyTactic: e1.tactic });
        const rRand = resolveBeat2({ beat1: bRand, choice: 'advance', ourCavalryShare: 0, rngState: rng });
        rng = rRand.nextRng;
        if (rRand.won) winsRand++;

        // 2. Guess by habit (counter 50% charge -> spear_wall)
        const bHabit = resolveBeat1({ r, ourMorale: 60, enemyMorale: 60, ourTactic: 'spear_wall', enemyTactic: e1.tactic });
        const rHabit = resolveBeat2({ beat1: bHabit, choice: 'advance', ourCavalryShare: 0, rngState: rng });
        rng = rHabit.nextRng;
        if (rHabit.won) winsHabit++;

        // 3. Oracle (exact counter)
        const bOracle = resolveBeat1({ r, ourMorale: 60, enemyMorale: 60, ourTactic: COUNTER[e1.tactic], enemyTactic: e1.tactic });
        const rOracle = resolveBeat2({ beat1: bOracle, choice: 'advance', ourCavalryShare: 0, rngState: rng });
        rng = rOracle.nextRng;
        if (rOracle.won) winsOracle++;
      }

      const pRand = winsRand / N;
      const pHabit = winsHabit / N;
      const pOracle = winsOracle / N;
      expect(Math.abs(pRand - expRand), `R=${r} rand=${pRand.toFixed(3)}`).toBeLessThanOrEqual(0.03);
      expect(Math.abs(pHabit - expHabit), `R=${r} habit=${pHabit.toFixed(3)}`).toBeLessThanOrEqual(0.03);
      expect(Math.abs(pOracle - expOracle), `R=${r} oracle=${pOracle.toFixed(3)}`).toBeLessThanOrEqual(0.03);
    }
  });
});
