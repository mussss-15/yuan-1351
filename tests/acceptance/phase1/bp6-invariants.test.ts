import { describe, it, expect } from 'vitest';
import { createInitialState, applyAction, endSeason, forecast } from '../../../src/engine/engine';
import { createSaveFile, parseAndValidateSave } from '../../../src/engine/save';

describe('BP§26 Exam 6 (Phase 1): Non-Negative Resources & Byte-Identical Save/Load Determinism', () => {
  it('never leaves negative resources, soldiers, or out-of-bounds gauges across 30 varied playthroughs', () => {
    for (let seed = 100; seed < 130; seed++) {
      let state = createInitialState(seed);
      for (let t = 0; t < 12; t++) {
        // Forecast must not mutate state or rngState
        const beforeJson = JSON.stringify(state);
        const fc = forecast(state);
        expect(JSON.stringify(state)).toBe(beforeJson);
        expect(Number.isFinite(fc.civGrainAfter)).toBe(true);

        // Try varied actions
        if (t === 0) {
          state = applyAction(state, { type: 'set_crop', crop: seed % 2 === 0 ? 'staple' : 'hardy' }).state;
        }
        if (t % 3 === 1) {
          state = applyAction(state, { type: 'buy_grain', amount: 40 }).state;
        }
        if (t === 2) {
          state = applyAction(state, { type: 'start_build', buildingId: 'granary' }).state;
        }
        if (t === 4) {
          state = applyAction(state, { type: 'goodwill_grain' }).state;
        }
        if (t === 5) {
          state = applyAction(state, { type: 'emergency_levy', kind: 'silver' }).state;
        }

        state = endSeason(state).state;

        for (const [resKey, val] of Object.entries(state.stock)) {
          expect(val, `seed=${seed} t=${t} stock.${resKey}`).toBeGreaterThanOrEqual(0);
          expect(Number.isFinite(val)).toBe(true);
        }
        expect(state.civilians).toBeGreaterThanOrEqual(0);
        expect(state.soldiers.spear_militia ?? 0).toBeGreaterThanOrEqual(0);
        expect(state.approval).toBeGreaterThanOrEqual(0);
        expect(state.approval).toBeLessThanOrEqual(100);
        expect(state.loyalty).toBeGreaterThanOrEqual(0);
        expect(state.loyalty).toBeLessThanOrEqual(100);
        expect(state.prestige).toBeGreaterThanOrEqual(0);
        expect(state.prestige).toBeLessThanOrEqual(100);

        if (state.outcome?.kind === 'defeat') break;
      }
    }
  });

  it('produces byte-identical state after save -> export JSON -> import -> identical actions', () => {
    let sA = createInitialState(1351);
    // Advance 3 seasons
    for (let t = 0; t < 3; t++) {
      sA = applyAction(sA, { type: 'set_labor', pct: [70, 10, 5, 10, 5] }).state;
      sA = endSeason(sA).state;
    }

    const save = createSaveFile(sA);
    const exported = JSON.stringify(save);
    const imported = parseAndValidateSave(exported);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    let sB = imported.save.state;

    // Apply identical actions and advance 6 more seasons on both sA and sB
    const steps = (st: typeof sA, seasonIdx: number) => {
      let cur = st;
      if (seasonIdx === 0) {
        cur = applyAction(cur, { type: 'set_tax', grainTax: 20, tradeTax: 10 }).state;
      }
      if (seasonIdx === 1) {
        cur = applyAction(cur, { type: 'set_crop', crop: 'hardy' }).state;
        cur = applyAction(cur, { type: 'start_build', buildingId: 'granary' }).state;
      }
      if (seasonIdx === 2) {
        cur = applyAction(cur, { type: 'buy_grain', amount: 30 }).state;
      }
      return endSeason(cur).state;
    };

    for (let i = 0; i < 6; i++) {
      sA = steps(sA, i);
      sB = steps(sB, i);
    }

    expect(JSON.stringify(sB)).toBe(JSON.stringify(sA));
  });

  it('rejects tampered checksum or future save version cleanly', () => {
    const state = createInitialState(1351);
    const save = createSaveFile(state);
    const tampered = { ...save, state: { ...save.state, civilians: 999999 } };
    const r1 = parseAndValidateSave(JSON.stringify(tampered));
    expect(r1.ok).toBe(false);

    const future = { ...save, version: 999 };
    const r2 = parseAndValidateSave(JSON.stringify(future));
    expect(r2.ok).toBe(false);
  });
});
