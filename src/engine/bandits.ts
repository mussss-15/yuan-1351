import { BANDITS_DATA, CONSTANTS, TEXT_PHASE1 } from './data';
import { floorSafe } from './math';
import { mulberry32Step, randFloat, randInt } from './rng';
import type { BreakdownItem, RaidReport, RegionId } from './types';

export interface ResolvedBanditType {
  id: string;
  th: string;
  zh: string;
  force_mul: number;
  grain_loss: number;
  silver_loss: number;
  approval_delta: number;
  text_key_win: string;
  text_key_lose: string;
}

export function rollBanditType(rngState: number, region: RegionId): { bandit: ResolvedBanditType; nextRng: number } {
  const [u, nextRng] = mulberry32Step(rngState);
  let acc = 0;
  let chosen = BANDITS_DATA.types[BANDITS_DATA.types.length - 1]!;
  for (const t of BANDITS_DATA.types) {
    acc += t.prob;
    if (u < acc) {
      chosen = t;
      break;
    }
  }

  if (chosen.id === 'raider_mobile' && chosen.variants) {
    const isHorse = chosen.variants.horse.regions.includes(region);
    const variant = isHorse ? chosen.variants.horse : chosen.variants.water;
    return {
      bandit: {
        id: chosen.id,
        th: variant.th,
        zh: variant.zh,
        force_mul: chosen.force_mul,
        grain_loss: chosen.grain_loss,
        silver_loss: chosen.silver_loss,
        approval_delta: chosen.approval_delta,
        text_key_win: variant.text_key_win,
        text_key_lose: variant.text_key_lose,
      },
      nextRng,
    };
  }

  return {
    bandit: {
      id: chosen.id,
      th: chosen.th,
      zh: chosen.zh,
      force_mul: chosen.force_mul,
      grain_loss: chosen.grain_loss,
      silver_loss: chosen.silver_loss,
      approval_delta: chosen.approval_delta,
      text_key_win: chosen.text_key_win!,
      text_key_lose: chosen.text_key_lose!,
    },
    nextRng,
  };
}

/**
 * Single-floor bandit force formula (BP§11 ★, NPC§5.1 ★, NPC§10.5, ARCHITECTURE §4).
 * Multiply all factors BEFORE calling floorSafe once at the end.
 */
export function computeBanditForce(baseForce: number, elapsed: number, typeForceMul: number): number {
  const growth = CONSTANTS.raid.growth_per_season.v;
  return floorSafe(baseForce * (1 + growth * elapsed) * typeForceMul);
}

export function formatTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{([^}]+)\}/g, (_m, key: string) =>
    vars[key] !== undefined ? String(vars[key]) : `{${key}}`,
  );
}

export function resolvePhase1Raid(params: {
  rngState: number;
  elapsed: number;
  region: RegionId;
  civilians: number;
  soldiers: number;
  wallLevel: number;
  royalGrain: number;
  silver: number;
  examMode: boolean;
}): { report: RaidReport; nextRng: number } {
  const { elapsed, region, civilians, soldiers, wallLevel, royalGrain, silver, examMode } = params;
  const { bandit, nextRng: rng1 } = rollBanditType(params.rngState, region);
  const [baseMin, baseMax] = CONSTANTS.raid.base_force.v as [number, number];
  const [baseForce, rng2] = randInt(rng1, baseMin, baseMax);
  const banditForce = computeBanditForce(baseForce, elapsed, bandit.force_mul);

  const ourCfg = CONSTANTS.raid.our_force.v;
  const [randMin, randMax] = ourCfg.rand as [number, number];
  const [variance, rng3] = randFloat(rng2, randMin, randMax);
  const wallMul = 1 + ourCfg.wall_bonus_per_level * wallLevel;
  const rawOur = (soldiers + ourCfg.pop_ratio * civilians) * ourCfg.mul * variance * wallMul;
  const ourForce = floorSafe(rawOur);

  // A-10: tie -> defender wins
  const defended = ourForce >= banditForce;

  const raidTexts = TEXT_PHASE1.raid as Record<string, string>;
  const breakdown: BreakdownItem[] = [
    { key: 'bandit_base', label: `กำลังฐานโจร (${bandit.th})`, value: baseForce, kind: 'base' },
    { key: 'bandit_growth', label: `× ฤดูที่ผ่านไป (${elapsed} ฤดู)`, value: Number((1 + CONSTANTS.raid.growth_per_season.v * elapsed).toFixed(2)), kind: 'mul' },
    { key: 'bandit_type', label: `× ชนิดโจร (${bandit.th})`, value: bandit.force_mul, kind: 'mul' },
    { key: 'bandit_total', label: 'กำลังโจรรวม', value: banditForce, kind: 'total' },
    { key: 'our_base', label: `ทหาร ${soldiers} + 5% ของพลเรือน (${(civilians * ourCfg.pop_ratio).toFixed(1)})`, value: Number((soldiers + civilians * ourCfg.pop_ratio).toFixed(1)), kind: 'base' },
    { key: 'our_mul', label: '× ตัวคูณตั้งรับหมู่บ้าน', value: ourCfg.mul, kind: 'mul' },
    { key: 'our_wall', label: `× กำแพงระดับ ${wallLevel}`, value: Number(wallMul.toFixed(2)), kind: 'mul' },
    { key: 'our_rand', label: '× จังหวะปะทะ (0.80–1.20)', value: Number(variance.toFixed(2)), kind: 'mul' },
    { key: 'our_total', label: 'กำลังฝ่ายเรารวม', value: ourForce, kind: 'total' },
  ];

  if (defended) {
    const defCfg = CONSTANTS.raid.defended.v;
    const soldiersLost = examMode ? 0 : Math.min(soldiers, Math.abs(defCfg.soldiers));
    const textKey = bandit.text_key_win;
    return {
      report: {
        banditId: bandit.id,
        banditTh: bandit.th,
        banditZh: bandit.zh,
        banditForce,
        ourForce,
        defended: true,
        grainLost: 0,
        silverLost: 0,
        civiliansLost: 0,
        soldiersLost,
        approvalDelta: defCfg.approval,
        prestigeDelta: defCfg.prestige,
        textKey,
        text: raidTexts[textKey] ?? '',
        breakdown,
      },
      nextRng: rng3,
    };
  }

  const grainLost = royalGrain * bandit.grain_loss;
  const silverLost = silver * bandit.silver_loss;
  const civiliansLost = Math.min(civilians, Math.abs(CONSTANTS.raid.lost_civilians.v));
  const textKey = bandit.text_key_lose;
  const text = formatTemplate(raidTexts[textKey] ?? '', {
    ข้าว: Math.round(grainLost),
    เงิน: Math.round(silverLost),
  });

  return {
    report: {
      banditId: bandit.id,
      banditTh: bandit.th,
      banditZh: bandit.zh,
      banditForce,
      ourForce,
      defended: false,
      grainLost,
      silverLost,
      civiliansLost,
      soldiersLost: 0,
      approvalDelta: bandit.approval_delta,
      prestigeDelta: 0,
      textKey,
      text,
      breakdown,
    },
    nextRng: rng3,
  };
}
