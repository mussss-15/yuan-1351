import { CONSTANTS, UNITS_DATA } from './data';
import { clamp } from './math';
import { mulberry32Step, randFloat } from './rng';
import type {
  Beat1Snapshot,
  Beat2Choice,
  BreakdownItem,
  SeasonIndex,
  TacticId,
  TerrainId,
  UnitId,
} from './types';

const TACTIC_BEATS: Record<TacticId, TacticId> = {
  spear_wall: 'cavalry_charge',
  cavalry_charge: 'volley',
  volley: 'spear_wall',
};

export function getRLabel(r: number): string {
  for (const row of CONSTANTS.battle.r_labels.v) {
    if (row.below === null || r < row.below) return row.th;
  }
  return 'ขาดลอย';
}

export function computeDisciplineMul(discipline: number): number {
  const cfg = CONSTANTS.army.discipline.v;
  return cfg.mul_base + discipline * cfg.mul_per_point;
}

export function computeArmyStats(
  soldiers: Partial<Record<UnitId, number>>,
  discipline: number,
  generalMul = CONSTANTS.army.no_general_mul.v,
): {
  total: number;
  avgUnitPower: number;
  quality: number;
  comp: [number, number, number]; // [infantry, ranged, cavalry]
  shieldShare: number;
  rangedTier2Share: number;
  hunterBowShare: number;
} {
  let total = 0;
  let weightedPower = 0;
  let inf = 0;
  let rng = 0;
  let cav = 0;
  let shield = 0;
  let rangedT2 = 0;
  let hunterBow = 0;

  for (const u of UNITS_DATA.units) {
    const count = soldiers[u.id as UnitId] ?? 0;
    if (count <= 0) continue;
    total += count;
    weightedPower += count * u.power;
    if (u.unit_class === 'infantry') inf += count;
    else if (u.unit_class === 'ranged') rng += count;
    else if (u.unit_class === 'cavalry') cav += count;

    if (u.has_shield) shield += count;
    if (u.unit_class === 'ranged' && u.tier >= 2) rangedT2 += count;
    if (u.id === 'hunter_bow') hunterBow += count;
  }

  if (total <= 0) {
    return {
      total: 0,
      avgUnitPower: 0.6,
      quality: 0.6 * computeDisciplineMul(discipline) * generalMul,
      comp: [1, 0, 0],
      shieldShare: 0,
      rangedTier2Share: 0,
      hunterBowShare: 0,
    };
  }

  const avgUnitPower = weightedPower / total;
  const quality = avgUnitPower * computeDisciplineMul(discipline) * generalMul;
  return {
    total,
    avgUnitPower,
    quality,
    comp: [inf / total, rng / total, cav / total],
    shieldShare: shield / total,
    rangedTier2Share: rangedT2 / total,
    hunterBowShare: hunterBow / total,
  };
}

/**
 * Unit counter multiplier (BP§18), clamped to [0.75, 1.30].
 * Formula: 1 + 2 * sum(ourShare * enemyShare * effect)
 */
export function computeUnitCounter(params: {
  ourComp: [number, number, number];
  ourRangedTier2Share: number;
  ourHunterBowShare: number;
  enemyComp: [number, number, number];
  enemyShieldShare: number;
}): number {
  const [ourInf, _ourRng, ourCav] = params.ourComp;
  const [enInf, enRng, enCav] = params.enemyComp;
  const enUnshieldedInf = Math.max(0, enInf - params.enemyShieldShare);

  let sum = 0;
  // Spear/infantry vs cavalry: +30%
  sum += ourInf * enCav * 0.3;
  // Cavalry vs ranged/unshielded militia: +30%
  sum += ourCav * (enRng + enUnshieldedInf * 0.5) * 0.3;
  // Ranged tier 2-3 vs unshielded infantry: +25%
  sum += params.ourRangedTier2Share * enUnshieldedInf * 0.25;
  // Cavalry vs infantry spears: -25%
  sum += ourCav * enInf * -0.25;
  // Hunter bow vs shielded infantry: -20%
  sum += params.ourHunterBowShare * params.enemyShieldShare * -0.2;

  const [lo, hi] = CONSTANTS.battle.counter_clamp.v as [number, number];
  return clamp(1 + 2 * sum, lo, hi);
}

export function getCavalryTerrainMod(terrain: TerrainId): number {
  const map = CONSTANTS.battle.cavalry_terrain.v as Record<string, number>;
  return map[terrain] ?? 1.0; // A-33: river_basin and coast on land = 1.0
}

export function computeBattleR(params: {
  ourTroops: number;
  ourQuality: number;
  ourComp: [number, number, number];
  ourRangedTier2Share: number;
  ourHunterBowShare: number;
  ourMilitiaPower?: number;
  enemyTroops: number;
  enemyQuality: number;
  enemyComp: [number, number, number];
  enemyShieldShare: number;
  terrain: TerrainId;
  wallLevel: number;
  isPlayerDefender: boolean;
  readinessMul?: number;
}): { r: number; label: string; breakdown: BreakdownItem[] } {
  const counterOur = computeUnitCounter({
    ourComp: params.ourComp,
    ourRangedTier2Share: params.ourRangedTier2Share,
    ourHunterBowShare: params.ourHunterBowShare,
    enemyComp: params.enemyComp,
    enemyShieldShare: params.enemyShieldShare,
  });

  const cavMod = getCavalryTerrainMod(params.terrain);
  const ourCavTerrain = 1 + params.ourComp[2] * (cavMod - 1);
  const enCavTerrain = 1 + params.enemyComp[2] * (cavMod - 1);

  const wallMap = CONSTANTS.siege.wall_mul.v as Record<string, number>;
  const wallMul = wallMap[String(clamp(params.wallLevel, 0, 4))] ?? 1.0;
  const terrainMap = CONSTANTS.siege.terrain_mul.v as Record<string, number>;
  const terrainDefMul = terrainMap[params.terrain] ?? 1.0;
  const readiness = params.readinessMul ?? 1.0;

  let ourPower = (params.ourTroops * params.ourQuality + (params.ourMilitiaPower ?? 0)) * counterOur * ourCavTerrain;
  let enemyPower = params.enemyTroops * params.enemyQuality * enCavTerrain;

  if (params.isPlayerDefender) {
    ourPower *= wallMul * terrainDefMul;
  } else {
    ourPower *= readiness;
    enemyPower *= wallMul * terrainDefMul;
  }

  const r = enemyPower > 0 ? ourPower / enemyPower : 9.99;
  const breakdown: BreakdownItem[] = [
    { key: 'our_troops', label: `ทหารเรา ${params.ourTroops} × คุณภาพ ${params.ourQuality.toFixed(2)}`, value: Math.round(params.ourTroops * params.ourQuality), kind: 'base' },
    ...(params.ourMilitiaPower && params.ourMilitiaPower > 0
      ? [{ key: 'our_militia', label: 'กำลังทหารบ้านอาสา + คนเฝ้ายาม', value: Math.round(params.ourMilitiaPower), kind: 'add' as const }]
      : []),
    { key: 'counter', label: '× แก้ทางชนิดหน่วย', value: Number(counterOur.toFixed(2)), kind: 'mul' },
    ...(Math.abs(ourCavTerrain - 1) > 0.005
      ? [{ key: 'our_cav', label: '× ภูมิประเทศต่อทหารม้าเรา', value: Number(ourCavTerrain.toFixed(2)), kind: 'mul' as const }]
      : []),
    { key: 'our_total', label: 'พลังฝ่ายเรารวม', value: Math.round(ourPower), kind: 'total' },
    { key: 'en_troops', label: `กำลังศัตรู ${params.enemyTroops} × คุณภาพ ${params.enemyQuality.toFixed(2)}`, value: Math.round(params.enemyTroops * params.enemyQuality), kind: 'base' },
    { key: 'wall', label: `× กำแพงระดับ ${params.wallLevel} (${params.isPlayerDefender ? 'ฝ่ายเรา' : 'ฝ่ายรับ'})`, value: wallMul, kind: 'mul' },
    {
      key: 'terrain',
      label: `× ภูมิประเทศ (${
        (
          {
            plain: 'ที่ราบ',
            hill: 'เนินเขา',
            mountain: 'ภูเขา',
            river_basin: 'ลุ่มน้ำ',
            coast: 'ชายฝั่ง',
          } as Record<TerrainId, string>
        )[params.terrain]
      })`,
      value: terrainDefMul,
      kind: 'mul',
    },
    { key: 'en_total', label: 'พลังฝ่ายศัตรูรวม', value: Math.round(enemyPower), kind: 'total' },
    { key: 'r_final', label: 'อัตราส่วนกำลัง R', value: Number(r.toFixed(2)), kind: 'total' },
  ];

  return { r, label: getRLabel(r), breakdown };
}

export function getAllowedTactics(comp: [number, number, number]): Record<TacticId, boolean> {
  const minShare = CONSTANTS.battle.tactic_min_unit_share.v;
  const allowed: Record<TacticId, boolean> = {
    spear_wall: comp[0] >= minShare,
    volley: comp[1] >= minShare,
    cavalry_charge: comp[2] >= minShare,
  };
  if (!allowed.spear_wall && !allowed.volley && !allowed.cavalry_charge) {
    allowed.spear_wall = true;
  }
  return allowed;
}

export function rollEnemyTactic(
  rngState: number,
  weights: [number, number, number], // [cavalry_charge%, spear_wall%, volley%] per BP§15.2 & NPC§5.4 (บุก/ตั้ง/ยิง)
): { tactic: TacticId; nextRng: number } {
  const [u, nextRng] = mulberry32Step(rngState);
  const total = weights[0] + weights[1] + weights[2];
  const p0 = weights[0] / total;
  const p1 = weights[1] / total;
  if (u < p0) return { tactic: 'cavalry_charge', nextRng };
  if (u < p0 + p1) return { tactic: 'spear_wall', nextRng };
  return { tactic: 'volley', nextRng };
}

/**
 * BP§18 Beat 1 — exact ★ formula verified against BP§26 Exam 2 & docs/sim/original/bat.py.
 */
export function resolveBeat1(params: {
  r: number;
  ourMorale: number;
  enemyMorale: number;
  ourTactic: TacticId;
  enemyTactic: TacticId;
  shieldVolleyProtected?: boolean;
}): Beat1Snapshot {
  const tmCfg = CONSTANTS.battle.tactic_mul.v;
  const b1 = CONSTANTS.battle.beat1.v;
  const b2 = CONSTANTS.battle.beat2.v;

  let tacticMul = tmCfg.draw;
  let outcome: 'win' | 'draw' | 'lose' = 'draw';
  if (TACTIC_BEATS[params.ourTactic] === params.enemyTactic) {
    tacticMul = tmCfg.win;
    outcome = 'win';
  } else if (TACTIC_BEATS[params.enemyTactic] === params.ourTactic) {
    outcome = 'lose';
    // BP§18: shield infantry >= 40% reduces loss against volley to 0.85 instead of 0.75
    tacticMul =
      params.enemyTactic === 'volley' && params.shieldVolleyProtected
        ? CONSTANTS.battle.shield_volley.v.mul
        : tmCfg.lose;
  }

  const r1 = params.r * tacticMul;
  const ourLossRate = Math.min(b1.loss_cap, b1.loss_base * Math.pow(1 / r1, b1.loss_exp));
  const enemyLossRate = Math.min(b1.loss_cap, b1.loss_base * Math.pow(r1, b1.loss_exp));

  const ourMoraleAfter = Math.max(
    5,
    params.ourMorale - ourLossRate * 100 + (outcome === 'lose' ? b1.lose_tactic_morale : 0),
  );
  const enemyMoraleAfter = Math.max(
    5,
    params.enemyMorale - enemyLossRate * 100 + (outcome === 'win' ? b1.lose_tactic_morale : 0),
  );

  const r2 = params.r * ((1 - ourLossRate) / (1 - enemyLossRate));
  const baseV = Math.pow(r2, b2.r2_exp) * Math.pow(ourMoraleAfter / enemyMoraleAfter, b2.morale_exp);

  const [rMin, rMax] = b2.rand as [number, number];
  const winThreshold = b2.win_at / baseV;
  const winProbAdvance = clamp((rMax - winThreshold) / (rMax - rMin), 0, 1);

  return {
    ourTactic: params.ourTactic,
    enemyTactic: params.enemyTactic,
    tacticMul,
    outcome,
    r1,
    ourLossRate,
    enemyLossRate,
    ourMoraleAfter,
    enemyMoraleAfter,
    r2,
    baseV,
    winProbAdvance,
  };
}

/**
 * BP§18 Beat 2 — exact ★ formula + A-08 choices.
 */
export function resolveBeat2(params: {
  beat1: Beat1Snapshot;
  choice: Beat2Choice;
  ourCavalryShare: number;
  rngState: number;
}): {
  won: boolean;
  vScore: number;
  ourTotalLossRate: number;
  enemyTotalLossRate: number;
  nextRng: number;
} {
  const b2 = CONSTANTS.battle.beat2.v;
  const choices = CONSTANTS.battle.choices.v;

  if (params.choice === 'retreat') {
    const extraUs = params.ourCavalryShare >= 0.2 ? choices.retreat.lose.us_if_cavalry_20 : choices.retreat.lose.us;
    return {
      won: false,
      vScore: 0,
      ourTotalLossRate: clamp(params.beat1.ourLossRate + extraUs, 0, 0.9),
      enemyTotalLossRate: params.beat1.enemyLossRate,
      nextRng: params.rngState,
    };
  }

  let rMin = b2.rand[0]!;
  let rMax = b2.rand[1]!;
  let vMul = 1.0;

  if (params.choice === 'all_in') {
    vMul = choices.all_in.v_mul;
  } else if (params.choice === 'gamble') {
    rMin = choices.gamble.rand[0]!;
    rMax = choices.gamble.rand[1]!;
  }

  const [roll, nextRng] = randFloat(params.rngState, rMin, rMax);
  const vScore = params.beat1.baseV * vMul * roll;
  const won = vScore >= b2.win_at;

  const table = choices[params.choice];
  const outcomeRates = won ? table.win : table.lose;
  const ourTotalLossRate = clamp(params.beat1.ourLossRate + outcomeRates.us, 0, 0.95);
  const enemyTotalLossRate = clamp(params.beat1.enemyLossRate + outcomeRates.enemy, 0, 0.95);

  return {
    won,
    vScore,
    ourTotalLossRate,
    enemyTotalLossRate,
    nextRng,
  };
}

export function computeInitialMorale(discipline: number, season: SeasonIndex, isAttacker: boolean): number {
  let m = CONSTANTS.battle.morale_start.v;
  if (discipline > 60) m += CONSTANTS.battle.morale_mod.v.discipline_over_60;
  else if (discipline < 30) m += CONSTANTS.battle.morale_mod.v.discipline_under_30;
  if (season === 3 && isAttacker) m += CONSTANTS.battle.weather.v.winter_attacker_morale;
  return clamp(m, 10, 100);
}
