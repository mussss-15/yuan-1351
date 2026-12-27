import { describe, it, expect } from 'vitest';
import { runVillageBot } from '../../helpers/village-bot';

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

function runBatch(farmPct: number, grainTax: 0 | 10 | 20 | 30 | 45, runs = 500) {
  let aliveCount = 0;
  const pops: number[] = [];
  const approvals: number[] = [];
  for (let seed = 0; seed < runs; seed++) {
    const r = runVillageBot({ seed, farmPct, grainTax, seasons: 12, examMode: true });
    if (r.alive) aliveCount++;
    pops.push(r.civilians);
    approvals.push(r.approval);
  }
  return {
    survivalPct: (aliveCount / runs) * 100,
    medianPop: median(pops),
    medianApproval: median(approvals),
  };
}

describe('BP§26 Exam 4: Village 12 Seasons (AUDIT f, 500 runs per case)', () => {
  it('Case 1: farm 70%, tax 20% -> survival 99±2%, median pop 690±8%', () => {
    const r = runBatch(70, 20, 500);
    console.log(`[BP4 Case 1 farm70/tax20] survival=${r.survivalPct.toFixed(1)}% medianPop=${r.medianPop.toFixed(0)} medianApp=${r.medianApproval.toFixed(1)}`);
    expect(r.survivalPct).toBeGreaterThanOrEqual(97);
    expect(r.survivalPct).toBeLessThanOrEqual(100);
    expect(r.medianPop).toBeGreaterThanOrEqual(690 * 0.92);
    expect(r.medianPop).toBeLessThanOrEqual(690 * 1.08);
  });

  it('Case 2: farm 45%, tax 20% -> survival 69±8%', () => {
    const r = runBatch(45, 20, 500);
    console.log(`[BP4 Case 2 farm45/tax20] survival=${r.survivalPct.toFixed(1)}% medianPop=${r.medianPop.toFixed(0)} medianApp=${r.medianApproval.toFixed(1)}`);
    expect(r.survivalPct).toBeGreaterThanOrEqual(61);
    expect(r.survivalPct).toBeLessThanOrEqual(77);
  });

  it('Case 3: farm 30%, tax 20% -> survival <= 5%', () => {
    const r = runBatch(30, 20, 500);
    console.log(`[BP4 Case 3 farm30/tax20] survival=${r.survivalPct.toFixed(1)}% medianPop=${r.medianPop.toFixed(0)} medianApp=${r.medianApproval.toFixed(1)}`);
    expect(r.survivalPct).toBeLessThanOrEqual(5);
  });

  it('Case 4: farm 70%, tax 45% -> survival 93±5%, median approval 32±5, median pop 455±8%', () => {
    const r = runBatch(70, 45, 500);
    console.log(`[BP4 Case 4 farm70/tax45] survival=${r.survivalPct.toFixed(1)}% medianPop=${r.medianPop.toFixed(0)} medianApp=${r.medianApproval.toFixed(1)}`);
    expect(r.survivalPct).toBeGreaterThanOrEqual(88);
    expect(r.survivalPct).toBeLessThanOrEqual(98);
    expect(r.medianApproval).toBeGreaterThanOrEqual(27);
    expect(r.medianApproval).toBeLessThanOrEqual(37);
    expect(r.medianPop).toBeGreaterThanOrEqual(455 * 0.92);
    expect(r.medianPop).toBeLessThanOrEqual(455 * 1.08);
  });
});
