import { describe, it, expect } from 'vitest';
import { computeWorkforce, computeHarvestExamStep } from '../../../src/engine/engine';

describe('BP§26 Exam 1: Year 1 Harvest', () => {
  it('produces exact decimal and displayed figures for P=400, S=20, fert=1.0, normal weather, farm=70%, tax=20%', () => {
    const W = computeWorkforce(400, 20, 'fill');
    expect(W).toBeCloseTo(211, 9);

    const res = computeHarvestExamStep({
      civilians: 400,
      soldiers: 20,
      land: 260,
      farmRatio: 0.7,
      fertility: 1.0,
      weatherMul: 1.0,
      irrigationLevel: 0,
      crop: 'staple',
      grainTaxRate: 20,
      quotaRate: 0.2,
      characterFarmMul: 1.0,
      ironShortage: false,
    });

    expect(res.workforce).toBeCloseTo(211, 9);
    expect(res.farmers).toBeCloseTo(147.7, 9);
    expect(res.sownArea).toBeCloseTo(147.7, 9);
    expect(res.harvest).toBeCloseTo(2363.2, 6);
    expect(Math.round(res.harvest)).toBe(2363);

    expect(res.grainTax).toBeCloseTo(472.64, 6);
    expect(Math.round(res.grainTax)).toBe(473);

    expect(res.royalQuotaGrain).toBeCloseTo(94.528, 6);
    expect(Math.round(res.royalQuotaGrain)).toBe(95);

    expect(res.netRoyalGrain).toBeCloseTo(378.112, 6);
    expect(Math.round(res.netRoyalGrain)).toBe(378);

    expect(res.civGrainGain).toBeCloseTo(1890.56, 6);
    expect(Math.round(res.civGrainGain)).toBe(1891);
  });
});
