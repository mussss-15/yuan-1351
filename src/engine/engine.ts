import {
  BANDITS_DATA,
  BUILDINGS_DATA,
  CONSTANTS,
  SEASON_NAMES,
  SEASON_SHORT_TH,
  TEXT_PHASE1,
  TRAITS_DATA,
  UNITS_DATA,
  getBuildingDef,
  getEthnicity,
  getOccupation,
  getRegion,
  getUnitDef,
} from './data';
import { clamp, floorSafe } from './math';
import { mulberry32Step, randFloat, randInt } from './rng';
import { formatTemplate, resolvePhase1Raid, rollBanditType } from './bandits';
import {
  computeArmyStats,
  computeBattleR,
  computeInitialMorale,
  resolveBeat1,
  resolveBeat2,
  rollEnemyTactic,
} from './battle';
import {
  computeBanditChiefRecruitChance,
  generateBanditChief,
  getLocalNodesForRegion,
  isNodeReachable,
} from './localMap';
import {
  REGION_SPECIALTY_GOOD,
  computeMarketQuote,
  getBanknoteValueRate,
  getCaravanRouteInfo,
} from './market';
import {
  buildEventModal,
  getRegionalDisasterForRegion,
  pickTownsfolkQuote,
  rollNextSeasonEvent,
} from './events';
import type {
  ActiveBattleState,
  BreakdownItem,
  BuildJob,
  BuildingId,
  CreateStateOptions,
  CropType,
  EngineOptions,
  GameAction,
  GameEvent,
  GameState,
  GrainTaxRate,
  OmenKind,
  RaidReport,
  ReliefPolicy,
  RiotReport,
  SeasonIndex,
  SeasonReport,
  StageId,
  TacticId,
  TitleId,
  TradeTaxRate,
  UnitId,
  WarningItem,
  WeatherKind,
} from './types';

export const STAGE1_BUILDINGS: readonly BuildingId[] = ['granary', 'irrigation', 'wall', 'barracks'];
export const STAGE2_BUILDINGS: readonly BuildingId[] = [...STAGE1_BUILDINGS, 'market', 'watchtower', 'workshop'];
export const STAGE3_BUILDINGS: readonly BuildingId[] = [...STAGE2_BUILDINGS, 'mine_smelter', 'armory', 'stable'];

export function getUnlockedBuildings(stage: StageId): readonly BuildingId[] {
  if (stage <= 1) return STAGE1_BUILDINGS;
  if (stage === 2) return STAGE2_BUILDINGS;
  return STAGE3_BUILDINGS;
}

function cloneState(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

export function totalSoldiers(state: Pick<GameState, 'soldiers'>): number {
  return Object.values(state.soldiers).reduce((a, b) => a + (b ?? 0), 0);
}

export function standingSoldiers(state: Pick<GameState, 'soldiers'>): number {
  let sum = 0;
  for (const [uid, cnt] of Object.entries(state.soldiers)) {
    if (!cnt) continue;
    const def = getUnitDef(uid);
    if (def.counts_in_cap) sum += cnt;
  }
  return sum;
}

function applySoldierCasualties(soldiers: Partial<Record<UnitId, number>>, totalLost: number): number {
  const entries = Object.entries(soldiers)
    .filter(([, v]) => (v ?? 0) > 0)
    .sort(([a], [b]) => a.localeCompare(b)) as Array<[UnitId, number]>;
  const curTotal = entries.reduce((s, [, v]) => s + v, 0);
  if (curTotal <= 0 || totalLost <= 0) return 0;

  const targetLoss = Math.min(curTotal, Math.max(0, Math.round(totalLost)));
  let remaining = targetLoss;
  let actualLost = 0;

  for (let i = 0; i < entries.length; i++) {
    const [uid, cnt] = entries[i]!;
    const share = i === entries.length - 1 ? remaining : Math.min(cnt, Math.floor((cnt / curTotal) * targetLoss));
    const loss = Math.min(cnt, remaining, share);
    soldiers[uid] = cnt - loss;
    remaining -= loss;
    actualLost += loss;
  }
  // Distribute any leftover 1-2 casualties deterministically from largest unit
  if (remaining > 0) {
    const bySize = entries
      .map(([uid]) => [uid, soldiers[uid] ?? 0] as [UnitId, number])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    for (const [uid, cnt] of bySize) {
      if (remaining <= 0) break;
      const take = Math.min(cnt, remaining);
      soldiers[uid] = cnt - take;
      remaining -= take;
      actualLost += take;
    }
  }
  return actualLost;
}

export function computeK(civilians: number): number {
  return Math.max(CONSTANTS.commands.k_min.v, civilians / CONSTANTS.commands.k_divisor.v);
}

export function computeWorkforce(civilians: number, soldiers: number, relief: ReliefPolicy): number {
  const base = CONSTANTS.population.workforce_ratio.v * (civilians + soldiers) - soldiers;
  const mul = relief === 'ration75' ? CONSTANTS.food.relief_policies.v.ration75.workforce_mul : 1.0;
  return Math.max(0, base * mul);
}

export function computeGranaryCap(civilians: number, granaryLevel: number): number {
  return civilians * (CONSTANTS.treasury.granary_cap_base.v + CONSTANTS.treasury.granary_cap_per_level.v * granaryLevel);
}

export function getBuildingCost(
  state: GameState,
  buildingId: BuildingId,
  options?: EngineOptions,
): { silver: number; materials: number; seasons: number; laborRequired: number; targetLevel: number; maxLevel: number } {
  const def = getBuildingDef(buildingId);
  const queued = state.buildQueue.filter((j) => j.buildingId === buildingId).length;
  const current = state.buildings[buildingId] ?? 0;
  const targetLevel = current + queued + 1;
  const maxLevel = options?.examMode ? 5 : Math.min(state.stage, CONSTANTS.building_rules.max_level_abs.v, def.max_level);

  if (options?.examMode) {
    return {
      silver: def.silver,
      materials: def.materials,
      seasons: def.seasons,
      laborRequired: 0,
      targetLevel,
      maxLevel,
    };
  }

  const K = computeK(state.civilians);
  const occ = getOccupation(state.player.occupation);
  const costMul = occ.building_cost_mul ?? 1.0;
  return {
    silver: def.silver * targetLevel * K * costMul,
    materials: def.materials * targetLevel * K * costMul,
    seasons: def.seasons,
    laborRequired: CONSTANTS.building_rules.labor_points.v * K * targetLevel,
    targetLevel,
    maxLevel,
  };
}

export function computeGrainBuyPrice(
  state: GameState,
  amount: number,
  options?: EngineOptions,
): { unitPrice: number; totalCost: number; depthLimit: number; breakdown: BreakdownItem[] } {
  const seasonName = SEASON_NAMES[state.season]!;
  const base = CONSTANTS.market.grain_base_price.v;
  const seasonMul = CONSTANTS.market.grain_season_mul.v[seasonName];
  const regMul = options?.examMode ? 1.0 : CONSTANTS.market.region_mul.v[state.player.region].grain;
  const spreadBuy = CONSTANTS.market.spread_split.v.buy;
  const tradeTaxMul = state.policy.tradeTax === 5 ? CONSTANTS.treasury.trade_tax.v['5'].buy_price : 1.0;

  const baseUnit = base * seasonMul * regMul * spreadBuy * tradeTaxMul;
  const marketLv = state.buildings.market ?? 0;
  const depthLimit =
    CONSTANTS.market.depth_x_civilians.v *
    state.civilians *
    (1 + marketLv * CONSTANTS.market.depth_per_market_level.v);

  if (options?.examMode || amount <= 0 || depthLimit <= 0) {
    return {
      unitPrice: baseUnit,
      totalCost: amount * baseUnit,
      depthLimit,
      breakdown: [
        { key: 'base', label: 'ราคาฐานข้าว', value: base, kind: 'base' },
        { key: 'season', label: `× ฤดู (${SEASON_SHORT_TH[state.season]})`, value: seasonMul, kind: 'mul' },
        { key: 'region', label: '× ตัวคูณภูมิภาค', value: regMul, kind: 'mul' },
        { key: 'spread', label: '× ส่วนต่างซื้อ (+5%)', value: spreadBuy, kind: 'mul' },
      ],
    };
  }

  const spentBefore = state.counters.buyValueThisSeason;
  const baseTradeValue = amount * baseUnit;
  const avgValue = spentBefore + baseTradeValue * 0.5;
  const excessSteps = Math.max(0, Math.floor(avgValue / depthLimit));
  const depthMul = 1 + excessSteps * CONSTANTS.market.depth_step_penalty.v;
  const effectiveUnit = baseUnit * depthMul;

  const breakdown: BreakdownItem[] = [
    { key: 'base', label: 'ราคาฐานข้าว', value: base, kind: 'base' },
    { key: 'season', label: `× ฤดู (${SEASON_SHORT_TH[state.season]})`, value: seasonMul, kind: 'mul' },
    { key: 'region', label: `× ภูมิภาค (${getRegion(state.player.region).th})`, value: regMul, kind: 'mul' },
    { key: 'spread', label: '× ส่วนต่างซื้อ (A-12)', value: spreadBuy, kind: 'mul' },
  ];
  if (tradeTaxMul !== 1) {
    breakdown.push({ key: 'trade_tax', label: '× ภาษีการค้า 5% (ลด 5%)', value: tradeTaxMul, kind: 'mul' });
  }
  if (depthMul > 1) {
    breakdown.push({
      key: 'depth',
      label: `× เกินเพดานตลาด D (${Math.round(depthLimit)} ตำลึง)`,
      value: Number(depthMul.toFixed(2)),
      kind: 'mul',
    });
  }
  breakdown.push({ key: 'unit', label: 'ราคาต่อหน่วยสุทธิ', value: Number(effectiveUnit.toFixed(3)), kind: 'total' });

  return {
    unitPrice: effectiveUnit,
    totalCost: amount * effectiveUnit,
    depthLimit,
    breakdown,
  };
}

function rollWeatherAndOmen(rngState: number): { weather: WeatherKind; omen: OmenKind; omenVariantIdx: number; nextRng: number } {
  const [u1, rng1] = mulberry32Step(rngState);
  const wTable = CONSTANTS.farming.weather.v;
  const order: WeatherKind[] = ['good', 'normal', 'bad', 'disaster'];
  let acc = 0;
  let weather: WeatherKind = 'normal';
  for (const w of order) {
    acc += wTable[w].p;
    if (u1 < acc) {
      weather = w;
      break;
    }
  }

  const trueOmen: OmenKind = weather === 'good' ? 'good' : weather === 'normal' ? 'unclear' : 'bad';
  const [u2, rng2] = mulberry32Step(rng1);
  let omen: OmenKind = trueOmen;
  let rng3 = rng2;
  if (u2 >= CONSTANTS.labor.omen_accuracy.v) {
    const others = (['good', 'unclear', 'bad'] as OmenKind[]).filter((x) => x !== trueOmen);
    const [pickIdx, nextR] = randInt(rng2, 0, others.length - 1);
    omen = others[pickIdx]!;
    rng3 = nextR;
  }
  const [variantIdx, rng4] = randInt(rng3, 0, 3);
  return { weather, omen, omenVariantIdx: variantIdx, nextRng: rng4 };
}

function effectiveWeatherMul(weather: WeatherKind, crop: CropType, irrigationLevel: number): number {
  let w = CONSTANTS.farming.weather.v[weather].mul;
  if (crop === 'hardy' && w < 1) {
    w = 1 - (1 - w) * CONSTANTS.farming.crops.v.hardy.weather_loss_mul;
  }
  if (w < 1 && irrigationLevel > 0) {
    const cut = Math.min(
      CONSTANTS.farming.irrigation_loss_cut_max.v,
      CONSTANTS.farming.irrigation_loss_cut_per_level.v * irrigationLevel,
    );
    w = 1 - (1 - w) * (1 - cut);
  }
  return w;
}

export function computeHarvestExamStep(params: {
  civilians: number;
  soldiers: number;
  land: number;
  farmRatio: number;
  fertility: number;
  weatherMul: number;
  irrigationLevel: number;
  crop: 'staple' | 'hardy';
  grainTaxRate: GrainTaxRate;
  quotaRate: number;
  characterFarmMul: number;
  ironShortage: boolean;
}) {
  const workforce = computeWorkforce(params.civilians, params.soldiers, 'fill');
  const farmers = workforce * params.farmRatio;
  const sownArea = Math.min(farmers, params.land);
  const cropYield = CONSTANTS.farming.crops.v[params.crop].yield;
  const irrYieldMul = 1 + CONSTANTS.farming.irrigation_yield_per_level.v * params.irrigationLevel;
  const toolMul = params.ironShortage ? 1 + CONSTANTS.farming.tool_shortage_yield.v : 1.0;
  const harvest = sownArea * cropYield * params.fertility * irrYieldMul * 1.0 * 1.0 * params.weatherMul * params.characterFarmMul * toolMul;
  const grainTax = harvest * (params.grainTaxRate / 100);
  const royalQuotaGrain = grainTax * params.quotaRate;
  const netRoyalGrain = grainTax - royalQuotaGrain;
  const civGrainGain = harvest - grainTax;

  return {
    workforce,
    farmers,
    sownArea,
    harvest,
    grainTax,
    royalQuotaGrain,
    netRoyalGrain,
    civGrainGain,
  };
}

export function createInitialState(seed: number, options?: CreateStateOptions): GameState {
  const examMode = Boolean(options?.examMode);
  const start = CONSTANTS.start.village.v;
  const premade = CONSTANTS.start.phase1_premade.v;
  const pOver = options?.player;
  const region = pOver?.region ?? options?.region ?? (premade.region as GameState['player']['region']);
  const regDef = getRegion(region);
  const ethId = (pOver?.ethnicity ?? premade.ethnicity) as GameState['player']['ethnicity'];
  const occId = (pOver?.occupation ?? premade.occupation) as GameState['player']['occupation'];
  const eth = getEthnicity(ethId);
  const occ = getOccupation(occId);

  const initialRng = seed >>> 0;
  const rolled = rollWeatherAndOmen(initialRng);

  let rngCursor = rolled.nextRng;
  let denChiefs: GameState['localMap']['denChiefs'] = {};
  if (!examMode) {
    const c5 = generateBanditChief(rngCursor, 'forest_bandits', region);
    const c6 = generateBanditChief(c5.nextRng, 'deserters', region);
    denChiefs = { 5: c5.chief, 6: c6.chief };
    rngCursor = c6.nextRng;
  }

  const startCivilians = start.civilians;
  const startSoldiers = start.soldiers + (examMode ? 0 : (occ.start_bonus.soldiers ?? 0));
  const startApproval = examMode ? start.approval_base : eth.approval_start;
  const startLoyalty = eth.loyalty_start;
  const startDiscipline = CONSTANTS.start.discipline.v + (examMode ? 0 : (occ.start_discipline_bonus ?? 0));
  const startPrestige = start.prestige + (examMode ? 0 : (occ.start_bonus.prestige ?? 0));
  const startSilver = start.silver + (examMode ? 0 : (occ.start_bonus.silver ?? 0));
  const startCivGrain = start.civ_grain + (examMode ? 0 : (occ.start_bonus.civ_grain ?? 0));
  const startGrainTax = options?.grainTax ?? (CONSTANTS.treasury.grain_tax_default.v as GrainTaxRate);
  const startTradeTax = options?.tradeTax ?? (CONSTANTS.treasury.trade_tax_default.v as TradeTaxRate);
  const springPreset = CONSTANTS.labor.presets.v.spring_sow as [number, number, number, number, number];

  const zeroBuildings: Record<BuildingId, number> = {
    granary: 0,
    irrigation: 0,
    wall: 0,
    barracks: 0,
    market: 0,
    watchtower: 0,
    workshop: 0,
    mine_smelter: 0,
    armory: 0,
    stable: 0,
  };

  const gender = (pOver?.gender ?? premade.gender) as 'male' | 'female';
  const chronicle: GameState['chronicle'] = [];
  if (!examMode && gender === 'female') {
    // NPC§2.2: single opening sentence for female protagonist
    chronicle.push({
      year: CONSTANTS.time.start_year.v,
      season: 0,
      code: 'CH_OPEN_FEMALE',
      iconZh: '印',
      text: 'ใบไม้ผลิ 1351: ถือตราประจำตำแหน่งแทนบิดาที่ล้มป่วยเสียชีวิตกลางทาง',
    });
  }

  return {
    seed: seed >>> 0,
    rngState: rngCursor,
    year: CONSTANTS.time.start_year.v,
    season: 0,
    elapsed: 0,
    stage: 1,
    stage2UpgradeSeasonsLeft: 0,
    player: {
      nameTh: pOver?.nameTh ?? premade.name_th,
      nameZh: pOver?.nameZh ?? premade.name_zh,
      banner: pOver?.banner ?? premade.banner,
      gender,
      ethnicity: ethId,
      occupation: occId,
      region,
      homeCity: pOver?.homeCity ?? regDef.home_city,
      portraitIdx: pOver?.portraitIdx ?? 0,
      sublineTh: pOver?.sublineTh,
    },
    civilians: startCivilians,
    soldiers: { spear_militia: startSoldiers },
    discipline: startDiscipline,
    stock: {
      civ_grain: startCivGrain,
      royal_grain: start.royal_grain,
      silver: startSilver,
      banknotes: 0,
      materials: start.materials,
      iron: start.iron,
      weapons: start.weapons,
      horses: 0,
      silk: 0,
      salt: 0,
      tea: 0,
      dried_fish: 0,
    },
    land: start.land,
    pendingLand: 0,
    crop: {
      type: 'staple',
      sownArea: 0,
      careFactor: 1,
      hiddenWeather: rolled.weather,
      omen: rolled.omen,
      omenVariantIdx: rolled.omenVariantIdx,
      ironShortage: false,
      earlyHarvestCollected: 0,
      earlyTaxCollected: 0,
    },
    laborPct: [...springPreset] as [number, number, number, number, number],
    miningMode: [100, 0],
    craftMode: 'general',
    policy: {
      grainTax: startGrainTax,
      tradeTax: startTradeTax,
      relief: 'fill',
      quota: 'full',
    },
    buildings: { ...zeroBuildings },
    silverSpent: { ...zeroBuildings },
    buildQueue: [],
    commandsLeft: CONSTANTS.commands.per_stage.v['1'],
    counters: {
      freeBuyUsedThisSeason: false,
      buyValueThisSeason: 0,
      goodwillUsedThisYear: 0,
      emergencyLevyCooldown: 0,
      riotCalmSeasons: 0,
      raidsTotal: 0,
      raidsDefended: 0,
      battlesTotal: 0,
      battlesWon: 0,
      end12Dismissed: false,
      mercenariesHiredThisSeason: 0,
    },
    localMap: {
      ownedNodes: [1],
      clearedDens: [],
      denChiefs,
      banditSweepSeasonsLeft: 0,
      attackedThisSeason: false,
      returnedChief: null,
    },
    pendingBattle: null,
    pendingRaidChoice: null,
    pendingChiefChoice: null,
    pendingEvent: null,
    dam1351Status: !examMode && region === 'central_plains' ? 'available' : 'none',
    politics: {
      status: 'A',
      courtRank: null,
      activeDecree: null,
      titlesEarned: [],
      equippedTitles: [],
      missedQuotaStreak: 0,
      blacklisted: false,
      punitiveEta: 0,
      punitiveCooldown: 0,
      taxWaivedThisYear: false,
      disasterSurvivedStreak: 0,
      highTaxYearsStreak: 0,
      overArmySeasonsStreak: 0,
      warCaravansCompleted: 0,
      ruthlessActsCount: 0,
      credibility: 50,
    },
    market: {
      seasonPriceRand: 1.0,
      prevGrainBuyPrice: 0.55,
      regionalSurge: 0,
      caravans: [],
      nextCaravanId: 1,
      caravanHaltSeasons: 0,
      portHaltSeasons: 0,
      lastCaravanSummary: null,
    },
    events: {
      cooldowns: {},
      lastQuoteIdx: {},
      canalLaborCutSeasons: 0,
      refugeeRaidBoostSeasons: 0,
      epidemicBoostSeasons: 0,
      blizzardWinterOverride: false,
      locustHarvestOverride: false,
      lastDisasterBanner: null,
    },
    approval: startApproval,
    loyalty: startLoyalty,
    prestige: startPrestige,
    merit: CONSTANTS.start.merit.v,
    history: {
      tradeTaxLast4: [],
      grainTaxThisYear: 0,
      defaultsInRow: 0,
      popBySeason: [startCivilians],
      shortageLog: [],
      lastVillageHeadVariant: -1,
    },
    ledger: {
      startPop: startCivilians,
      birthsAndMigration: 0,
      starveDeaths: 0,
      famineFlee: 0,
      lowApprovalFlee: 0,
      raidDeaths: 0,
      riotDeaths: 0,
      approvalLossByCause: {
        POP_TAX: 0,
        POP_HUNGER: 0,
        POP_LEVY: 0,
        POP_RATION: 0,
        POP_EMERG: 0,
        POP_TRADE: 0,
        POP_RAID: 0,
      },
    },
    chronicle,
    lastReport: null,
    outcome: null,
  };
}

export function canEditTax(state: GameState): boolean {
  return state.season === 3 || state.elapsed === 0;
}

export function getUnitRecruitInfo(state: GameState, unitId: UnitId) {
  const def = getUnitDef(unitId);
  const eth = getEthnicity(state.player.ethnicity);
  const SStanding = standingSoldiers(state);
  const hardCap = floorSafe(state.civilians * CONSTANTS.population.standing_army_hard_cap.v);

  const isRebel = state.politics.status === 'C';
  let speedMul = 1.0;
  if (isRebel) speedMul *= 1.5;
  if (state.politics.activeDecree === 'mobilize') speedMul *= 1.5;
  if (state.politics.equippedTitles.includes('frontier_rebel')) speedMul *= 1.2;

  const maxPerCmd = Math.max(
    CONSTANTS.army.recruit_per_command.v.min,
    floorSafe(state.civilians * CONSTANTS.army.recruit_per_command.v.x_civilians * speedMul),
  );

  let unlocked = true;
  let lockReason = '';
  if (def.tier >= 2 && unitId !== 'mercenaries' && (state.buildings.barracks ?? 0) < 1) {
    unlocked = false;
    lockReason = 'ต้องมีค่ายทหารระดับ 1';
  } else if (def.unit_class === 'cavalry' && (state.buildings.stable ?? 0) < 1) {
    unlocked = false;
    lockReason = 'ต้องมีคอกม้าระดับ 1';
  } else if (unitId === 'mercenaries' && state.stage < 2) {
    unlocked = false;
    lockReason = 'ปลดล็อกขั้น 2 (ป้อม)';
  }

  let maxCount = maxPerCmd;
  if (unitId === 'mercenaries') {
    const mercCap = Math.max(0, floorSafe(state.civilians * CONSTANTS.army.mercenary_cap_x_civilians.v) - state.counters.mercenariesHiredThisSeason);
    maxCount = Math.min(maxPerCmd, mercCap);
  } else {
    maxCount = Math.min(maxPerCmd, Math.max(0, hardCap - SStanding));
  }

  const overFree = def.counts_in_cap && (SStanding + maxCount) / Math.max(1, state.civilians) > CONSTANTS.population.standing_army_free_ratio.v;
  const overMul = overFree ? CONSTANTS.population.over_free_recruit_cost_mul.v : 1.0;
  const ethMul = unitId === 'mercenaries' ? (eth.mercenary_cost_mul ?? 1.0) : (eth.recruit_cost_mul ?? 1.0);
  const rebelCostMul = isRebel ? 0.8 : 1.0;
  const cpCostMul = state.player.region === 'central_plains' ? 0.8 : 1.0;
  const titleCostMul = state.politics.equippedTitles.includes('hidden_fang_wolf') ? 0.9 : 1.0;
  const decreeCostMul = state.politics.activeDecree === 'abolish_caste' ? 1.1 : 1.0;
  const silverPerUnit = def.silver * ethMul * overMul * rebelCostMul * cpCostMul * titleCostMul * decreeCostMul;

  return {
    def,
    unlocked,
    lockReason,
    maxCount,
    hardCap,
    overFree,
    silverPerUnit,
    weaponsPerUnit: def.weapons,
    materialsPerUnit: def.materials,
    horsesPerUnit: def.horses,
  };
}

function buildActiveBattle(params: {
  state: GameState;
  context: ActiveBattleState['context'];
  targetNodeId?: number;
  locationTh: string;
  terrain: ActiveBattleState['terrain'];
  wallLevel: number;
  isPlayerDefender: boolean;
  enemyNameTh: string;
  enemyNameZh: string;
  enemyTroops: number;
  enemyQuality: number;
  enemyMorale: number;
  enemyComp: [number, number, number];
  enemyTacticWeights: [number, number, number];
  enemyShieldShare: number;
  enemyMookKind: ActiveBattleState['enemySide']['mookKind'];
  enemyBanditId?: string;
}): ActiveBattleState {
  const { state } = params;
  const ourStats = computeArmyStats(state.soldiers, state.discipline);
  let ourMilitiaCount = 0;
  let ourMilitiaPower = 0;
  if (params.isPlayerDefender) {
    const W = computeWorkforce(state.civilians, totalSoldiers(state), state.policy.relief);
    const guardWorkers = (W * state.laborPct[4]) / 100;
    ourMilitiaCount = floorSafe(
      state.civilians * CONSTANTS.population.militia_ratio.v + guardWorkers * CONSTANTS.population.guard_worker_as_militia.v,
    );
    ourMilitiaPower = ourMilitiaCount * CONSTANTS.population.militia_power.v;
  }

  const rCalc = computeBattleR({
    ourTroops: ourStats.total,
    ourQuality: ourStats.quality,
    ourComp: ourStats.comp,
    ourRangedTier2Share: ourStats.rangedTier2Share,
    ourHunterBowShare: ourStats.hunterBowShare,
    ourMilitiaPower,
    enemyTroops: params.enemyTroops,
    enemyQuality: params.enemyQuality,
    enemyComp: params.enemyComp,
    enemyShieldShare: params.enemyShieldShare,
    terrain: params.terrain,
    wallLevel: params.wallLevel,
    isPlayerDefender: params.isPlayerDefender,
  });

  const ourMorale = computeInitialMorale(state.discipline, state.season, !params.isPlayerDefender);

  return {
    context: params.context,
    targetNodeId: params.targetNodeId,
    locationTh: params.locationTh,
    terrain: params.terrain,
    wallLevel: params.wallLevel,
    isPlayerDefender: params.isPlayerDefender,
    r: rCalc.r,
    rLabel: rCalc.label,
    rBreakdown: rCalc.breakdown,
    ourSide: {
      nameTh: state.player.nameTh,
      nameZh: state.player.banner,
      troops: ourStats.total,
      militia: ourMilitiaCount,
      quality: ourStats.quality,
      morale: ourMorale,
      comp: ourStats.comp,
      tacticWeights: [34, 33, 33],
      mookKind: 'militia',
    },
    enemySide: {
      nameTh: params.enemyNameTh,
      nameZh: params.enemyNameZh,
      troops: params.enemyTroops,
      quality: params.enemyQuality,
      morale: params.enemyMorale,
      comp: params.enemyComp,
      tacticWeights: params.enemyTacticWeights,
      mookKind: params.enemyMookKind,
      banditId: params.enemyBanditId,
    },
    intelLevel: state.buildings.watchtower ?? 0,
    shieldVolleyProtected: ourStats.shieldShare >= CONSTANTS.battle.shield_volley.v.shield_share,
    phase: 'beat1',
  };
}

function finalizeBattleOutcome(
  next: GameState,
  battle: ActiveBattleState,
  won: boolean,
  ourLossRate: number,
  enemyLossRate: number,
  choice: 'advance' | 'all_in' | 'gamble' | 'retreat',
  vScore: number,
  events: GameEvent[],
): void {
  const ourTotal = totalSoldiers(next);
  const ourLost = applySoldierCasualties(next.soldiers, floorSafe(ourTotal * ourLossRate));
  const enemyLost = floorSafe(battle.enemySide.troops * enemyLossRate);

  next.counters.battlesTotal += 1;
  let rewardsText = '';

  if (won) {
    next.counters.battlesWon += 1;
    next.discipline = clamp(next.discipline + CONSTANTS.army.discipline.v.win, 0, 100);
    const underdog = battle.r < 0.9;
    const prestigeGain = underdog
      ? CONSTANTS.politics.prestige_changes.v.win_disadvantaged
      : CONSTANTS.politics.prestige_changes.v.win;
    next.prestige = clamp(next.prestige + prestigeGain, 0, 100);

    if (underdog) {
      next.chronicle.unshift({
        year: next.year,
        season: next.season,
        code: 'CH_UNDERDOG',
        iconZh: '勝',
        text: `${SEASON_SHORT_TH[next.season]} ${next.year}: สู้ทั้งที่เป็นรอง ชนะที่${battle.locationTh}`,
      });
    }

    if (battle.context === 'attack_node' && battle.targetNodeId !== undefined) {
      const nodes = getLocalNodesForRegion(next.player.region);
      const node = nodes.find((n) => n.id === battle.targetNodeId);
      if (node && !next.localMap.ownedNodes.includes(node.id)) {
        next.localMap.ownedNodes.push(node.id);
        const parts: string[] = [];
        if (node.pop > 0) {
          const addedLand = Math.round(node.pop * 0.65);
          const addedGrain = node.pop * 3;
          next.civilians += node.pop;
          next.land += addedLand;
          next.stock.civ_grain += addedGrain;
          if (next.season === 1 || next.season === 2) {
            next.crop.sownArea = Math.min(next.land, next.crop.sownArea + Math.round(addedLand * 0.55));
          }
          parts.push(`พลเรือน +${node.pop.toLocaleString()} · ที่นา +${addedLand.toLocaleString()}`);
        }
        if (node.id === 3) {
          const bonusLand = Math.round(next.land * 0.15);
          next.land += bonusLand;
          parts.push(`โบนัสที่นา +${bonusLand} แปลง (+15%)`);
        }
        if (node.id === 5) {
          next.localMap.clearedDens.push(5);
          next.prestige = clamp(next.prestige + 4, 0, 100);
          next.stock.silver += 60;
          if (next.politics.status === 'A') next.merit += 10;
          parts.push(`บารมี +4 · เงิน +60${next.politics.status === 'A' ? ' · ผลงาน +10' : ''} · โอกาสโจรปล้น ×0.7`);
          const chief = next.localMap.denChiefs[5];
          if (chief) {
            next.pendingChiefChoice = {
              chief,
              source: 'den_5',
              recruitChancePct: Math.round(computeBanditChiefRecruitChance(next.prestige) * 100),
            };
          }
        }
        if (node.id === 6) {
          next.localMap.clearedDens.push(6);
          next.prestige = clamp(next.prestige + 8, 0, 100);
          next.stock.silver += 250;
          next.stock.weapons += 60;
          if (next.politics.status === 'A') next.merit += 25;
          parts.push(`บารมี +8 · เงิน +250 · อาวุธ +60${next.politics.status === 'A' ? ' · ผลงาน +25' : ''} · โอกาสโจรปล้น ×0.5`);
          const chief = next.localMap.denChiefs[6];
          if (chief) {
            next.pendingChiefChoice = {
              chief,
              source: 'den_6',
              recruitChancePct: Math.round(computeBanditChiefRecruitChance(next.prestige) * 100),
            };
          }
        }
        if (node.id === 7) {
          // A-23 & NPC§11: Phase 2 fallback gives +10 soldiers instead of general
          next.soldiers.spear_militia = (next.soldiers.spear_militia ?? 0) + 10;
          parts.push('ทหารหอกบ้าน +10 คน (แทนแม่ทัพในเฟส 2)');
        }
        if (node.id === 8) {
          parts.push('มูลค่าการค้า +25%');
        }
        if (node.id === 9) {
          parts.push('ผลผลิตทรัพยากรถิ่น +50%');
        }
        if (node.id === 10) {
          parts.push('ยึดที่ว่าการอำเภอ (เงื่อนไขขั้น 3)');
        }
        rewardsText = parts.join(' · ');
        next.chronicle.unshift({
          year: next.year,
          season: next.season,
          code: 'CH_CITY_GAIN',
          iconZh: '旗',
          text: `${SEASON_SHORT_TH[next.season]} ${next.year}: ธงของท่านขึ้นเหนือ${node.th}`,
        });
        events.push({ type: 'node_annexed', payload: { nodeId: node.id } });
      }
    } else if (battle.context === 'bandit_sweep') {
      const cfg = CONSTANTS.commands.bandit_sweep.v;
      next.localMap.banditSweepSeasonsLeft = cfg.duration_seasons;
      next.prestige = clamp(next.prestige + cfg.prestige, 0, 100);
      next.counters.raidsDefended += 1;
      rewardsText = `โอกาสโจรปล้นลดครึ่ง ${cfg.duration_seasons} ฤดู · บารมี +${cfg.prestige + prestigeGain}`;
    } else if (battle.context === 'stage3_raid') {
      next.approval = clamp(next.approval + 1, 0, 100);
      next.counters.raidsDefended += 1;
      rewardsText = 'กันโจรขั้น 3 ได้สำเร็จ · ความนิยม +1';
    } else if (battle.context === 'punitive_force') {
      next.prestige = clamp(next.prestige + 10, 0, 100);
      next.politics.punitiveCooldown = 6;
      next.chronicle.unshift({
        year: next.year,
        season: next.season,
        code: 'CH_PUNITIVE_WIN',
        iconZh: '勝',
        text: `${SEASON_SHORT_TH[next.season]} ${next.year}: ตีทัพปราบหยวนแตกพ่าย บารมี +10 ราชสำนักเว้นส่งทัพ 6 ฤดู`,
      });
      rewardsText = 'ตีทัพปราบหยวนแตกพ่าย! บารมี +10 · หยวนเว้น 6 ฤดู';
    }

    // Immediate Stage 2 -> Stage 3 promotion check (BP§10)
    if (
      next.stage === 2 &&
      next.localMap.ownedNodes.includes(10) &&
      next.localMap.ownedNodes.length >= 6 &&
      next.prestige >= 20
    ) {
      next.stage = 3;
      next.chronicle.unshift({
        year: next.year,
        season: next.season,
        code: 'CH_RANK',
        iconZh: '升',
        text: `${SEASON_SHORT_TH[next.season]} ${next.year}: ครองที่ว่าการอำเภอครบเงื่อนไข ยกฐานะขึ้นเป็นขั้น 3 เมืองอำเภอ`,
      });
      events.push({ type: 'stage_promoted', payload: { stage: 3 } });
      rewardsText = `${rewardsText}${rewardsText ? ' · ' : ''}เลื่อนเป็นขั้น 3 เมืองอำเภอ!`;
    }

    events.push({ type: 'battle_won', payload: { location: battle.locationTh } });
  } else {
    next.prestige = clamp(next.prestige + CONSTANTS.politics.prestige_changes.v.lose_battle, 0, 100);
    if (battle.context === 'stage3_raid') {
      const bDef = BANDITS_DATA.types.find((b) => b.id === battle.enemySide.banditId) ?? BANDITS_DATA.types[1]!;
      const gLost = next.stock.royal_grain * bDef.grain_loss;
      const sLost = next.stock.silver * bDef.silver_loss;
      next.stock.royal_grain = Math.max(0, next.stock.royal_grain - gLost);
      next.stock.silver = Math.max(0, next.stock.silver - sLost);
      next.approval = clamp(next.approval - 4, 0, 100);
      next.civilians = Math.max(0, next.civilians - 5);
      rewardsText = `ถูกปล้น: ข้าวหลวง −${Math.round(gLost)} · เงิน −${Math.round(sLost)} · พลเรือน −5`;
    }
    events.push({ type: choice === 'retreat' ? 'battle_retreated' : 'battle_lost', payload: { location: battle.locationTh } });
  }

  battle.phase = 'resolved';
  battle.result = {
    won,
    choice,
    ourTotalLossRate: ourLossRate,
    enemyTotalLossRate: enemyLossRate,
    ourSoldiersLost: ourLost,
    enemyTroopsLost: enemyLost,
    vScore,
    summaryText:
      choice === 'retreat'
        ? `ถอยทัพเป็นระเบียบ เสียทหาร ${ourLost} คน`
        : won
          ? `ชนะศึกที่${battle.locationTh}! เราเสีย ${ourLost} คน · ศัตรูเสีย ${enemyLost} คน`
          : `พ่ายศึกที่${battle.locationTh} เราเสีย ${ourLost} คน · ศัตรูเสีย ${enemyLost} คน`,
    rewardsText,
  };
}

export function applyAction(
  state: GameState,
  action: GameAction,
  options?: EngineOptions,
): { state: GameState; events: GameEvent[]; error?: string } {
  const next = cloneState(state);
  const events: GameEvent[] = [];

  const deny = (error: string) => ({
    state,
    events: [{ type: 'action_denied' as const, payload: { error } }],
    error,
  });

  if (state.outcome && state.outcome.kind === 'defeat') {
    return deny('เกมจบแล้ว');
  }

  switch (action.type) {
    case 'dismiss_end12': {
      next.outcome = null;
      next.counters.end12Dismissed = true;
      events.push({ type: 'action_applied' });
      return { state: next, events };
    }

    case 'set_labor': {
      const sum = action.pct.reduce((a, b) => a + b, 0);
      if (action.pct.some((v) => v < 0 || !Number.isFinite(v)) || Math.abs(sum - 100) > 0.01) {
        return deny('สัดส่วนแรงงานต้องรวมกันได้ 100%');
      }
      next.laborPct = [...action.pct] as [number, number, number, number, number];
      events.push({ type: 'action_applied' });
      return { state: next, events };
    }

    case 'apply_preset': {
      const preset =
        action.preset === 'war'
          ? (CONSTANTS.labor.preset_war.v as [number, number, number, number, number])
          : (CONSTANTS.labor.presets.v[action.preset] as [number, number, number, number, number]);
      next.laborPct = [...preset] as [number, number, number, number, number];
      events.push({ type: 'action_applied' });
      return { state: next, events };
    }

    case 'set_mining_mode': {
      const [m, i] = action.mode;
      if (m + i !== 100 || ![0, 50, 100].includes(m)) {
        return deny('โหมดไม้-แร่ไม่ถูกต้อง');
      }
      next.miningMode = [m, i];
      events.push({ type: 'action_applied' });
      return { state: next, events };
    }

    case 'set_craft_mode': {
      next.craftMode = action.mode;
      events.push({ type: 'action_applied' });
      return { state: next, events };
    }

    case 'set_crop': {
      if (state.season !== 0) {
        return deny('เลือกพืชได้เฉพาะฤดูใบไม้ผลิ');
      }
      if (action.crop === 'cash_crop' && (state.buildings.market ?? 0) < 1) {
        return deny('พืชเงินสดต้องมีตลาดระดับ 1 (ปลดล็อกขั้น 2)');
      }
      next.crop.type = action.crop;
      events.push({ type: 'action_applied' });
      return { state: next, events };
    }

    case 'set_relief': {
      next.policy.relief = action.policy;
      events.push({ type: 'action_applied' });
      return { state: next, events };
    }

    case 'set_tax': {
      if (!canEditTax(state)) {
        return deny('ตั้งภาษีได้เฉพาะฤดูหนาว (หรือใบไม้ผลิปีแรก)');
      }
      if (action.grainTax !== undefined) {
        if (!CONSTANTS.treasury.grain_tax_rates.v.includes(action.grainTax)) {
          return deny('อัตราภาษีข้าวไม่ถูกต้อง');
        }
        next.policy.grainTax = action.grainTax;
      }
      if (action.tradeTax !== undefined) {
        if (![5, 10, 20, 35].includes(action.tradeTax)) {
          return deny('อัตราภาษีการค้าไม่ถูกต้อง');
        }
        next.policy.tradeTax = action.tradeTax;
      }
      events.push({ type: 'action_applied' });
      return { state: next, events };
    }

    case 'buy_grain': {
      const isFree = !state.counters.freeBuyUsedThisSeason;
      if (!isFree && state.commandsLeft < 1) {
        return deny('สิทธิ์ซื้อฟรีหมดแล้ว และคำสั่งหมดแล้วสำหรับฤดูนี้');
      }
      if (!Number.isFinite(action.amount) || action.amount <= 0) {
        return deny('จำนวนข้าวต้องมากกว่า 0');
      }
      const quote = computeGrainBuyPrice(state, action.amount, options);
      if (quote.totalCost > state.stock.silver + 1e-9) {
        return deny('เงินไม่พอซื้อข้าวจำนวนนี้');
      }
      next.stock.silver = Math.max(0, next.stock.silver - quote.totalCost);
      next.stock.royal_grain += action.amount;
      if (isFree) {
        next.counters.freeBuyUsedThisSeason = true;
      } else {
        next.commandsLeft -= 1;
      }
      next.counters.buyValueThisSeason += quote.totalCost;
      events.push({ type: 'grain_bought', payload: { amount: action.amount, cost: quote.totalCost } });
      return { state: next, events };
    }

    case 'start_build': {
      const unlocked = options?.examMode ? STAGE3_BUILDINGS : getUnlockedBuildings(state.stage);
      if (!unlocked.includes(action.buildingId)) {
        return deny(`อาคารนี้ยังไม่ปลดล็อกในขั้น ${state.stage}`);
      }
      if (state.commandsLeft < 1) {
        return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      }
      if (state.buildQueue.some((j) => j.buildingId === action.buildingId)) {
        return deny('อาคารนี้อยู่ในคิวก่อสร้างแล้ว');
      }
      const cost = getBuildingCost(state, action.buildingId, options);
      if (cost.targetLevel > cost.maxLevel) {
        return deny(`ขั้น ${state.stage} สร้างได้สูงสุดระดับ ${cost.maxLevel}`);
      }
      if (state.stock.silver < cost.silver - 1e-9) return deny('เงินไม่พอ');
      if (state.stock.materials < cost.materials - 1e-9) return deny('วัสดุไม่พอ');

      next.stock.silver = Math.max(0, next.stock.silver - cost.silver);
      next.stock.materials = Math.max(0, next.stock.materials - cost.materials);
      next.silverSpent[action.buildingId] = (next.silverSpent[action.buildingId] ?? 0) + cost.silver;
      next.commandsLeft -= 1;
      const job: BuildJob = {
        buildingId: action.buildingId,
        targetLevel: cost.targetLevel,
        seasonsLeft: cost.seasons,
        laborDone: 0,
        laborRequired: cost.laborRequired,
        silverCost: cost.silver,
        materialsCost: cost.materials,
      };
      next.buildQueue.push(job);
      events.push({ type: 'build_started', payload: { buildingId: action.buildingId, targetLevel: cost.targetLevel } });
      return { state: next, events };
    }

    case 'demolish_building': {
      const current = state.buildings[action.buildingId] ?? 0;
      if (current < 1) return deny('ไม่มีอาคารนี้ให้รื้อ');
      const def = getBuildingDef(action.buildingId);
      const K = computeK(state.civilians);
      const refund = def.materials * current * K * CONSTANTS.building_rules.demolish_refund_materials.v;
      next.buildings[action.buildingId] = current - 1;
      next.silverSpent[action.buildingId] = Math.max(
        0,
        (next.silverSpent[action.buildingId] ?? 0) * ((current - 1) / current),
      );
      next.stock.materials += refund;
      events.push({ type: 'build_demolished', payload: { buildingId: action.buildingId, refund } });
      return { state: next, events };
    }

    case 'clear_land': {
      if (state.commandsLeft < 1) return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      const cfg = CONSTANTS.commands.clear_land.v;
      const K = options?.examMode ? 1 : computeK(state.civilians);
      const silverCost = cfg.silver_x_k * K;
      const matCost = cfg.materials_x_k * K;
      if (state.stock.silver < silverCost - 1e-9) return deny('เงินไม่พอ');
      if (state.stock.materials < matCost - 1e-9) return deny('วัสดุไม่พอ');
      const landGain = state.civilians * cfg.land_x_civilians;
      next.stock.silver = Math.max(0, next.stock.silver - silverCost);
      next.stock.materials = Math.max(0, next.stock.materials - matCost);
      next.commandsLeft -= 1;
      if (options?.examMode) next.land += landGain;
      else next.pendingLand += landGain;
      events.push({ type: 'land_cleared', payload: { landGain } });
      return { state: next, events };
    }

    case 'recruit_spear': {
      return applyAction(state, { type: 'recruit_unit', unitId: 'spear_militia', count: action.count }, options);
    }

    case 'recruit_unit': {
      if (state.commandsLeft < 1) return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      const count = Math.floor(action.count);
      if (count <= 0) return deny('จำนวนเกณฑ์ต้องมากกว่า 0');
      const info = getUnitRecruitInfo(state, action.unitId);
      if (!info.unlocked) return deny(info.lockReason || 'หน่วยนี้ยังไม่ปลดล็อก');
      if (count > info.maxCount) {
        return deny(`เกณฑ์ได้สูงสุด ${info.maxCount} คนในครั้งนี้`);
      }

      const silverCost = count * info.silverPerUnit;
      const weaponsCost = count * info.weaponsPerUnit;
      const matCost = count * info.materialsPerUnit;
      const horseCost = count * info.horsesPerUnit;

      if (state.stock.silver < silverCost - 1e-9) return deny('เงินไม่พอเกณฑ์ทหาร');
      if (state.stock.weapons < weaponsCost - 1e-9) return deny('อาวุธไม่พอ');
      if (state.stock.materials < matCost - 1e-9) return deny('วัสดุไม่พอ');
      if (state.stock.horses < horseCost - 1e-9) return deny('ม้าไม่พอ');

      next.stock.silver = Math.max(0, next.stock.silver - silverCost);
      next.stock.weapons = Math.max(0, next.stock.weapons - weaponsCost);
      next.stock.materials = Math.max(0, next.stock.materials - matCost);
      next.stock.horses = Math.max(0, next.stock.horses - horseCost);

      const prevTotal = totalSoldiers(state);
      const newTotal = prevTotal + count;
      const newDisc = CONSTANTS.army.discipline.v.new + (state.buildings.barracks > 0 ? 5 : 0);
      next.discipline = newTotal > 0 ? (state.discipline * prevTotal + newDisc * count) / newTotal : newDisc;
      next.soldiers[action.unitId] = (next.soldiers[action.unitId] ?? 0) + count;
      if (action.unitId === 'mercenaries') {
        next.counters.mercenariesHiredThisSeason += count;
      }
      next.commandsLeft -= 1;
      events.push({ type: 'recruited', payload: { unitId: action.unitId, count, cost: silverCost } });
      return { state: next, events };
    }

    case 'upgrade_unit': {
      if (state.commandsLeft < 1) return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      if ((state.buildings.barracks ?? 0) < 1) return deny('ต้องมีค่ายทหารระดับ 1 จึงจะอัปเกรดหน่วยได้');
      const validPairs: Record<string, UnitId> = {
        spear_militia: 'spear_shield',
        hunter_bow: 'crossbow',
        scout_cavalry: 'lancer_horse_archer',
      };
      if (validPairs[action.fromUnit] !== action.toUnit) return deny('สายอัปเกรดหน่วยไม่ถูกต้อง');
      const have = state.soldiers[action.fromUnit] ?? 0;
      const maxUp = Math.max(1, floorSafe(totalSoldiers(state) * CONSTANTS.army.upgrade_share_per_command.v));
      const count = Math.min(have, maxUp, Math.floor(action.count));
      if (count <= 0) return deny('ไม่มีหน่วยให้อัปเกรด');

      const fromDef = getUnitDef(action.fromUnit);
      const toDef = getUnitDef(action.toUnit);
      const dSilver = Math.max(0, toDef.silver - fromDef.silver) * count;
      const dWeapons = Math.max(0, toDef.weapons - fromDef.weapons) * count;
      const dMat = Math.max(0, toDef.materials - fromDef.materials) * count;
      const dHorses = Math.max(0, toDef.horses - fromDef.horses) * count;

      if (state.stock.silver < dSilver - 1e-9) return deny('เงินไม่พออัปเกรด');
      if (state.stock.weapons < dWeapons - 1e-9) return deny('อาวุธไม่พออัปเกรด');
      if (state.stock.materials < dMat - 1e-9) return deny('วัสดุไม่พออัปเกรด');
      if (state.stock.horses < dHorses - 1e-9) return deny('ม้าไม่พออัปเกรด');

      next.stock.silver = Math.max(0, next.stock.silver - dSilver);
      next.stock.weapons = Math.max(0, next.stock.weapons - dWeapons);
      next.stock.materials = Math.max(0, next.stock.materials - dMat);
      next.stock.horses = Math.max(0, next.stock.horses - dHorses);
      next.soldiers[action.fromUnit] = have - count;
      next.soldiers[action.toUnit] = (next.soldiers[action.toUnit] ?? 0) + count;
      next.commandsLeft -= 1;
      events.push({ type: 'recruited', payload: { upgraded: count, toUnit: action.toUnit } });
      return { state: next, events };
    }

    case 'train_army': {
      if (state.commandsLeft < 1) return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      if (totalSoldiers(state) <= 0) return deny('ไม่มีทหารให้ฝึก');
      const gain = state.season === 3 ? CONSTANTS.army.discipline.v.train_winter : CONSTANTS.army.discipline.v.train;
      next.discipline = clamp(state.discipline + gain, 0, 100);
      next.commandsLeft -= 1;
      events.push({ type: 'trained', payload: { gain } });
      return { state: next, events };
    }

    case 'persuade_node': {
      if (state.commandsLeft < 1) return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      if (!isNodeReachable(state.localMap.ownedNodes, action.nodeId)) {
        return deny('ต้องยึดจุดที่ติดกันก่อนจึงจะเกลี้ยกล่อมจุดนี้ได้');
      }
      const node = getLocalNodesForRegion(state.player.region).find((n) => n.id === action.nodeId);
      if (!node || !node.persuade) return deny('จุดนี้ไม่สามารถเกลี้ยกล่อมได้');

      let silverPay = 0;
      const reqP = node.persuade.prestige ?? 0;
      const reqA = node.persuade.approval ?? 0;
      const canByPrestige = state.prestige >= reqP && state.approval >= reqA;
      const canBySilver =
        node.persuade.or_silver_x_civilians !== undefined &&
        state.stock.silver + 1e-9 >= state.civilians * node.persuade.or_silver_x_civilians;

      if (!canByPrestige && !canBySilver) {
        return deny(`เงื่อนไขไม่ครบ (ต้องการบารมี ${reqP}${reqA > 0 ? ` และความนิยม ${reqA}` : ''})`);
      }
      if (!canByPrestige && canBySilver && node.persuade.or_silver_x_civilians) {
        silverPay = state.civilians * node.persuade.or_silver_x_civilians;
        next.stock.silver = Math.max(0, next.stock.silver - silverPay);
      }

      next.commandsLeft -= 1;
      next.localMap.ownedNodes.push(node.id);
      if (node.pop > 0) {
        const addedLand = Math.round(node.pop * 0.65);
        const addedGrain = node.pop * 3;
        next.civilians += node.pop;
        next.land += addedLand;
        next.stock.civ_grain += addedGrain;
        if (next.season === 1 || next.season === 2) {
          next.crop.sownArea = Math.min(next.land, next.crop.sownArea + Math.round(addedLand * 0.55));
        }
      }
      if (node.id === 3) next.land += Math.round(next.land * 0.15);
      if (node.id === 7) next.soldiers.spear_militia = (next.soldiers.spear_militia ?? 0) + 10;

      next.chronicle.unshift({
        year: next.year,
        season: next.season,
        code: 'CH_CITY_GAIN',
        iconZh: '旗',
        text: `${SEASON_SHORT_TH[next.season]} ${next.year}: เกลี้ยกล่อม${node.th}เข้าร่วมสำเร็จ (+${node.pop.toLocaleString()} คน)`,
      });

      if (
        next.stage === 2 &&
        next.localMap.ownedNodes.includes(10) &&
        next.localMap.ownedNodes.length >= 6 &&
        next.prestige >= 20
      ) {
        next.stage = 3;
        next.chronicle.unshift({
          year: next.year,
          season: next.season,
          code: 'CH_RANK',
          iconZh: '升',
          text: `${SEASON_SHORT_TH[next.season]} ${next.year}: ครองที่ว่าการอำเภอครบเงื่อนไข ยกฐานะขึ้นเป็นขั้น 3 เมืองอำเภอ`,
        });
        events.push({ type: 'stage_promoted', payload: { stage: 3 } });
      }

      events.push({ type: 'node_annexed', payload: { nodeId: node.id, silverPay } });
      return { state: next, events };
    }

    case 'attack_node': {
      if (state.pendingBattle) return deny('ยังมีศึกที่ค้างอยู่');
      if (state.commandsLeft < 1) return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      if (state.localMap.attackedThisSeason) return deny('กองทัพบุกได้ 1 ครั้งต่อฤดู (BP§4)');
      if (totalSoldiers(state) <= 0) return deny('ไม่มีทหารสำหรับออกศึก');
      if (!isNodeReachable(state.localMap.ownedNodes, action.nodeId)) {
        return deny('ต้องยึดจุดที่ติดกันก่อนจึงจะเดินทัพไปจุดนี้ได้');
      }
      const node = getLocalNodesForRegion(state.player.region).find((n) => n.id === action.nodeId);
      if (!node) return deny('ไม่พบจุดเป้าหมาย');

      next.commandsLeft -= 1;
      next.localMap.attackedThisSeason = true;

      const isBandit = node.kind === 'bandit';
      if (!isBandit) {
        // BP§11: attacking non-bandit node under Yuan lowers loyalty by -15
        next.loyalty = clamp(next.loyalty + CONSTANTS.politics.local_attack_yuan_node_loyalty.v, 0, 100);
      }

      let enemyComp: [number, number, number] = [0.7, 0.25, 0.05];
      let enemyTactics: [number, number, number] = [30, 45, 25];
      let enemyMorale = 55;
      let enemyShieldShare = node.kind === 'stronghold' || node.kind === 'district_office' ? 0.5 : 0.2;
      let enemyNameTh = node.th;
      let enemyNameZh = node.zh;
      let enemyBanditId: string | undefined;

      if (isBandit) {
        const bKey = node.id === 5 ? 'forest_bandits' : 'deserters';
        const bDef = BANDITS_DATA.types.find((b) => b.id === bKey)!;
        const chief = next.localMap.denChiefs[node.id];
        enemyNameTh = chief ? `${chief.alias} (${node.th})` : node.th;
        enemyNameZh = bDef.zh;
        enemyComp = [bDef.battle!.comp[0]! / 100, bDef.battle!.comp[1]! / 100, bDef.battle!.comp[2]! / 100];
        enemyTactics = bDef.battle!.tactics as [number, number, number];
        enemyMorale = bDef.battle!.morale;
        enemyShieldShare = 0.1;
        enemyBanditId = bKey;
      }

      next.pendingBattle = buildActiveBattle({
        state: next,
        context: 'attack_node',
        targetNodeId: node.id,
        locationTh: node.th,
        terrain: node.terrain,
        wallLevel: node.wall,
        isPlayerDefender: false,
        enemyNameTh,
        enemyNameZh,
        enemyTroops: node.defense,
        enemyQuality: node.defenderQuality,
        enemyMorale,
        enemyComp,
        enemyTacticWeights: enemyTactics,
        enemyShieldShare,
        enemyMookKind: isBandit ? 'bandit' : 'garrison',
        enemyBanditId,
      });

      events.push({ type: 'battle_started', payload: { nodeId: node.id } });
      return { state: next, events };
    }

    case 'bandit_sweep': {
      if (state.pendingBattle) return deny('ยังมีศึกที่ค้างอยู่');
      if (state.commandsLeft < 1) return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      if (state.localMap.attackedThisSeason) return deny('กองทัพออกศึกได้ 1 ครั้งต่อฤดู');
      if (totalSoldiers(state) <= 0) return deny('ไม่มีทหารสำหรับออกกวาดล้างโจร');

      next.commandsLeft -= 1;
      next.localMap.attackedThisSeason = true;

      const { bandit, nextRng } = rollBanditType(next.rngState, next.player.region);
      const [base, rng2] = randInt(nextRng, 22, 42);
      next.rngState = rng2;
      const bDef = BANDITS_DATA.types.find((b) => b.id === bandit.id) ?? BANDITS_DATA.types[1]!;
      const bBattle =
        bDef.id === 'raider_mobile' && bDef.variants
          ? bDef.variants.horse.regions.includes(next.player.region)
            ? bDef.variants.horse.battle
            : bDef.variants.water.battle
          : bDef.battle!;

      const homeNode = getLocalNodesForRegion(next.player.region)[0]!;
      const troops = floorSafe(base * (1 + 0.04 * next.elapsed) * bandit.force_mul);

      next.pendingBattle = buildActiveBattle({
        state: next,
        context: 'bandit_sweep',
        locationTh: `เขตรอบ${homeNode.th}`,
        terrain: homeNode.terrain,
        wallLevel: 0,
        isPlayerDefender: false,
        enemyNameTh: bandit.th,
        enemyNameZh: bandit.zh,
        enemyTroops: troops,
        enemyQuality: bBattle.quality,
        enemyMorale: bBattle.morale,
        enemyComp: [bBattle.comp[0]! / 100, bBattle.comp[1]! / 100, bBattle.comp[2]! / 100],
        enemyTacticWeights: bBattle.tactics as [number, number, number],
        enemyShieldShare: 0.1,
        enemyMookKind: 'bandit',
        enemyBanditId: bandit.id,
      });

      events.push({ type: 'battle_started', payload: { sweep: true } });
      return { state: next, events };
    }

    case 'battle_beat1': {
      const battle = next.pendingBattle;
      if (!battle || battle.phase !== 'beat1') return deny('ไม่ได้อยู่ในจังหวะเลือกกลยุทธ์');
      const { tactic: enemyTactic, nextRng } = rollEnemyTactic(next.rngState, battle.enemySide.tacticWeights);
      next.rngState = nextRng;

      const snap = resolveBeat1({
        r: battle.r,
        ourMorale: battle.ourSide.morale,
        enemyMorale: battle.enemySide.morale,
        ourTactic: action.tactic,
        enemyTactic,
        shieldVolleyProtected: battle.shieldVolleyProtected,
      });
      battle.beat1 = snap;
      battle.ourSide.morale = snap.ourMoraleAfter;
      battle.enemySide.morale = snap.enemyMoraleAfter;
      battle.phase = 'beat2';

      events.push({
        type: 'battle_beat1',
        payload: {
          ourTactic: action.tactic,
          enemyTactic,
          outcome: snap.outcome,
        },
      });
      return { state: next, events };
    }

    case 'battle_beat2': {
      const battle = next.pendingBattle;
      if (!battle || battle.phase !== 'beat2' || !battle.beat1) return deny('ไม่ได้อยู่ในจังหวะตัดสินศึก');
      const res2 = resolveBeat2({
        beat1: battle.beat1,
        choice: action.choice,
        ourCavalryShare: battle.ourSide.comp[2],
        rngState: next.rngState,
      });
      next.rngState = res2.nextRng;
      finalizeBattleOutcome(
        next,
        battle,
        res2.won,
        res2.ourTotalLossRate,
        res2.enemyTotalLossRate,
        action.choice,
        res2.vScore,
        events,
      );
      return { state: next, events };
    }

    case 'battle_auto_resolve': {
      const battle = next.pendingBattle;
      if (!battle || battle.phase !== 'beat1') return deny('ไม่ได้อยู่ในหน้ารบ');
      if (battle.r < CONSTANTS.battle.auto_resolve_r.v) return deny('ตัดสินอัตโนมัติได้เมื่อ R ถึง 1.50 ขึ้นไป');
      const snap = resolveBeat1({
        r: battle.r,
        ourMorale: battle.ourSide.morale,
        enemyMorale: battle.enemySide.morale,
        ourTactic: 'spear_wall',
        enemyTactic: 'spear_wall', // BP§18: auto-resolve uses draw tactic + advance
      });
      battle.beat1 = snap;
      const res2 = resolveBeat2({
        beat1: snap,
        choice: 'advance',
        ourCavalryShare: battle.ourSide.comp[2],
        rngState: next.rngState,
      });
      next.rngState = res2.nextRng;
      finalizeBattleOutcome(
        next,
        battle,
        res2.won,
        res2.ourTotalLossRate,
        res2.enemyTotalLossRate,
        'advance',
        res2.vScore,
        events,
      );
      return { state: next, events };
    }

    case 'battle_dismiss': {
      if (!next.pendingBattle || next.pendingBattle.phase !== 'resolved') return deny('ศึกยังไม่จบ');
      next.pendingBattle = null;
      events.push({ type: 'action_applied' });
      return { state: next, events };
    }

    case 'resolve_raid_option': {
      const pr = next.pendingRaidChoice;
      if (!pr) return deny('ไม่มีทางเลือกก่อนรบโจร');
      next.pendingRaidChoice = null;

      if (action.useOption && pr.canUseOption) {
        if (pr.optionKind === 'hungry_grain') {
          next.stock.royal_grain = Math.max(0, next.stock.royal_grain - 40);
          next.civilians += 10;
          next.chronicle.unshift({
            year: next.year,
            season: next.season,
            code: 'RAID_OPT_HUNGRY',
            iconZh: '糧',
            text: `${SEASON_SHORT_TH[next.season]} ${next.year}: แจกข้าวหลวง 40 ให้ชาวนาอดอยาก ไม่ต้องรบ ได้พลเรือน +10`,
          });
        } else if (pr.optionKind === 'deserter_bribe') {
          next.stock.silver = Math.max(0, next.stock.silver - 40);
          next.soldiers.spear_militia = (next.soldiers.spear_militia ?? 0) + 8;
          next.loyalty = clamp(next.loyalty - 3, 0, 100);
          next.chronicle.unshift({
            year: next.year,
            season: next.season,
            code: 'RAID_OPT_DESERT',
            iconZh: '兵',
            text: `${SEASON_SHORT_TH[next.season]} ${next.year}: จ่าย 40 ตำลึงรับทหารหนีทัพเข้ากอง (+8 คน)`,
          });
        } else if (pr.optionKind === 'mobile_wall') {
          const loss = next.stock.royal_grain * 0.1;
          next.stock.royal_grain = Math.max(0, next.stock.royal_grain - loss);
          next.chronicle.unshift({
            year: next.year,
            season: next.season,
            code: 'RAID_OPT_WALL',
            iconZh: '牆',
            text: `${SEASON_SHORT_TH[next.season]} ${next.year}: ปิดประตูเข้ากำแพงรับ${pr.banditTh} เสียข้าวหลวง ${Math.round(loss)} ไม่เสียเงินหรือคน`,
          });
        } else if (pr.optionKind === 'salt_buy') {
          next.stock.silver = Math.max(0, next.stock.silver - 30);
          next.approval = clamp(next.approval + 2, 0, 100);
          next.loyalty = clamp(next.loyalty - 4, 0, 100);
          next.chronicle.unshift({
            year: next.year,
            season: next.season,
            code: 'RAID_OPT_SALT',
            iconZh: '鹽',
            text: `${SEASON_SHORT_TH[next.season]} ${next.year}: ซื้อเกลือเถื่อน 30 ตำลึง ความนิยม +2`,
          });
        }
        events.push({ type: 'action_applied' });
        return { state: next, events };
      }

      // Chose to fight!
      if (next.stage >= 3) {
        const bDef = BANDITS_DATA.types.find((b) => b.id === pr.banditId) ?? BANDITS_DATA.types[1]!;
        const bBattle =
          bDef.id === 'raider_mobile' && bDef.variants
            ? bDef.variants.horse.regions.includes(next.player.region)
              ? bDef.variants.horse.battle
              : bDef.variants.water.battle
            : bDef.battle!;
        const homeNode = getLocalNodesForRegion(next.player.region)[0]!;
        next.pendingBattle = buildActiveBattle({
          state: next,
          context: 'stage3_raid',
          locationTh: homeNode.th,
          terrain: homeNode.terrain,
          wallLevel: next.buildings.wall,
          isPlayerDefender: true,
          enemyNameTh: pr.banditTh,
          enemyNameZh: pr.banditZh,
          enemyTroops: pr.banditForce,
          enemyQuality: bBattle.quality,
          enemyMorale: bBattle.morale,
          enemyComp: [bBattle.comp[0]! / 100, bBattle.comp[1]! / 100, bBattle.comp[2]! / 100],
          enemyTacticWeights: bBattle.tactics as [number, number, number],
          enemyShieldShare: 0.1,
          enemyMookKind: 'bandit',
          enemyBanditId: pr.banditId,
        });
        events.push({ type: 'battle_started', payload: { raid: true } });
        return { state: next, events };
      }

      // Stage 1-2 shortcut raid fight
      const { report, nextRng } = resolvePhase1Raid({
        rngState: next.rngState,
        elapsed: Math.max(1, next.elapsed),
        region: next.player.region,
        civilians: next.civilians,
        soldiers: totalSoldiers(next),
        wallLevel: next.buildings.wall,
        royalGrain: next.stock.royal_grain,
        silver: next.stock.silver,
        examMode: false,
      });
      next.rngState = nextRng;
      if (report.defended) {
        next.counters.raidsDefended += 1;
        next.approval = clamp(next.approval + report.approvalDelta, 0, 100);
        next.prestige = clamp(next.prestige + report.prestigeDelta, 0, 100);
        applySoldierCasualties(next.soldiers, report.soldiersLost);
        events.push({ type: 'raid_defended' });
      } else {
        next.stock.royal_grain = Math.max(0, next.stock.royal_grain - report.grainLost);
        next.stock.silver = Math.max(0, next.stock.silver - report.silverLost);
        next.approval = clamp(next.approval + report.approvalDelta, 0, 100);
        next.civilians = Math.max(0, next.civilians - report.civiliansLost);
        next.ledger.raidDeaths += report.civiliansLost;
        events.push({ type: 'raid_lost' });
      }
      if (next.lastReport) next.lastReport.raid = report;
      return { state: next, events };
    }

    case 'resolve_chief_choice': {
      const pc = next.pendingChiefChoice;
      if (!pc) return deny('ไม่มีหัวหน้าโจรให้ตัดสินใจ');
      next.pendingChiefChoice = null;
      const rules = BANDITS_DATA.chief_rules;

      if (action.choice === 'execute') {
        next.prestige = clamp(next.prestige + rules.execute_prestige, 0, 100);
        next.chronicle.unshift({
          year: next.year,
          season: next.season,
          code: 'CHIEF_EXEC',
          iconZh: '斬',
          text: `${SEASON_SHORT_TH[next.season]} ${next.year}: ประหารหัวหน้าโจร "${pc.chief.alias}" (${pc.chief.realNameTh}) บารมี +${rules.execute_prestige}`,
        });
      } else if (action.choice === 'release') {
        next.approval = clamp(next.approval + rules.release_approval, 0, 100);
        const [u, nextR] = mulberry32Step(next.rngState);
        next.rngState = nextR;
        if (u < rules.release_return_chance) {
          next.localMap.returnedChief = { chief: pc.chief, forceMul: rules.release_return_force_mul };
        }
        next.chronicle.unshift({
          year: next.year,
          season: next.season,
          code: 'CHIEF_RELEASE',
          iconZh: '釋',
          text: `${SEASON_SHORT_TH[next.season]} ${next.year}: ปล่อยตัว "${pc.chief.alias}" ความนิยม +${rules.release_approval}`,
        });
      } else {
        // Recruit: 20% + prestige*2% cap 80% (NPC§5.3 / A-28). Phase 2 reward = +10 soldiers (A-23 / NPC§11)
        const chance = computeBanditChiefRecruitChance(next.prestige);
        const [u, nextR] = mulberry32Step(next.rngState);
        next.rngState = nextR;
        if (u < chance) {
          next.soldiers.spear_militia = (next.soldiers.spear_militia ?? 0) + rules.phase2_fallback_soldiers;
          next.chronicle.unshift({
            year: next.year,
            season: next.season,
            code: 'CHIEF_RECRUIT_OK',
            iconZh: '招',
            text: `${SEASON_SHORT_TH[next.season]} ${next.year}: "${pc.chief.alias}" ยอมสวามิภักดิ์ พาลูกน้องเข้ากอง +${rules.phase2_fallback_soldiers} คน`,
          });
        } else {
          next.chronicle.unshift({
            year: next.year,
            season: next.season,
            code: 'CHIEF_RECRUIT_FAIL',
            iconZh: '逃',
            text: `${SEASON_SHORT_TH[next.season]} ${next.year}: ชวน "${pc.chief.alias}" เข้ากองไม่สำเร็จ เขาหนีไปได้`,
          });
        }
      }
      events.push({ type: 'chief_resolved', payload: { choice: action.choice } });
      return { state: next, events };
    }

    case 'set_quota': {
      if (state.politics.status === 'C') return deny('สถานะกบฏไม่ต้องส่งโควตาภาษีหลวง');
      next.policy.quota = action.choice;
      events.push({ type: 'action_applied', payload: { quota: action.choice } });
      return { state: next, events };
    }

    case 'trade_market': {
      const amount = Math.floor(action.amount);
      if (amount <= 0) return deny('จำนวนสินค้าต้องมากกว่า 0');
      const isFree = !state.counters.freeBuyUsedThisSeason;
      if (!isFree && state.commandsLeft < 1) return deny('ซื้อขายฟรีครบ 1 ครั้งแล้ว และคำสั่งหมดสำหรับฤดูนี้');

      // BP§8: grain shortage cap if regional surge active
      if (action.side === 'buy' && action.good === 'royal_grain' && state.market.regionalSurge >= 0.8) {
        const cap = Math.max(10, floorSafe(state.civilians * 0.1));
        if (amount > cap) return deny(`ข้าวขาดตลาด ซื้อได้สูงสุด ${cap} หน่วยในฤดูนี้`);
      }

      const quote = computeMarketQuote({
        state,
        good: action.good,
        side: action.side,
        amount,
      });

      if (action.side === 'buy') {
        if (state.stock.silver + 1e-9 < quote.totalSilver) return deny('เงินไม่พอซื้อสินค้า');
        next.stock.silver = Math.max(0, next.stock.silver - quote.totalSilver);
        next.stock[action.good] = (next.stock[action.good] ?? 0) + amount;
      } else {
        const have = state.stock[action.good] ?? 0;
        if (have + 1e-9 < amount) return deny('สินค้าในคลังไม่พอขาย');
        next.stock[action.good] = Math.max(0, have - amount);
        next.stock.silver += quote.totalSilver;
      }

      if (isFree) {
        next.counters.freeBuyUsedThisSeason = true;
      } else {
        next.commandsLeft -= 1;
      }
      next.counters.buyValueThisSeason += quote.totalSilver;
      events.push({ type: 'market_traded', payload: { good: action.good, side: action.side, amount } });
      return { state: next, events };
    }

    case 'send_caravan': {
      if (state.stage < 2) return deny('คาราวานปลดล็อกเมื่อขึ้นขั้น 2 (ป้อม)');
      if (state.commandsLeft < 1) return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      if (state.market.caravanHaltSeasons > 0) return deny(`ด่านปิดจากภัยพิบัติ เหลือ ${state.market.caravanHaltSeasons} ฤดู`);
      if (action.destRegion === state.player.region) return deny('ต้องเลือกภูมิภาคปลายทางอื่น');
      const maxCaravans = Math.min(4, 1); // caravan_post unlocks Stage 4+
      if (state.market.caravans.length >= maxCaravans) return deny(`ส่งคาราวานพร้อมกันได้สูงสุด ${maxCaravans} กอง`);

      const amount = Math.floor(action.amount);
      if (amount <= 0) return deny('จำนวนสินค้าต้องมากกว่า 0');
      if ((state.stock[action.good] ?? 0) + 1e-9 < amount) return deny('สินค้าในคลังไม่พอส่งคาราวาน');

      const localValQuote = computeMarketQuote({
        state,
        good: action.good,
        side: 'sell',
        amount,
        ignoreRandom: true,
      });
      const capValue = Math.max(20, state.civilians * CONSTANTS.caravan.capacity_x_civilians.v);
      if (localValQuote.totalSilver > capValue * 1.05) {
        return deny(`เกินความจุคาราวาน (สูงสุดมูลค่าราว ${Math.round(capValue)} ตำลึง)`);
      }

      const route = getCaravanRouteInfo(
        state.player.region,
        action.destRegion,
        0,
        state.politics.activeDecree === 'promote_merchants',
      );
      const travelSilver = localValQuote.totalSilver * route.travelCostRate;
      if (state.stock.silver + 1e-9 < travelSilver) return deny(`เงินไม่พอค่าเดินทาง (${Math.ceil(travelSilver)} ตำลึง)`);

      const escort = Math.max(0, Math.min(Math.floor(action.escort), totalSoldiers(state)));
      next.stock[action.good] = Math.max(0, (next.stock[action.good] ?? 0) - amount);
      next.stock.silver = Math.max(0, next.stock.silver - travelSilver);
      next.commandsLeft -= 1;
      next.market.caravans.push({
        id: next.market.nextCaravanId++,
        good: action.good,
        amount,
        valueSent: localValQuote.totalSilver,
        destRegion: action.destRegion,
        seasonsLeft: route.seasons,
        isWater: route.isWater,
        escortSoldiers: escort,
      });
      events.push({ type: 'caravan_sent', payload: { destRegion: action.destRegion, amount } });
      return { state: next, events };
    }

    case 'exchange_banknotes': {
      const notes = state.stock.banknotes ?? 0;
      if (notes <= 0) return deny('ไม่มีธนบัตรหยวนในคลัง');
      const rate = getBanknoteValueRate(state.year);
      if (rate <= 0) return deny('ธนบัตรหยวนเสื่อมค่าเป็นศูนย์แล้วตั้งแต่ ค.ศ. 1359');
      const silverGain = notes * rate;
      next.stock.banknotes = 0;
      next.stock.silver += silverGain;
      events.push({ type: 'market_traded', payload: { banknotesExchanged: notes, silverGain } });
      return { state: next, events };
    }

    case 'repair_dam_1351': {
      // A-05: 1 command, fixed 25 silver + 35 materials, Spring 1351 central_plains only
      if (state.dam1351Status !== 'available' || state.year !== 1351 || state.season !== 0) {
        return deny('ซ่อมเขื่อนเก่าได้เฉพาะใบไม้ผลิ ค.ศ. 1351 ในที่ราบภาคกลางเท่านั้น');
      }
      if (state.commandsLeft < 1) return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      const cfg = CONSTANTS.farming.old_dam_1351.v;
      if (state.stock.silver + 1e-9 < cfg.silver) return deny(`เงินไม่พอ (ต้องการ ${cfg.silver})`);
      if (state.stock.materials + 1e-9 < cfg.materials) return deny(`วัสดุไม่พอ (ต้องการ ${cfg.materials})`);
      next.stock.silver = Math.max(0, next.stock.silver - cfg.silver);
      next.stock.materials = Math.max(0, next.stock.materials - cfg.materials);
      next.commandsLeft -= 1;
      next.dam1351Status = 'repaired';
      next.chronicle.unshift({
        year: next.year,
        season: next.season,
        code: 'CH_DAM_1351',
        iconZh: '渠',
        text: 'ใบไม้ผลิ 1351: ซ่อมเขื่อนเก่าฮวงโหทันเวลา ลดผลกระทบน้ำท่วมปีนี้เหลือ ×0.92',
      });
      events.push({ type: 'build_started', payload: { dam1351: true } });
      return { state: next, events };
    }

    case 'petition_rank': {
      if (state.politics.status !== 'A') return deny('ฎีกาเลื่อนยศได้เฉพาะสถานะ A (ขุนนางหยวน)');
      if (state.commandsLeft < 1) return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      const rankDef = TRAITS_DATA.court_ranks.find((r) => r.id === action.rankId);
      if (!rankDef) return deny('ไม่พบยศที่ต้องการ');
      if (action.rankId !== 'pass_captain' && action.rankId !== 'magistrate') {
        return deny('ยศข้าหลวงจังหวัดขึ้นไปปลดล็อกในเฟส 4–5');
      }
      if (state.politics.courtRank === action.rankId) return deny('ท่านมียศนี้อยู่แล้ว');
      if (action.rankId === 'magistrate' && state.politics.courtRank !== 'pass_captain') {
        return deny('ต้องเป็นนายกองรักษาด่านก่อนจึงจะฎีกาเป็นนายอำเภอได้');
      }
      const eth = getEthnicity(state.player.ethnicity);
      const reqMerit = Math.ceil(rankDef.merit * (eth.merit_cost_mul ?? 1.0));
      if (state.merit < reqMerit) return deny(`ผลงานไม่พอ (ต้องการ ${reqMerit} มี ${Math.round(state.merit)})`);
      if (state.loyalty < rankDef.loyalty) return deny(`ภักดีไม่พอ (ต้องการ ${rankDef.loyalty})`);
      if (state.prestige < rankDef.prestige) return deny(`บารมีไม่พอ (ต้องการ ${rankDef.prestige})`);

      next.commandsLeft -= 1;
      next.politics.courtRank = action.rankId;
      // BP§7: Imperial court reward pays half in Yuan banknotes!
      const rewardSilver = action.rankId === 'pass_captain' ? 30 : 80;
      next.stock.silver += rewardSilver * 0.5;
      next.stock.banknotes += rewardSilver * 0.5;

      // BP§11 & BP§14: Magistrate rank grants Node 10 (District Office) by imperial patent!
      if (action.rankId === 'magistrate' && !next.localMap.ownedNodes.includes(10)) {
        const node10 = getLocalNodesForRegion(next.player.region).find((n) => n.id === 10);
        if (node10) {
          next.localMap.ownedNodes.push(10);
          const addedLand = Math.round(node10.pop * 0.65);
          next.civilians += node10.pop;
          next.land += addedLand;
          next.stock.civ_grain += node10.pop * 3;
        }
        // Check immediate Stage 3 promotion if Stage 2 + >=6 nodes + prestige >= 20
        if (next.stage === 2 && next.localMap.ownedNodes.length >= 6 && next.prestige >= 20) {
          next.stage = 3;
          events.push({ type: 'stage_promoted', payload: { stage: 3 } });
        }
      }

      next.chronicle.unshift({
        year: next.year,
        season: next.season,
        code: 'CH_RANK_COURT',
        iconZh: '印',
        text: `${SEASON_SHORT_TH[next.season]} ${next.year}: ฎีกาผ่าน ได้รับแต่งตั้งเป็น${rankDef.th} (รางวัลเงิน ${rewardSilver * 0.5} + ธนบัตร ${rewardSilver * 0.5})`,
      });
      events.push({ type: 'rank_promoted', payload: { rankId: action.rankId } });
      return { state: next, events };
    }

    case 'declare_rebellion': {
      if (state.politics.status === 'C') return deny('ท่านเป็นกบฏอิสระอยู่แล้ว');
      next.politics.status = 'C';
      next.politics.blacklisted = false;
      next.politics.courtRank = null;
      next.loyalty = 0;
      next.politics.punitiveEta = 2; // BP§14: punitive expedition arrives in 2 seasons

      // BP§13: Southern Han gets free volunteers 1% of P on declaring rebellion
      let volunteers = 0;
      if (state.player.ethnicity === 'han_south') {
        volunteers = Math.max(1, floorSafe(state.civilians * 0.01));
        next.soldiers.spear_militia = (next.soldiers.spear_militia ?? 0) + volunteers;
      }

      // BP§13: Title frontier_rebel if declaring rebellion before Stage 4
      if (state.stage < 4 && !next.politics.titlesEarned.includes('frontier_rebel')) {
        next.politics.titlesEarned.push('frontier_rebel');
        events.push({ type: 'title_earned', payload: { titleId: 'frontier_rebel' } });
      }

      next.chronicle.unshift({
        year: next.year,
        season: next.season,
        code: 'CH_REBEL',
        iconZh: '旗',
        text: `${SEASON_SHORT_TH[next.season]} ${next.year}: ชูธง "${next.player.banner}" ประกาศกบฏอิสระ!${
          volunteers > 0 ? ` อาสาสมัครฮั่นใต้เข้าร่วม +${volunteers} คน` : ''
        } ทัพปราบหยวนจะมาถึงใน 2 ฤดู`,
      });
      events.push({ type: 'rebellion_declared', payload: { volunteers } });
      return { state: next, events };
    }

    case 'set_decree': {
      next.politics.activeDecree = action.decree;
      events.push({ type: 'decree_changed', payload: { decree: action.decree ?? 'none' } });
      return { state: next, events };
    }

    case 'waive_tax_emergency': {
      if (state.politics.taxWaivedThisYear) return deny('งดภาษีฉุกเฉินไปแล้วในปีนี้');
      next.policy.grainTax = 0;
      next.politics.taxWaivedThisYear = true;
      next.approval = clamp(next.approval + 6, 0, 100);
      next.chronicle.unshift({
        year: next.year,
        season: next.season,
        code: 'CH_TAX_WAIVE',
        iconZh: '赦',
        text: `${SEASON_SHORT_TH[next.season]} ${next.year}: ประกาศงดภาษีข้าวฉุกเฉินทั้งปี ความนิยม +6`,
      });
      events.push({ type: 'action_applied', payload: { taxWaived: true } });
      return { state: next, events };
    }

    case 'toggle_equip_title': {
      if (!state.politics.titlesEarned.includes(action.titleId)) return deny('ยังไม่ได้รับฉายานี้');
      const idx = next.politics.equippedTitles.indexOf(action.titleId);
      if (idx >= 0) {
        next.politics.equippedTitles.splice(idx, 1);
      } else {
        if (next.politics.equippedTitles.length >= 2) {
          return deny('สวมฉายาพร้อมกันได้สูงสุด 2 ฉายา (BP§13)');
        }
        next.politics.equippedTitles.push(action.titleId);
      }
      events.push({ type: 'action_applied', payload: { titleId: action.titleId } });
      return { state: next, events };
    }

    case 'resolve_event_choice': {
      const evModal = next.pendingEvent;
      if (!evModal) return deny('ไม่มีอีเวนต์ที่รอตัดสินใจ');
      const choice = evModal.choices.find((c) => c.id === action.choiceId);
      if (!choice || choice.disabled) return deny('ไม่สามารถเลือกทางเลือกนี้ได้');

      next.events.lastQuoteIdx[evModal.quoteKey] = evModal.quoteIdx;
      next.pendingEvent = null;
      const P = next.civilians;

      if (evModal.id === 'EV_WEAPON') {
        next.events.cooldowns.EV_WEAPON = 6;
        if (choice.id === 'bribe') {
          next.stock.silver = Math.max(0, next.stock.silver - P * 0.12);
          next.stock.weapons = Math.max(0, next.stock.weapons * 0.75);
        } else if (choice.id === 'hide') {
          const watchBonus = (next.buildings.watchtower ?? 0) * 0.1;
          const hunterBonus = next.player.occupation === 'hunter' ? 0.15 : 0;
          const chance = Math.min(0.95, 0.45 + watchBonus + hunterBonus);
          const [u, r] = mulberry32Step(next.rngState);
          next.rngState = r;
          if (u >= chance) {
            next.stock.weapons = Math.max(0, next.stock.weapons * 0.5);
            next.loyalty = clamp(next.loyalty - 15, 0, 100);
          }
        } else if (choice.id === 'kill') {
          next.politics.status = 'C';
          next.politics.blacklisted = false;
          next.politics.courtRank = null;
          next.loyalty = 0;
          next.politics.punitiveEta = 2;
          events.push({ type: 'rebellion_declared', payload: { fromEvent: true } });
        }
      } else if (evModal.id === 'EV_BLACKLIST') {
        if (choice.id === 'pay_back') {
          const backPay = Math.round(Math.max(40, P * 0.15));
          next.stock.silver = Math.max(0, next.stock.silver - backPay);
          next.politics.blacklisted = false;
          next.politics.missedQuotaStreak = 0;
          next.loyalty = clamp(next.loyalty + 10, 0, 100);
        } else if (choice.id === 'rebel') {
          next.politics.status = 'C';
          next.politics.blacklisted = false;
          next.loyalty = 0;
          next.politics.punitiveEta = 2;
          events.push({ type: 'rebellion_declared', payload: { fromEvent: true } });
        } else {
          next.politics.blacklisted = true;
        }
      } else if (evModal.id === 'EV_REFUGEE') {
        next.events.cooldowns.EV_REFUGEE = 4;
        if (choice.id === 'accept_all') {
          next.civilians += Math.round(P * 0.2);
          next.loyalty = clamp(next.loyalty - 3, 0, 100);
        } else if (choice.id === 'select_workers') {
          next.civilians += Math.round(P * 0.08);
          next.approval = clamp(next.approval - 3, 0, 100);
        } else {
          next.events.refugeeRaidBoostSeasons = 2;
        }
      } else if (evModal.id === 'EV_RIOT') {
        next.events.cooldowns.EV_RIOT = 4;
        if (choice.id === 'distribute') {
          next.stock.royal_grain = Math.max(0, next.stock.royal_grain - P * 0.3);
          next.policy.grainTax = 0;
          next.politics.taxWaivedThisYear = true;
          next.approval = clamp(next.approval + 12, 0, 100);
        } else {
          const dead = Math.round(P * 0.04);
          next.civilians = Math.max(0, next.civilians - dead);
          next.ledger.riotDeaths += dead;
          next.approval = clamp(next.approval - 6, 0, 100);
          next.counters.riotCalmSeasons = 4;
        }
      } else if (evModal.id === 'EV_CANAL') {
        next.events.cooldowns.EV_CANAL = 4;
        if (choice.id === 'send_labor') {
          next.events.canalLaborCutSeasons = 1;
          next.loyalty = clamp(next.loyalty + 4, 0, 100);
        } else if (choice.id === 'pay_silver') {
          next.stock.silver = Math.max(0, next.stock.silver - P * 0.08);
        } else {
          next.loyalty = clamp(next.loyalty - 12, 0, 100);
        }
      } else if (evModal.id === 'EV_PLAGUE') {
        next.events.cooldowns.EV_PLAGUE = 6;
        if (choice.id === 'quarantine') {
          next.stock.silver = Math.max(0, next.stock.silver - P * 0.05);
          next.civilians = Math.max(0, Math.round(P * 0.98));
        } else {
          next.civilians = Math.max(0, Math.round(P * 0.92));
        }
      } else if (evModal.id === 'EV_CORRUPT') {
        next.events.cooldowns.EV_CORRUPT = 6;
        if (choice.id === 'investigate') {
          next.commandsLeft = Math.max(0, next.commandsLeft - 1);
          next.stock.silver += next.stock.silver * 0.08;
        } else {
          next.stock.silver = Math.max(0, next.stock.silver * 0.85);
        }
      }

      next.chronicle.unshift({
        year: next.year,
        season: next.season,
        code: evModal.id,
        iconZh: '事',
        text: `${SEASON_SHORT_TH[next.season]} ${next.year}: ${evModal.title} — เลือก "${choice.label}"`,
      });
      events.push({ type: 'action_applied', payload: { eventId: evModal.id, choiceId: choice.id } });
      return { state: next, events };
    }

    case 'goodwill_grain': {
      if (state.commandsLeft < 1) return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      const cfg = CONSTANTS.commands.goodwill_grain.v;
      if (state.counters.goodwillUsedThisYear >= cfg.max_per_year) {
        return deny(`แจกข้าวซื้อใจได้ปีละไม่เกิน ${cfg.max_per_year} ครั้ง`);
      }
      const grainCost = state.civilians * cfg.royal_grain_x_civilians;
      if (state.stock.royal_grain < grainCost - 1e-9) return deny('ข้าวหลวงไม่พอ');
      next.stock.royal_grain = Math.max(0, next.stock.royal_grain - grainCost);
      next.approval = clamp(next.approval + cfg.approval, 0, 100);
      next.counters.goodwillUsedThisYear += 1;
      next.commandsLeft -= 1;
      events.push({ type: 'goodwill_given', payload: { grainCost, approval: cfg.approval } });
      return { state: next, events };
    }

    case 'emergency_levy': {
      if (state.commandsLeft < 1) return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      const cfg = CONSTANTS.commands.emergency_levy.v;
      if (state.counters.emergencyLevyCooldown > 0) {
        return deny(`ต้องเว้นอีก ${state.counters.emergencyLevyCooldown} ฤดู`);
      }
      if (action.kind === 'silver') {
        next.stock.silver += state.civilians * cfg.silver_x_civilians;
      } else {
        const gain = Math.min(state.stock.civ_grain, state.civilians * cfg.or_civ_grain_x_civilians);
        if (gain <= 0) return deny('ข้าวชาวบ้านไม่มีเหลือให้เรี่ยไร');
        next.stock.civ_grain = Math.max(0, next.stock.civ_grain - gain);
        next.stock.royal_grain += gain;
      }
      next.approval = clamp(next.approval + cfg.approval, 0, 100);
      next.ledger.approvalLossByCause.POP_EMERG =
        (next.ledger.approvalLossByCause.POP_EMERG ?? 0) + Math.abs(cfg.approval);
      next.counters.emergencyLevyCooldown = cfg.cooldown_seasons;
      next.commandsLeft -= 1;
      events.push({ type: 'emergency_levy_taken', payload: { kind: action.kind } });
      return { state: next, events };
    }
  }
}

function runSeasonPipeline(
  inputState: GameState,
  isForecast: boolean,
  options?: EngineOptions,
): { state: GameState; report: SeasonReport; events: GameEvent[] } {
  const examMode = Boolean(options?.examMode);
  const state = cloneState(inputState);
  const events: GameEvent[] = [];

  const P0 = state.civilians;
  const S0 = totalSoldiers(state);
  const SStanding0 = standingSoldiers(state);
  const season = state.season;
  const year = state.year;
  const eth = getEthnicity(state.player.ethnicity);
  const occ = getOccupation(state.player.occupation);
  const reg = getRegion(state.player.region);

  const civGrainBefore = state.stock.civ_grain;
  const royalGrainBefore = state.stock.royal_grain;
  const silverBefore = state.stock.silver;
  const materialsBefore = state.stock.materials;
  const ironBefore = state.stock.iron;
  const weaponsBefore = state.stock.weapons;

  const W = computeWorkforce(P0, S0, state.policy.relief);
  const workforceBreakdown: BreakdownItem[] = [
    { key: 'pop_plus_s', label: `55% ของ (พลเรือน ${P0} + ทหาร ${S0})`, value: Number((0.55 * (P0 + S0)).toFixed(1)), kind: 'base' },
    { key: 'minus_s', label: 'หักทหารประจำการ', value: -S0, kind: 'add' },
  ];
  if (state.policy.relief === 'ration75') {
    workforceBreakdown.push({ key: 'ration', label: '× ปันส่วน 75% (แรงงาน −15%)', value: 0.85, kind: 'mul' });
  }
  workforceBreakdown.push({ key: 'total', label: 'แรงงานรวม W', value: Number(W.toFixed(1)), kind: 'total' });

  const farmWorkers = (W * state.laborPct[0]) / 100;
  const forestWorkers = (W * state.laborPct[1]) / 100;
  const craftWorkers = (W * state.laborPct[2]) / 100;
  const tradeWorkers = (W * state.laborPct[3]) / 100;
  const buildWorkers = (W * state.laborPct[4]) / 100;

  // STEP 6: Construction & Building Upkeep
  const completedBuildings: BuildingId[] = [];
  let remainingBuildLabor = buildWorkers;
  const remainingQueue: BuildJob[] = [];
  for (const job of state.buildQueue) {
    const nextSeasonsLeft = Math.max(0, job.seasonsLeft - 1);
    const needLabor = Math.max(0, job.laborRequired - job.laborDone);
    const applied = Math.min(remainingBuildLabor, needLabor);
    remainingBuildLabor -= applied;
    const nextLaborDone = job.laborDone + applied;

    if (nextSeasonsLeft <= 0 && nextLaborDone >= job.laborRequired - 1e-9) {
      completedBuildings.push(job.buildingId);
      if (!isForecast) {
        events.push({ type: 'build_completed', payload: { buildingId: job.buildingId, level: job.targetLevel } });
      }
    } else {
      remainingQueue.push({
        ...job,
        seasonsLeft: nextSeasonsLeft,
        laborDone: nextLaborDone,
      });
    }
  }
  state.buildQueue = remainingQueue;

  const totalSilverInvested = Object.values(state.silverSpent).reduce((a, b) => a + b, 0);
  const buildingUpkeep = totalSilverInvested * CONSTANTS.building_rules.upkeep_of_silver_spent.v;
  state.stock.silver = Math.max(0, state.stock.silver - buildingUpkeep);

  // STEP 7: Production (forestry/mining, crafts [general or weapons], trade tax)
  const [matPct, ironPct] = state.miningMode;
  const hunterMatMul = !examMode && occ.materials_mul ? occ.materials_mul : 1.0;
  const smelterLv = state.buildings.mine_smelter ?? 0;
  const smelterBonus = state.player.region === 'north' ? 0.4 * smelterLv : 0.25 * smelterLv;
  const node9Owned = state.localMap.ownedNodes.includes(9);
  const node9IronMul = node9Owned && (state.player.region === 'north' || state.player.region === 'central_plains') ? 1.5 : 1.0;

  const materialsProduced = forestWorkers * (matPct / 100) * CONSTANTS.labor.materials_per_worker.v * hunterMatMul;
  const ironProduced = forestWorkers * (ironPct / 100) * CONSTANTS.labor.iron_per_worker.v * (1 + smelterBonus) * node9IronMul;
  state.stock.materials += materialsProduced;
  state.stock.iron += ironProduced;

  const workshopLv = state.buildings.workshop ?? 0;
  const workshopMul = workshopLv >= 2 ? 1 + 0.2 * (workshopLv - 1) : 1.0;
  const mobilizeMul = !examMode && state.politics.activeDecree === 'mobilize' ? 0.88 : 1.0;
  let craftSilver = 0;
  let weaponsProduced = 0;
  if (state.craftMode === 'weapons' && !examMode) {
    const armoryMul = 1 + 0.25 * (state.buildings.armory ?? 0);
    const maxWeapons = craftWorkers * CONSTANTS.labor.weapons_per_crafter.v * workshopMul * armoryMul * mobilizeMul;
    const ironPerWeapon = CONSTANTS.labor.iron_per_crafter_weapons.v / CONSTANTS.labor.weapons_per_crafter.v;
    const affordable = ironPerWeapon > 0 ? state.stock.iron / ironPerWeapon : maxWeapons;
    weaponsProduced = Math.min(maxWeapons, affordable);
    state.stock.iron = Math.max(0, state.stock.iron - weaponsProduced * ironPerWeapon);
    state.stock.weapons += weaponsProduced;
  } else if (state.craftMode === 'specialty' && !examMode && workshopLv >= 1) {
    const spec = REGION_SPECIALTY_GOOD[state.player.region];
    if (spec.good) {
      const node9SpecMul = node9Owned ? 1.5 : 1.0;
      const produced = craftWorkers * spec.perWorker * workshopMul * node9SpecMul * mobilizeMul;
      state.stock[spec.good] = (state.stock[spec.good] ?? 0) + produced;
    } else {
      craftSilver = craftWorkers * CONSTANTS.labor.general_work_silver.v * workshopMul * mobilizeMul;
      state.stock.silver += craftSilver;
    }
  } else {
    craftSilver = craftWorkers * CONSTANTS.labor.general_work_silver.v * workshopMul * mobilizeMul;
    state.stock.silver += craftSilver;
  }

  const tradeTaxVolumeMap: Record<TradeTaxRate, number> = {
    5: CONSTANTS.treasury.trade_tax.v['5'].volume,
    10: CONSTANTS.treasury.trade_tax_standard.v.volume,
    20: CONSTANTS.treasury.trade_tax.v['20'].volume,
    35: CONSTANTS.treasury.trade_tax.v['35'].volume,
  };
  const ethTradeMul = !examMode ? (eth.trade_value_mul ?? 1.0) : 1.0;
  const marketTradeMul = 1 + 0.15 * (state.buildings.market ?? 0);
  const node8TradeMul = state.localMap.ownedNodes.includes(8) ? 1.25 : 1.0;
  const blacklistMul = !examMode && state.politics.blacklisted ? 0.7 : 1.0;
  const decreeTradeMul =
    !examMode && state.politics.activeDecree === 'promote_merchants'
      ? 1.2
      : !examMode && state.politics.activeDecree === 'martial_law'
        ? 0.85
        : 1.0;
  const tradeValue =
    tradeWorkers *
    CONSTANTS.labor.trade_value_per_worker.v *
    tradeTaxVolumeMap[state.policy.tradeTax] *
    ethTradeMul *
    marketTradeMul *
    node8TradeMul *
    blacklistMul *
    decreeTradeMul;
  const tradeTaxSilver = tradeValue * (state.policy.tradeTax / 100);
  state.stock.silver += tradeTaxSilver;
  state.history.tradeTaxLast4 = [...state.history.tradeTaxLast4, tradeTaxSilver].slice(-4);

  // STEP 8: Farming & Grain Tax
  const irrLv = state.buildings.irrigation;
  const fertility = examMode ? CONSTANTS.phase1_test_overrides.village_exam.v.fertility_override : reg.fertility;
  const charFarmMul = examMode ? 1.0 : (eth.farm_yield_mul ?? 1.0) * mobilizeMul;
  const isSouthernEarly = !examMode && CONSTANTS.farming.southern_regions.v.includes(state.player.region);
  const cropYield =
    state.crop.type === 'cash_crop'
      ? CONSTANTS.farming.cash_crop.v.yield
      : CONSTANTS.farming.crops.v[state.crop.type === 'hardy' ? 'hardy' : 'staple'].yield;
  const cropTh =
    state.crop.type === 'cash_crop'
      ? CONSTANTS.farming.cash_crop.v.th
      : CONSTANTS.farming.crops.v[state.crop.type === 'hardy' ? 'hardy' : 'staple'].th;

  let weatherObserved: WeatherKind | null = null;
  let harvestFactor = 1.0;
  let harvestTotal = 0;
  let grainTaxCollected = 0;
  let civGrainFromHarvest = 0;
  const harvestBreakdown: BreakdownItem[] = [];
  const bloodsuckerTaxMul = !examMode && state.politics.equippedTitles.includes('bloodsucker_official') ? 1.1 : 1.0;

  if (season === 0) {
    const ironShortage = !examMode && state.stock.iron < P0 * CONSTANTS.farming.tool_iron_ratio.v;
    state.crop.ironShortage = ironShortage;
    state.crop.sownArea = Math.min(farmWorkers, state.land);
    state.crop.careFactor = 1.0;
    state.crop.earlyHarvestCollected = 0;
    state.crop.earlyTaxCollected = 0;
    if (!isForecast && state.dam1351Status === 'available') {
      state.dam1351Status = 'missed';
    }
  } else if (season === 1) {
    const A = state.crop.sownArea;
    state.crop.careFactor = A > 0 ? Math.min(1, farmWorkers / (0.5 * A)) : 0;

    if (isSouthernEarly && A > 0) {
      const wUsed: WeatherKind = isForecast ? 'normal' : state.crop.hiddenWeather;
      const wMul = effectiveWeatherMul(wUsed, state.crop.type, irrLv);
      const irrYieldMul = 1 + CONSTANTS.farming.irrigation_yield_per_level.v * irrLv;
      const toolMul = state.crop.ironShortage ? 1 + CONSTANTS.farming.tool_shortage_yield.v : 1.0;
      const earlyShare = CONSTANTS.farming.southern_early_share.v;
      harvestTotal =
        earlyShare * A * cropYield * fertility * irrYieldMul * state.crop.careFactor * 1.0 * wMul * charFarmMul * toolMul;
      grainTaxCollected = Math.min(harvestTotal, harvestTotal * (state.policy.grainTax / 100) * bloodsuckerTaxMul);
      civGrainFromHarvest = harvestTotal - grainTaxCollected;
      state.stock.royal_grain += grainTaxCollected;
      state.stock.civ_grain += civGrainFromHarvest;
      state.crop.earlyHarvestCollected = harvestTotal;
      state.crop.earlyTaxCollected = grainTaxCollected;
      state.history.grainTaxThisYear += grainTaxCollected;
      if (!isForecast && harvestTotal > 0) events.push({ type: 'harvest_collected', payload: { amount: harvestTotal } });
    }
  } else if (season === 2) {
    const A = state.crop.sownArea;
    harvestFactor = A > 0 ? Math.min(1, farmWorkers / A) : 0;
    const wUsed: WeatherKind = isForecast ? 'normal' : state.crop.hiddenWeather;
    weatherObserved = wUsed;
    let wMul = effectiveWeatherMul(wUsed, state.crop.type, irrLv);
    if (!examMode && year === 1351 && state.player.region === 'central_plains') {
      // A-05: 1351 central_plains forced flood weather multiplier
      wMul =
        state.dam1351Status === 'repaired'
          ? CONSTANTS.farming.old_dam_1351.v.repaired_mul
          : CONSTANTS.farming.old_dam_1351.v.weather_mul;
    } else if (!examMode && state.events.locustHarvestOverride) {
      wMul = Math.min(wMul, 0.45);
    }
    const irrYieldMul = 1 + CONSTANTS.farming.irrigation_yield_per_level.v * irrLv;
    const toolMul = state.crop.ironShortage ? 1 + CONSTANTS.farming.tool_shortage_yield.v : 1.0;
    const autumnShare = isSouthernEarly ? 1 - CONSTANTS.farming.southern_early_share.v : 1.0;

    harvestTotal =
      autumnShare * A * cropYield * fertility * irrYieldMul * state.crop.careFactor * harvestFactor * wMul * charFarmMul * toolMul;
    grainTaxCollected = Math.min(harvestTotal, harvestTotal * (state.policy.grainTax / 100) * bloodsuckerTaxMul);
    civGrainFromHarvest = harvestTotal - grainTaxCollected;
    state.stock.royal_grain += grainTaxCollected;
    state.stock.civ_grain += civGrainFromHarvest;
    state.history.grainTaxThisYear += grainTaxCollected;

    if (state.crop.type === 'cash_crop' && A > 0) {
      const cashSilver = A * CONSTANTS.farming.cash_crop.v.silver_per_plot * state.crop.careFactor * harvestFactor;
      state.stock.silver += cashSilver;
    }

    if (!isForecast && harvestTotal > 0) events.push({ type: 'harvest_collected', payload: { amount: harvestTotal } });

    const weatherTh: Record<WeatherKind, string> = { good: 'ดี', normal: 'ปกติ', bad: 'แย่', disaster: 'หายนะ' };
    harvestBreakdown.push(
      { key: 'sown', label: 'พื้นที่หว่านฤดูใบไม้ผลิ', value: Number(A.toFixed(1)), kind: 'base' },
      { key: 'crop', label: `× ${cropTh} ต่อแปลง`, value: cropYield, kind: 'mul' },
      { key: 'fert', label: `× ความอุดม${reg.th}`, value: fertility, kind: 'mul' },
      { key: 'irr', label: `× ชลประทานระดับ ${irrLv}`, value: Number(irrYieldMul.toFixed(2)), kind: 'mul' },
      { key: 'care', label: '× ดูแลฤดูร้อน', value: Number(state.crop.careFactor.toFixed(2)), kind: 'mul' },
      { key: 'harv', label: '× เก็บเกี่ยว', value: Number(harvestFactor.toFixed(2)), kind: 'mul' },
      { key: 'weather', label: `× อากาศ${weatherTh[wUsed]}`, value: Number(wMul.toFixed(2)), kind: 'mul' },
      { key: 'char', label: '× ตัวละคร', value: Number(charFarmMul.toFixed(2)), kind: 'mul' },
      { key: 'total', label: 'ได้ข้าวรอบใบไม้ร่วง', value: Math.round(harvestTotal), kind: 'total' },
    );
  }

  // STEP 9: Imperial Quota (Autumn) — Status C rebels pay 0 quota (BP§14)
  let quotaApplied: SeasonReport['quotaApplied'] = null;
  let quotaGrainPaid = 0;
  let quotaSilverPaid = 0;
  let loyaltyDelta = 0;
  let meritDelta = 0;

  if (season === 2 && (examMode || state.politics.status !== 'C')) {
    const quotaRate =
      year >= 1360
        ? CONSTANTS.treasury.quota_rate_late.v['1360']
        : year >= 1355
          ? CONSTANTS.treasury.quota_rate_late.v['1355']
          : CONSTANTS.treasury.quota_rate.v;
    const totalYearGrainTax = state.history.grainTaxThisYear;
    const tradeTax4 = state.history.tradeTaxLast4.reduce((a, b) => a + b, 0);
    const fullGrainDue = totalYearGrainTax * quotaRate;
    const fullSilverDue = tradeTax4 * quotaRate;

    if (examMode) {
      quotaApplied = 'full';
      quotaGrainPaid = Math.min(state.stock.royal_grain, fullGrainDue);
      quotaSilverPaid = Math.min(state.stock.silver, fullSilverDue);
      state.stock.royal_grain = Math.max(0, state.stock.royal_grain - quotaGrainPaid);
      state.stock.silver = Math.max(0, state.stock.silver - quotaSilverPaid);
    } else {
      const order: Array<'over' | 'full' | 'half' | 'none'> = ['over', 'full', 'half', 'none'];
      let idx = order.indexOf(state.policy.quota);
      if (idx < 0) idx = 1;
      let chosen: 'over' | 'full' | 'half' | 'none' = 'none';
      for (let i = idx; i < order.length; i++) {
        const cand = order[i]!;
        const mul = CONSTANTS.treasury.quota_choices.v[cand].mul;
        if (state.stock.royal_grain + 1e-9 >= fullGrainDue * mul && state.stock.silver + 1e-9 >= fullSilverDue * mul) {
          chosen = cand;
          break;
        }
      }
      const qCfg = CONSTANTS.treasury.quota_choices.v[chosen];
      const meritTitleMul = state.politics.equippedTitles.includes('pillar_of_yuan') ? 1.2 : 1.0;
      const scholarPetitionMul = occ.petition_merit_mul ?? 1.0;
      quotaApplied = chosen;
      quotaGrainPaid = fullGrainDue * qCfg.mul;
      quotaSilverPaid = fullSilverDue * qCfg.mul;
      state.stock.royal_grain = Math.max(0, state.stock.royal_grain - quotaGrainPaid);
      state.stock.silver = Math.max(0, state.stock.silver - quotaSilverPaid);
      loyaltyDelta = qCfg.loyalty;
      meritDelta = Math.round(qCfg.merit * meritTitleMul * scholarPetitionMul);
      state.loyalty = clamp(state.loyalty + loyaltyDelta, 0, 100);
      state.merit += meritDelta;
      state.history.defaultsInRow = chosen === 'none' ? state.history.defaultsInRow + 1 : 0;
      state.politics.missedQuotaStreak = state.history.defaultsInRow;
      if (chosen === 'over' && !isForecast) {
        state.stock.banknotes += 10;
      }
    }
    state.history.grainTaxThisYear = 0;
  } else if (season === 2) {
    state.history.grainTaxThisYear = 0;
  }

  // STEP 10: Civilian Food Consumption (+ dried_fish auto-substitution per BP§6)
  const isNorthWinter =
    season === 3 && (state.player.region === 'north' || state.player.region === 'northwest') && !examMode;
  let basePerCiv =
    season === 3
      ? isNorthWinter
        ? CONSTANTS.food.civilian_winter_north.v
        : CONSTANTS.food.civilian_winter.v
      : CONSTANTS.food.civilian.v;
  if (!examMode && season === 3 && state.events.blizzardWinterOverride) {
    basePerCiv = 1.35;
  }
  const rationMul = state.policy.relief === 'ration75' ? CONSTANTS.food.relief_policies.v.ration75.consume : 1.0;
  const titleConsumeMul = !examMode && state.politics.equippedTitles.includes('granary_savior') ? 0.95 : 1.0;
  const decreeConsumeMul = !examMode && state.politics.activeDecree === 'open_gates' ? 1.05 : 1.0;
  const civNeed = P0 * basePerCiv * rationMul * titleConsumeMul * decreeConsumeMul;

  const civAteOwn = Math.min(state.stock.civ_grain, civNeed);
  state.stock.civ_grain = Math.max(0, state.stock.civ_grain - civAteOwn);
  let shortfall = Math.max(0, civNeed - civAteOwn);

  if (!examMode && shortfall > 1e-9 && (state.stock.dried_fish ?? 0) > 0) {
    const fishGrainVal = CONSTANTS.food.fish_as_grain.v;
    const fishNeeded = shortfall / fishGrainVal;
    const fishUsed = Math.min(state.stock.dried_fish, fishNeeded);
    state.stock.dried_fish = Math.max(0, state.stock.dried_fish - fishUsed);
    shortfall = Math.max(0, shortfall - fishUsed * fishGrainVal);
  }

  let royalReliefUsed = 0;
  let feastExtraUsed = 0;
  let refusedReliefWithStock = false;
  let feastActive = false;

  if (state.policy.relief === 'none') {
    if (shortfall > 1e-9 && state.stock.royal_grain > 1e-9) refusedReliefWithStock = true;
  } else if (state.policy.relief === 'fill' || state.policy.relief === 'ration75') {
    if (shortfall > 0 && state.stock.royal_grain > 0) {
      royalReliefUsed = Math.min(state.stock.royal_grain, shortfall);
      state.stock.royal_grain = Math.max(0, state.stock.royal_grain - royalReliefUsed);
      shortfall = Math.max(0, shortfall - royalReliefUsed);
    }
  } else if (state.policy.relief === 'feast') {
    if (shortfall > 0 && state.stock.royal_grain > 0) {
      royalReliefUsed = Math.min(state.stock.royal_grain, shortfall);
      state.stock.royal_grain = Math.max(0, state.stock.royal_grain - royalReliefUsed);
      shortfall = Math.max(0, shortfall - royalReliefUsed);
    }
    const extraNeed = P0 * CONSTANTS.food.relief_policies.v.feast.royal_grain_x_civilians;
    if (shortfall <= 1e-9 && state.stock.royal_grain + 1e-9 >= extraNeed) {
      feastExtraUsed = extraNeed;
      state.stock.royal_grain = Math.max(0, state.stock.royal_grain - feastExtraUsed);
      feastActive = true;
    }
  }

  if (examMode && shortfall > 1e-9 && state.stock.silver > 1e-9) {
    const unitP = computeGrainBuyPrice(state, 1, { examMode: true }).unitPrice;
    const canBuy = Math.min(shortfall, state.stock.silver / unitP);
    state.stock.silver = Math.max(0, state.stock.silver - canBuy * unitP);
    shortfall = Math.max(0, shortfall - canBuy);
  }

  const shortfallRatio = civNeed > 0 ? clamp(shortfall / civNeed, 0, 1) : 0;

  // STEP 11: Soldiers Eat & Upkeep (per-unit upkeep + horse grain + A-37 single penalty)
  let cavCount = 0;
  let rawSoldierSilver = 0;
  const stableDiscount = Math.max(0.5, 1 - 0.1 * (state.buildings.stable ?? 0));
  for (const u of UNITS_DATA.units) {
    const cnt = state.soldiers[u.id as UnitId] ?? 0;
    if (cnt <= 0) continue;
    const up = u.unit_class === 'cavalry' ? u.upkeep * stableDiscount : u.upkeep;
    rawSoldierSilver += cnt * up;
    if (u.unit_class === 'cavalry') cavCount += cnt;
  }

  const officerUpkeepMul =
    !examMode && state.player.occupation === 'ex_officer' && state.elapsed < 12
      ? (occ.upkeep_mul_first_12_seasons ?? 1.0)
      : 1.0;
  const soldierGrainNeed = S0 * CONSTANTS.food.soldier_home.v + cavCount * CONSTANTS.army.horse_extra_grain.v;
  const soldierSilverNeed = rawSoldierSilver * officerUpkeepMul;

  const grainUnpaid = state.stock.royal_grain + 1e-9 < soldierGrainNeed;
  const silverUnpaid = state.stock.silver + 1e-9 < soldierSilverNeed;
  const soldiersUnpaid = S0 > 0 && (grainUnpaid || silverUnpaid);

  state.stock.royal_grain = Math.max(0, state.stock.royal_grain - soldierGrainNeed);
  state.stock.silver = Math.max(0, state.stock.silver - soldierSilverNeed);

  let soldiersDeserted = 0;
  if (soldiersUnpaid && !examMode) {
    // Mercenaries desert immediately; regular troops desert 30%
    const mercs = state.soldiers.mercenaries ?? 0;
    if (mercs > 0) {
      state.soldiers.mercenaries = 0;
      soldiersDeserted += mercs;
    }
    const remS = totalSoldiers(state);
    const keepReg = floorSafe(remS * (1 - CONSTANTS.treasury.unpaid_desert.v));
    soldiersDeserted += applySoldierCasualties(state.soldiers, remS - keepReg);
    state.discipline = clamp(state.discipline + CONSTANTS.treasury.unpaid_discipline.v, 0, 100);
  }

  // STEP 12: Granary Overflow & Royal Grain Spoilage
  const granLv = state.buildings.granary;
  const granaryCap = computeGranaryCap(P0, granLv);
  let overflowLoss = 0;
  if (state.stock.royal_grain > granaryCap) {
    overflowLoss = (state.stock.royal_grain - granaryCap) * CONSTANTS.treasury.overflow_loss.v;
    state.stock.royal_grain = Math.max(0, state.stock.royal_grain - overflowLoss);
  }
  const spoilRate = Math.max(0, CONSTANTS.treasury.royal_spoil.v - CONSTANTS.treasury.royal_spoil_cut_per_level.v * granLv);
  const spoilLoss = state.stock.royal_grain * spoilRate;
  state.stock.royal_grain = Math.max(0, state.stock.royal_grain - spoilLoss);

  // STEP 13: Approval & Population
  const approvalBefore = state.approval;
  const approvalBreakdown: BreakdownItem[] = [{ key: 'start', label: 'ความนิยมต้นฤดู', value: Number(approvalBefore.toFixed(1)), kind: 'base' }];
  let appDelta = 0;

  const grainTaxDelta = CONSTANTS.approval.grain_tax_effect.v[String(state.policy.grainTax) as '0' | '10' | '20' | '30' | '45'];
  if (grainTaxDelta !== 0) {
    appDelta += grainTaxDelta;
    approvalBreakdown.push({ key: 'grain_tax', label: `ภาษีข้าว ${state.policy.grainTax}%`, value: grainTaxDelta, kind: 'add' });
    if (grainTaxDelta < 0) state.ledger.approvalLossByCause.POP_TAX! += Math.abs(grainTaxDelta);
  }

  if (shortfallRatio <= 1e-9) {
    appDelta += CONSTANTS.approval.fed_bonus.v;
    approvalBreakdown.push({ key: 'fed', label: 'ชาวบ้านกินอิ่มทุกคน', value: CONSTANTS.approval.fed_bonus.v, kind: 'add' });
  } else {
    const hungerPen = CONSTANTS.approval.shortage_x_f.v * shortfallRatio;
    appDelta += hungerPen;
    approvalBreakdown.push({ key: 'hunger', label: `ขาดข้าว ${(shortfallRatio * 100).toFixed(0)}%`, value: Number(hungerPen.toFixed(1)), kind: 'add' });
    state.ledger.approvalLossByCause.POP_HUNGER! += Math.abs(hungerPen);
  }

  if (soldiersUnpaid) {
    appDelta += CONSTANTS.treasury.unpaid_approval.v;
    approvalBreakdown.push({ key: 'unpaid', label: 'ขาดข้าวหรือเบี้ยเลี้ยงทหาร', value: CONSTANTS.treasury.unpaid_approval.v, kind: 'add' });
  }

  const armyPct = P0 > 0 ? (SStanding0 / P0) * 100 : 0;
  if (!examMode && armyPct > 5) {
    const levyPen = -(armyPct - 5);
    appDelta += levyPen;
    approvalBreakdown.push({ key: 'levy_over', label: `ทหาร ${armyPct.toFixed(1)}% เกินเกณฑ์ 5%`, value: Number(levyPen.toFixed(2)), kind: 'add' });
    state.ledger.approvalLossByCause.POP_LEVY! += Math.abs(levyPen);
  }

  if (refusedReliefWithStock) {
    const pen = CONSTANTS.food.relief_policies.v.none.extra_approval_if_royal_left;
    appDelta += pen;
    approvalBreakdown.push({ key: 'no_relief', label: 'ไม่แจกข้าวทั้งที่ข้าวหลวงเหลือ', value: pen, kind: 'add' });
    state.ledger.approvalLossByCause.POP_HUNGER! += Math.abs(pen);
  }
  if (feastActive) {
    appDelta += CONSTANTS.food.relief_policies.v.feast.approval;
    approvalBreakdown.push({ key: 'feast', label: 'นโยบายแจกเกินอิ่ม', value: CONSTANTS.food.relief_policies.v.feast.approval, kind: 'add' });
  }
  if (state.policy.relief === 'ration75') {
    const pen = CONSTANTS.food.relief_policies.v.ration75.approval;
    appDelta += pen;
    approvalBreakdown.push({ key: 'ration', label: 'นโยบายปันส่วน 75%', value: pen, kind: 'add' });
    state.ledger.approvalLossByCause.POP_RATION! += Math.abs(pen);
  }
  if (state.policy.tradeTax === 35) {
    const pen = CONSTANTS.treasury.trade_tax.v['35'].approval;
    appDelta += pen;
    approvalBreakdown.push({ key: 'trade_tax', label: 'ภาษีการค้า 35%', value: pen, kind: 'add' });
    state.ledger.approvalLossByCause.POP_TRADE! += Math.abs(pen);
  }
  if (!examMode && state.commandsLeft > 0) {
    const unusedBonus = Math.min(CONSTANTS.commands.unused_approval_max.v, state.commandsLeft * CONSTANTS.commands.unused_approval_each.v);
    appDelta += unusedBonus;
    approvalBreakdown.push({ key: 'unused_cmd', label: `คำสั่งเหลือ ${state.commandsLeft} คำสั่ง`, value: unusedBonus, kind: 'add' });
  }

  const pullDelta = -CONSTANTS.approval.pull_rate.v * (approvalBefore - CONSTANTS.approval.pull_center.v);
  if (Math.abs(pullDelta) >= 0.05) {
    appDelta += pullDelta;
    approvalBreakdown.push({ key: 'pull', label: 'แรงดึงกลับสู่ 50 (5%)', value: Number(pullDelta.toFixed(2)), kind: 'add' });
  }

  state.approval = clamp(approvalBefore + appDelta, 0, 100);
  approvalBreakdown.push({ key: 'total', label: 'ความนิยมหลังจบฤดู', value: Number(state.approval.toFixed(1)), kind: 'total' });

  let birthsFloat = 0;
  let migrationFloat = 0;
  let starveDeathsFloat = 0;
  let famineFleeFloat = 0;
  let lowApprovalFleeFloat = 0;

  if (shortfallRatio > 1e-9) {
    starveDeathsFloat = state.policy.relief === 'ration75' ? 0 : P0 * shortfallRatio * CONSTANTS.population.famine_death_x_f.v;
    famineFleeFloat = P0 * shortfallRatio * CONSTANTS.population.famine_flee_x_f.v;
    state.history.shortageLog.push({ year, season, ratio: shortfallRatio, relief: state.policy.relief });
    if (!isForecast && starveDeathsFloat >= 0.5) events.push({ type: 'famine', payload: { deaths: Math.round(starveDeathsFloat) } });
  } else {
    birthsFloat = P0 * CONSTANTS.population.birth_rate.v;
    if (state.approval > CONSTANTS.population.migration_approval_floor.v) {
      const migRate = state.stage <= 3 ? CONSTANTS.population.migration_rate_stage_1_3.v : CONSTANTS.population.migration_rate_stage_4_up.v;
      const feastMigMul = feastActive ? CONSTANTS.food.relief_policies.v.feast.migration_mul : 1.0;
      migrationFloat =
        P0 *
        migRate *
        ((state.approval - CONSTANTS.population.migration_approval_floor.v) / CONSTANTS.population.migration_approval_span.v) *
        feastMigMul;
    }
  }
  if (state.approval < CONSTANTS.population.low_approval_threshold.v) {
    lowApprovalFleeFloat = P0 * CONSTANTS.population.low_approval_flee.v;
  }

  state.civilians = Math.max(
    0,
    floorSafe(P0 + birthsFloat + migrationFloat - starveDeathsFloat - famineFleeFloat - lowApprovalFleeFloat),
  );

  const birthsDisp = Math.round(birthsFloat);
  const migrationDisp = Math.round(migrationFloat);
  const starveDeathsDisp = Math.round(starveDeathsFloat);
  const famineFleeDisp = Math.round(famineFleeFloat);
  const lowApprovalFleeDisp = Math.round(lowApprovalFleeFloat);

  state.ledger.birthsAndMigration += birthsDisp + migrationDisp;
  state.ledger.starveDeaths += starveDeathsDisp;
  state.ledger.famineFlee += famineFleeDisp;
  state.ledger.lowApprovalFlee += lowApprovalFleeDisp;

  // STEP 16: Bandit Raid (no raid on elapsed === 0; skipped during forecast)
  let raidReport: RaidReport | null = null;
  if (!isForecast && state.elapsed > 0) {
    let raidChance = CONSTANTS.raid.chance.v[SEASON_NAMES[season]!];
    if (!examMode) {
      if (state.localMap.clearedDens.includes(5)) raidChance *= CONSTANTS.raid.den_cleared_mul.v['5'];
      if (state.localMap.clearedDens.includes(6)) raidChance *= CONSTANTS.raid.den_cleared_mul.v['6'];
      if (state.localMap.banditSweepSeasonsLeft > 0) raidChance *= CONSTANTS.commands.bandit_sweep.v.raid_chance_mul;
      const wtLv = state.buildings.watchtower ?? 0;
      if (wtLv > 0) raidChance = Math.max(0.05, raidChance * Math.max(0.25, 1 - 0.15 * wtLv));
    }

    const [uRaid, rngAfterCheck] = mulberry32Step(state.rngState);
    state.rngState = rngAfterCheck;

    if (uRaid < raidChance) {
      state.counters.raidsTotal += 1;
      const watchtowerLv = examMode ? 0 : (state.buildings.watchtower ?? 0);

      // Check Watchtower pre-battle option (NPC§5.2) or Stage 3 raid battle (BP§11)
      if (!examMode && (watchtowerLv >= 1 || state.stage >= 3)) {
        const { bandit, nextRng: r1 } = rollBanditType(state.rngState, state.player.region);
        const [baseForce, r2] = randInt(r1, CONSTANTS.raid.base_force.v[0]!, CONSTANTS.raid.base_force.v[1]!);
        state.rngState = r2;
        const stageMul = state.stage >= 3 ? CONSTANTS.raid.stage3_force_mul.v : 1;
        const retMul = state.localMap.returnedChief ? state.localMap.returnedChief.forceMul : 1;
        if (state.localMap.returnedChief) state.localMap.returnedChief = null;
        const banditForce = floorSafe(baseForce * (1 + CONSTANTS.raid.growth_per_season.v * state.elapsed) * bandit.force_mul * stageMul * retMul);

        if (watchtowerLv >= 1 && bandit.id !== 'forest_bandits') {
          if (bandit.id === 'hungry_peasants') {
            state.pendingRaidChoice = {
              banditId: bandit.id,
              banditTh: bandit.th,
              banditZh: bandit.zh,
              banditForce,
              baseForce,
              optionKind: 'hungry_grain',
              optionLabel: 'แจกข้าวหลวง 40 → ไม่รบ พลเรือน +10',
              optionDetail: 'หอลาดตระเวนแจ้งข่าวล่วงหน้า (NPC§5.2)',
              canUseOption: state.stock.royal_grain >= 40,
            };
          } else if (bandit.id === 'deserters') {
            state.pendingRaidChoice = {
              banditId: bandit.id,
              banditTh: bandit.th,
              banditZh: bandit.zh,
              banditForce,
              baseForce,
              optionKind: 'deserter_bribe',
              optionLabel: 'จ่ายเงิน 40 → ได้ทหาร 8 คน (ภักดี −3)',
              optionDetail: 'หอลาดตระเวนแจ้งข่าวล่วงหน้า (NPC§5.2)',
              canUseOption: state.stock.silver >= 40,
            };
          } else if (bandit.id === 'raider_mobile') {
            state.pendingRaidChoice = {
              banditId: bandit.id,
              banditTh: bandit.th,
              banditZh: bandit.zh,
              banditForce,
              baseForce,
              optionKind: 'mobile_wall',
              optionLabel: 'ปิดประตูเข้ากำแพง → เสียข้าวหลวง 10% ไม่เสียอย่างอื่น',
              optionDetail: 'ต้องมีกำแพงระดับ 1 (NPC§5.2)',
              canUseOption: state.buildings.wall >= 1,
            };
          } else if (bandit.id === 'salt_smugglers') {
            state.pendingRaidChoice = {
              banditId: bandit.id,
              banditTh: bandit.th,
              banditZh: bandit.zh,
              banditForce,
              baseForce,
              optionKind: 'salt_buy',
              optionLabel: 'ซื้อเกลือเงิน 30 → ความนิยม +2 (ภักดี −4)',
              optionDetail: 'หอลาดตระเวนแจ้งข่าวล่วงหน้า (NPC§5.2)',
              canUseOption: state.stock.silver >= 30,
            };
          }
        } else if (state.stage >= 3) {
          // Stage 3 raid enters 2-beat battle directly
          const bDef = BANDITS_DATA.types.find((b) => b.id === bandit.id) ?? BANDITS_DATA.types[1]!;
          const bBattle =
            bDef.id === 'raider_mobile' && bDef.variants
              ? bDef.variants.horse.regions.includes(state.player.region)
                ? bDef.variants.horse.battle
                : bDef.variants.water.battle
              : bDef.battle!;
          const homeNode = getLocalNodesForRegion(state.player.region)[0]!;
          state.pendingBattle = buildActiveBattle({
            state,
            context: 'stage3_raid',
            locationTh: homeNode.th,
            terrain: homeNode.terrain,
            wallLevel: state.buildings.wall,
            isPlayerDefender: true,
            enemyNameTh: bandit.th,
            enemyNameZh: bandit.zh,
            enemyTroops: banditForce,
            enemyQuality: bBattle.quality,
            enemyMorale: bBattle.morale,
            enemyComp: [bBattle.comp[0]! / 100, bBattle.comp[1]! / 100, bBattle.comp[2]! / 100],
            enemyTacticWeights: bBattle.tactics as [number, number, number],
            enemyShieldShare: 0.1,
            enemyMookKind: 'bandit',
            enemyBanditId: bandit.id,
          });
        }
      }

      // Standard Stage 1-2 shortcut raid (BP§11 ★ + NPC§5.1 ★)
      if (!state.pendingRaidChoice && !state.pendingBattle) {
        const { report, nextRng } = resolvePhase1Raid({
          rngState: state.rngState,
          elapsed: state.elapsed,
          region: state.player.region,
          civilians: state.civilians,
          soldiers: totalSoldiers(state),
          wallLevel: state.buildings.wall,
          royalGrain: state.stock.royal_grain,
          silver: state.stock.silver,
          examMode,
        });
        state.rngState = nextRng;
        raidReport = report;

        if (report.defended) {
          state.counters.raidsDefended += 1;
          state.approval = clamp(state.approval + report.approvalDelta, 0, 100);
          state.prestige = clamp(state.prestige + report.prestigeDelta, 0, 100);
          applySoldierCasualties(state.soldiers, report.soldiersLost);
          events.push({ type: 'raid_defended', payload: { bandit: report.banditTh } });

          // NPC§5.3: 20% chance to capture bandit chief after defending raid (not in examMode)
          if (!examMode && !state.pendingChiefChoice) {
            const [uChief, rChief] = mulberry32Step(state.rngState);
            state.rngState = rChief;
            if (uChief < BANDITS_DATA.chief_rules.spawn_on_defend_chance) {
              const gen = generateBanditChief(state.rngState, report.banditId, state.player.region);
              state.rngState = gen.nextRng;
              state.pendingChiefChoice = {
                chief: gen.chief,
                source: 'raid_defended',
                recruitChancePct: Math.round(computeBanditChiefRecruitChance(state.prestige) * 100),
              };
            }
          }
        } else {
          state.stock.royal_grain = Math.max(0, state.stock.royal_grain - report.grainLost);
          state.stock.silver = Math.max(0, state.stock.silver - report.silverLost);
          state.approval = clamp(state.approval + report.approvalDelta, 0, 100);
          state.civilians = Math.max(0, state.civilians - report.civiliansLost);
          state.ledger.raidDeaths += report.civiliansLost;
          state.ledger.approvalLossByCause.POP_RAID! += Math.abs(report.approvalDelta);
          events.push({ type: 'raid_lost', payload: { bandit: report.banditTh } });
        }
      }
    }
  }

  // STEP 18: Check Riot, Defeat, and Stage 2 / Stage 3 Promotion
  let riotReport: RiotReport | null = null;
  let promotedToStage: StageId | null = null;
  if (!isForecast) {
    if (state.approval <= 0 && state.counters.riotCalmSeasons <= 0) {
      if (examMode) {
        state.outcome = { kind: 'defeat', cause: 'LOSE_RIOT' };
        events.push({ type: 'defeat', payload: { cause: 'LOSE_RIOT' } });
      } else {
        const riotCfg = CONSTANTS.approval.riot.v;
        const sc = CONSTANTS.approval.riot_phase1_shortcut.v;
        const rebelForce = floorSafe(state.civilians * riotCfg.rebels_x_civilians * riotCfg.power_each);
        const [rVal, nextR] = randFloat(state.rngState, sc.rand[0]!, sc.rand[1]!);
        state.rngState = nextR;
        const ourForce = floorSafe(totalSoldiers(state) * sc.our_mul * rVal);
        if (ourForce >= rebelForce) {
          const nextP = floorSafe(state.civilians * (1 - sc.win_civilians_loss));
          const lost = state.civilians - nextP;
          state.civilians = nextP;
          state.ledger.riotDeaths += lost;
          state.counters.riotCalmSeasons = sc.calm_seasons;
          riotReport = { rebelForce, ourForce, won: true, civiliansLost: lost };
          events.push({ type: 'riot_won', payload: { civiliansLost: lost } });
        } else {
          riotReport = { rebelForce, ourForce, won: false, civiliansLost: 0 };
          state.outcome = { kind: 'defeat', cause: 'LOSE_RIOT' };
          events.push({ type: 'defeat', payload: { cause: 'LOSE_RIOT' } });
        }
      }
    }

    if (!state.outcome && state.stage <= 2 && state.civilians < CONSTANTS.endgame.lose.v.civilians_below.value) {
      state.outcome = { kind: 'defeat', cause: 'LOSE_POP' };
      events.push({ type: 'defeat', payload: { cause: 'LOSE_POP' } });
    }

    // Stage 1 -> Stage 2 progression (BP§10: 2 seasons after P>=1500 + wall>=1 + barracks>=1)
    if (!examMode && !state.outcome && state.stage === 1) {
      const reqMet = state.civilians >= 1500 && state.buildings.wall >= 1 && state.buildings.barracks >= 1;
      if (state.stage2UpgradeSeasonsLeft > 0) {
        state.stage2UpgradeSeasonsLeft -= 1;
        if (state.stage2UpgradeSeasonsLeft === 0) {
          state.stage = 2;
          promotedToStage = 2;
          state.chronicle.unshift({
            year,
            season,
            code: 'CH_RANK',
            iconZh: '升',
            text: formatTemplate(TEXT_PHASE1.chronicle.CH_RANK, { ฤดู: SEASON_SHORT_TH[season]!, ปี: year }),
          });
          events.push({ type: 'stage_promoted', payload: { stage: 2 } });
        }
      } else if (reqMet) {
        state.stage2UpgradeSeasonsLeft = 2;
      }
    }

    // Stage 2 -> Stage 3 progression (BP§10: immediate when node 10 + 6 nodes + prestige >= 20)
    if (
      !examMode &&
      !state.outcome &&
      state.stage === 2 &&
      state.localMap.ownedNodes.includes(10) &&
      state.localMap.ownedNodes.length >= 6 &&
      state.prestige >= 20
    ) {
      state.stage = 3;
      promotedToStage = 3;
      state.chronicle.unshift({
        year,
        season,
        code: 'CH_RANK',
        iconZh: '升',
        text: `${SEASON_SHORT_TH[season]} ${year}: ครองที่ว่าการอำเภอและจุดท้องถิ่นครบ 6 จุด ยกขึ้นเป็นขั้น 3 เมืองอำเภอ`,
      });
      events.push({ type: 'stage_promoted', payload: { stage: 3 } });
    }
  }

  // STEP 19: Chronicle, Apply Completed Buildings, Advance Season
  if (!isForecast) {
    if (season === 2 && weatherObserved === 'disaster' && starveDeathsFloat < 0.5) {
      state.chronicle.unshift({
        year,
        season,
        code: 'CH_DISASTER',
        iconZh: '災',
        text: formatTemplate(TEXT_PHASE1.chronicle.CH_DISASTER, {
          ฤดู: SEASON_SHORT_TH[season]!,
          ปี: year,
          ภัย: 'อากาศหายนะ',
          ตัวคูณ: effectiveWeatherMul('disaster', state.crop.type, irrLv).toFixed(2),
        }),
      });
    }
    if (starveDeathsDisp > 0) {
      state.chronicle.unshift({
        year,
        season,
        code: 'CH_FAMINE',
        iconZh: '饑',
        text: formatTemplate(TEXT_PHASE1.chronicle.CH_FAMINE, { ฤดู: SEASON_SHORT_TH[season]!, ปี: year, n: starveDeathsDisp }),
      });
    }
    if (raidReport) {
      state.chronicle.unshift({
        year,
        season,
        code: raidReport.textKey,
        iconZh: '賊',
        text: formatTemplate(TEXT_PHASE1.chronicle.CH_RAID, {
          ฤดู: SEASON_SHORT_TH[season]!,
          ปี: year,
          ชนิดโจร: raidReport.banditTh,
          ผล: raidReport.text,
        }),
      });
    }

    for (const bid of completedBuildings) {
      state.buildings[bid] = (state.buildings[bid] ?? 0) + 1;
    }

    if (state.counters.emergencyLevyCooldown > 0) state.counters.emergencyLevyCooldown -= 1;
    if (state.counters.riotCalmSeasons > 0) state.counters.riotCalmSeasons -= 1;
    if (state.localMap.banditSweepSeasonsLeft > 0) state.localMap.banditSweepSeasonsLeft -= 1;

    // Phase 3 end-of-season systems (strictly gated by !examMode to preserve Exam 4)
    if (!examMode && !state.outcome) {
      // 1. Politics Status A <-> B transitions & decree loyalty drift
      if (state.politics.activeDecree === 'open_gates') {
        state.loyalty = clamp(state.loyalty - 1, 0, 100);
      }
      if (state.politics.activeDecree === 'abolish_caste' && state.politics.status === 'A') {
        state.loyalty = clamp(state.loyalty - 1, 0, 100);
      }
      if (state.politics.equippedTitles.includes('black_market_boss')) {
        state.loyalty = clamp(state.loyalty - 1, 0, 100);
      }
      if (state.politics.status === 'A' && (state.loyalty < 30 || state.politics.missedQuotaStreak >= 2)) {
        state.politics.status = 'B';
        state.chronicle.unshift({
          year,
          season,
          code: 'CH_STATUS_B',
          iconZh: '叛',
          text: `${SEASON_SHORT_TH[season]} ${year}: ราชสำนักเริ่มระแวง สถานะเปลี่ยนเป็น B (แข็งข้อเงียบ)`,
        });
      } else if (state.politics.status === 'B' && state.loyalty >= 45 && !state.politics.blacklisted) {
        state.politics.status = 'A';
      }

      // 2. Resolve arriving Caravans (BP§8)
      const stillTraveling: GameState['market']['caravans'] = [];
      state.market.lastCaravanSummary = null;
      for (const car of state.market.caravans) {
        if (car.seasonsLeft > 1) {
          stillTraveling.push({ ...car, seasonsLeft: car.seasonsLeft - 1 });
          continue;
        }
        const escortRatio = car.escortSoldiers / Math.max(1, state.civilians);
        const robCfg = CONSTANTS.caravan.rob.v;
        const raidChance = Math.max(
          robCfg.floor,
          robCfg.base +
            (state.market.regionalSurge > 0 ? robCfg.war_zone : 0) +
            (escortRatio >= robCfg.escort_min_x_civilians ? robCfg.escorted : 0),
        );
        const [uRaid, r1] = mulberry32Step(state.rngState);
        state.rngState = r1;
        const destQuote = computeMarketQuote({
          state,
          good: car.good,
          side: 'sell',
          amount: car.amount,
          destRegion: car.destRegion,
        });
        if (uRaid < raidChance) {
          const [lossPct, r2] = randFloat(state.rngState, 0.6, 1.0);
          state.rngState = r2;
          const salvage = destQuote.totalSilver * (1 - lossPct);
          state.stock.silver += salvage;
          const escortLost = floorSafe(car.escortSoldiers * 0.2);
          if (escortLost > 0) applySoldierCasualties(state.soldiers, escortLost);
          const lostVal = Math.round(destQuote.totalSilver * lossPct);
          const q = pickTownsfolkQuote('caravan_raided', state.events.lastQuoteIdx, state.elapsed + car.id);
          state.events.lastQuoteIdx.caravan_raided = q.idx;
          state.market.lastCaravanSummary = `คาราวานถูกปล้น! ${q.text.replace('{มูลค่า}', `${lostVal} ตำลึง`)} (ได้คืน ${Math.round(salvage)} ตำลึง)`;
        } else {
          state.stock.silver += destQuote.totalSilver;
          if (state.market.regionalSurge > 0) state.politics.warCaravansCompleted += 1;
          const q = pickTownsfolkQuote('caravan_arrived', state.events.lastQuoteIdx, state.elapsed + car.id);
          state.events.lastQuoteIdx.caravan_arrived = q.idx;
          state.market.lastCaravanSummary = `คาราวานถึง${getRegion(car.destRegion).th}: ${q.text.replace('{เงิน}', `${Math.round(destQuote.totalSilver)}`)}`;
        }
        events.push({ type: 'caravan_returned', payload: { caravanId: car.id } });
      }
      state.market.caravans = stillTraveling;

      // 3. Regional Disasters (BP§21) when Autumn weather is 'disaster' (outside 1351 central_plains dam)
      state.events.lastDisasterBanner = null;
      state.events.blizzardWinterOverride = false;
      state.events.locustHarvestOverride = false;
      if (season === 2 && weatherObserved === 'disaster' && !(year === 1351 && state.player.region === 'central_plains')) {
        const disId = getRegionalDisasterForRegion(state.player.region, season);
        if (disId === 'DS_FLOOD') {
          state.land = Math.max(40, Math.round(state.land * 0.85));
          state.stock.materials = Math.max(0, state.stock.materials * 0.8);
          state.events.lastDisasterBanner = 'น้ำท่วมฮวงโห: ที่นา −15% · วัสดุ −20%';
        } else if (disId === 'DS_TYPHOON') {
          state.market.portHaltSeasons = 2;
          state.events.lastDisasterBanner = 'ไต้ฝุ่น: ท่าเรือหยุด 2 ฤดู · โจรสลัดชุกชุม';
        } else if (disId === 'DS_LOCUST') {
          state.events.locustHarvestOverride = true;
          state.events.lastDisasterBanner = 'แล้ง-ตั๊กแตน: ผลผลิตเสียหายหนัก';
        } else if (disId === 'DS_EPIDEMIC') {
          state.events.epidemicBoostSeasons = 2;
          state.events.lastDisasterBanner = 'น้ำหลาก-โรค: โอกาสโรคระบาดสูงขึ้น 2 ฤดู';
        } else if (disId === 'DS_LANDSLIDE') {
          state.market.caravanHaltSeasons = 2;
          state.events.lastDisasterBanner = 'ดินถล่มปิดด่าน: คาราวานหยุด 2 ฤดู';
        }
        state.market.regionalSurge = Math.min(1.0, state.market.regionalSurge + 0.5);
      }
      if (season === 2 && state.player.region === 'north' && weatherObserved === 'disaster') {
        state.events.blizzardWinterOverride = true;
      }

      // 4. Status C Yuan Punitive Force countdown (BP§14)
      if (state.politics.punitiveCooldown > 0) state.politics.punitiveCooldown -= 1;
      if (state.politics.status === 'C' && !state.pendingBattle && !state.pendingRaidChoice) {
        if (state.politics.punitiveEta > 0) {
          state.politics.punitiveEta -= 1;
          if (state.politics.punitiveEta === 0) {
            const range =
              state.stage === 1
                ? [60, 120]
                : state.stage === 2
                  ? [400, 800]
                  : [2000, 4000];
            const [troops, rP] = randInt(state.rngState, range[0]!, range[1]!);
            state.rngState = rP;
            const homeNode = getLocalNodesForRegion(state.player.region)[0]!;
            state.pendingBattle = buildActiveBattle({
              state,
              context: 'punitive_force',
              locationTh: `ทัพปราบหยวนบุก${homeNode.th}`,
              terrain: homeNode.terrain,
              wallLevel: state.buildings.wall,
              isPlayerDefender: true,
              enemyNameTh: 'ทัพปราบราชสำนักหยวน',
              enemyNameZh: '元軍',
              enemyTroops: troops,
              enemyQuality: 1.0,
              enemyMorale: 65,
              enemyComp: [0.45, 0.25, 0.3],
              enemyTacticWeights: [50, 25, 25],
              enemyShieldShare: 0.3,
              enemyMookKind: 'garrison',
            });
            events.push({ type: 'battle_started', payload: { punitive: true } });
          }
        }
      }

      // 5. Title unlocks (BP§13)
      const grantTitle = (tid: TitleId, thName: string) => {
        if (!state.politics.titlesEarned.includes(tid)) {
          state.politics.titlesEarned.push(tid);
          state.chronicle.unshift({
            year,
            season,
            code: 'CH_TITLE',
            iconZh: '號',
            text: `${SEASON_SHORT_TH[season]} ${year}: ได้รับฉายา "${thName}"`,
          });
          events.push({ type: 'title_earned', payload: { titleId: tid } });
        }
      };
      if (state.counters.raidsDefended >= 6) grantTitle('bandit_slayer', 'มือปราบโจร');
      if (state.politics.ruthlessActsCount >= 3) grantTitle('ruthless_warlord', 'ขุนศึกไร้ปรานี');
      if (state.politics.warCaravansCompleted >= 5) grantTitle('black_market_boss', 'เจ้าพ่อตลาดมืด');
      if (shortfall <= 0.5 && (weatherObserved === 'disaster' || state.politics.disasterSurvivedStreak > 0)) {
        state.politics.disasterSurvivedStreak += 1;
        if (state.politics.disasterSurvivedStreak >= 4) grantTitle('granary_savior', 'ผู้กอบกู้ยุ้งฉาง');
      } else if (shortfall > 0.5) {
        state.politics.disasterSurvivedStreak = 0;
      }
      if (state.politics.status !== 'C' && SStanding0 > P0 * 0.05) {
        state.politics.overArmySeasonsStreak += 1;
        if (state.politics.overArmySeasonsStreak >= 6) grantTitle('hidden_fang_wolf', 'หมาป่าซ่อนเขี้ยว');
      } else {
        state.politics.overArmySeasonsStreak = 0;
      }
      if (season === 3) {
        if (state.policy.grainTax === 45) {
          state.politics.highTaxYearsStreak += 1;
          if (state.politics.highTaxYearsStreak >= 2) grantTitle('bloodsucker_official', 'ขุนนางหน้าเลือด');
        } else {
          state.politics.highTaxYearsStreak = 0;
        }
      }

      // 6. Roll next season's market price factor (0.92-1.08) & decay surge/cooldowns
      state.market.prevGrainBuyPrice = computeMarketQuote({
        state,
        good: 'royal_grain',
        side: 'buy',
        amount: 1,
      }).unitPrice;
      const [pRand, rMkt] = randFloat(state.rngState, 0.92, 1.08);
      state.rngState = rMkt;
      state.market.seasonPriceRand = pRand;
      state.market.regionalSurge = Math.max(0, Number((state.market.regionalSurge - 0.1).toFixed(2)));
      if (state.market.caravanHaltSeasons > 0) state.market.caravanHaltSeasons -= 1;
      if (state.market.portHaltSeasons > 0) state.market.portHaltSeasons -= 1;
      if (state.events.canalLaborCutSeasons > 0) state.events.canalLaborCutSeasons -= 1;
      if (state.events.refugeeRaidBoostSeasons > 0) state.events.refugeeRaidBoostSeasons -= 1;
      if (state.events.epidemicBoostSeasons > 0) state.events.epidemicBoostSeasons -= 1;
      for (const k of Object.keys(state.events.cooldowns)) {
        if ((state.events.cooldowns[k] ?? 0) > 0) state.events.cooldowns[k] = state.events.cooldowns[k]! - 1;
      }

      // 7. Roll at most 1 ready Phase 3 choice event (BP§21)
      if (!state.pendingEvent && !state.pendingBattle && !state.pendingRaidChoice && state.elapsed >= 1) {
        const evRoll = rollNextSeasonEvent(state, SStanding0, shortfallRatio);
        state.rngState = evRoll.nextRng;
        if (evRoll.eventId) {
          state.pendingEvent = buildEventModal(state, evRoll.eventId);
          if (state.pendingEvent) {
            events.push({ type: 'event_triggered', payload: { eventId: evRoll.eventId } });
          }
        }
      }
    }

    state.elapsed += 1;
    const nextSeason = ((season + 1) % 4) as SeasonIndex;
    state.season = nextSeason;
    if (nextSeason === 0) {
      state.year += 1;
      state.land += state.pendingLand;
      state.pendingLand = 0;
      state.counters.goodwillUsedThisYear = 0;
      state.politics.taxWaivedThisYear = false;

      const nextRoll = rollWeatherAndOmen(state.rngState);
      state.rngState = nextRoll.nextRng;
      state.crop = {
        type: state.crop.type,
        sownArea: 0,
        careFactor: 1,
        hiddenWeather: nextRoll.weather,
        omen: nextRoll.omen,
        omenVariantIdx: nextRoll.omenVariantIdx,
        ironShortage: false,
        earlyHarvestCollected: 0,
        earlyTaxCollected: 0,
      };
    }

    state.commandsLeft = CONSTANTS.commands.per_stage.v[String(state.stage) as '1' | '2' | '3'];
    state.counters.freeBuyUsedThisSeason = false;
    state.counters.buyValueThisSeason = 0;
    state.counters.mercenariesHiredThisSeason = 0;
    state.localMap.attackedThisSeason = false;
    state.history.popBySeason.push(state.civilians);

    if (
      !state.outcome &&
      !examMode &&
      state.elapsed === CONSTANTS.phase1_rules.end12_season_milestone.v &&
      !state.counters.end12Dismissed
    ) {
      state.outcome = { kind: 'end12', cause: 'SURVIVED_12' };
      events.push({ type: 'end12_reached' });
    }

    events.push({ type: 'season_ended', season: state.season });
  }

  const nextSeasonForCalc = ((season + 1) % 4) as SeasonIndex;
  const nextPerCiv =
    nextSeasonForCalc === 3
      ? state.player.region === 'north' || state.player.region === 'northwest'
        ? CONSTANTS.food.civilian_winter_north.v
        : CONSTANTS.food.civilian_winter.v
      : CONSTANTS.food.civilian.v;
  const nextNeed = Math.max(1, state.civilians * nextPerCiv);
  const civGrainSeasonsLeft = state.stock.civ_grain / nextNeed;

  const report: SeasonReport = {
    year,
    season,
    isForecast,
    workforce: W,
    workforceBreakdown,
    completedBuildings,
    buildingUpkeep,
    materialsProduced,
    ironProduced,
    weaponsProduced,
    craftSilver,
    tradeTaxSilver,
    weather: weatherObserved,
    sownArea: state.crop.sownArea,
    careFactor: state.crop.careFactor,
    harvestFactor,
    harvestTotal,
    harvestBreakdown,
    grainTaxCollected,
    civGrainFromHarvest,
    quotaApplied,
    quotaGrainPaid,
    quotaSilverPaid,
    loyaltyDelta,
    meritDelta,
    civNeed,
    civAteOwn,
    royalReliefUsed,
    feastExtraUsed,
    shortfall,
    shortfallRatio,
    soldierGrainNeed,
    soldierSilverNeed,
    soldiersUnpaid,
    soldiersDeserted,
    granaryCap,
    overflowLoss,
    spoilLoss,
    approvalBefore,
    approvalAfter: state.approval,
    approvalBreakdown,
    civiliansBefore: P0,
    civiliansAfter: state.civilians,
    births: birthsDisp,
    migration: migrationDisp,
    starveDeaths: starveDeathsDisp,
    famineFlee: famineFleeDisp,
    lowApprovalFlee: lowApprovalFleeDisp,
    raid: raidReport,
    riot: riotReport,
    promotedToStage,
    civGrainBefore,
    civGrainAfter: state.stock.civ_grain,
    royalGrainBefore,
    royalGrainAfter: state.stock.royal_grain,
    silverBefore,
    silverAfter: state.stock.silver,
    materialsBefore,
    materialsAfter: state.stock.materials,
    ironBefore,
    ironAfter: state.stock.iron,
    weaponsBefore,
    weaponsAfter: state.stock.weapons,
    civGrainSeasonsLeft,
  };

  if (!isForecast) {
    state.lastReport = report;
  }

  return { state, report, events };
}

export function endSeason(
  state: GameState,
  options?: EngineOptions,
): { state: GameState; report: SeasonReport; events: GameEvent[] } {
  return runSeasonPipeline(state, false, options);
}

export function forecast(state: GameState, options?: EngineOptions): SeasonReport {
  return runSeasonPipeline(state, true, options).report;
}

export function getPreEndWarnings(state: GameState): WarningItem[] {
  const fc = forecast(state);
  const warnings: WarningItem[] = [];
  const W = computeWorkforce(state.civilians, totalSoldiers(state), state.policy.relief);
  const farmers = (W * state.laborPct[0]) / 100;

  if (fc.shortfall > 0.5) {
    warnings.push({
      code: 'civ_grain_short',
      title: 'ข้าวชาวบ้านไม่พอกินฤดูนี้',
      body: `คาดว่าจะขาดข้าวราว ${Math.round(fc.shortfall)} หน่วย (${Math.round(fc.shortfallRatio * 100)}%) ควรซื้อข้าวหรือปรับนโยบายแจกข้าว`,
      actionLabel: 'ไปซื้อข้าว / ปรับนโยบาย',
      targetTab: 'actions',
      severity: 'danger',
    });
  } else if (fc.civGrainSeasonsLeft < 1) {
    warnings.push({
      code: 'civ_grain_short',
      title: 'ข้าวชาวบ้านจะเหลือต่ำกว่า 1 ฤดู',
      body: `หลังจบฤดูนี้ข้าวชาวบ้านจะพออีกเพียง ${fc.civGrainSeasonsLeft.toFixed(1)} ฤดู`,
      actionLabel: 'ดูการจัดการข้าว',
      targetTab: 'economy',
      severity: 'warn',
    });
  }

  if (state.season === 0 && farmers < Math.min(state.land, W * 0.5)) {
    warnings.push({
      code: 'farmers_short',
      title: 'ชาวนาหว่านน้อยในฤดูใบไม้ผลิ',
      body: `ตั้งชาวนาไว้ ${Math.round(farmers)} คน จากที่นา ${Math.round(state.land)} แปลง จะหว่านได้แค่ ${Math.round(Math.min(farmers, state.land))} แปลง`,
      actionLabel: 'ปรับแรงงาน',
      targetTab: 'economy',
      severity: 'warn',
    });
  }
  if (state.season === 2 && state.crop.sownArea > 0 && farmers < state.crop.sownArea - 0.5) {
    const missedRatio = 1 - farmers / state.crop.sownArea;
    const estLost = fc.harvestFactor > 0 ? (fc.harvestTotal / fc.harvestFactor) * missedRatio : 0;
    warnings.push({
      code: 'farmers_short',
      title: 'ชาวนาไม่พอเก็บเกี่ยว',
      body: `มีชาวนา ${Math.round(farmers)} คน นาที่หว่านไว้ ${Math.round(state.crop.sownArea)} แปลง ถ้าอากาศปกติ ข้าวจะเน่าคาทุ่งราว ${Math.round(estLost)} หน่วย`,
      actionLabel: 'ปรับแรงงาน',
      targetTab: 'economy',
      severity: 'danger',
    });
  }

  if (fc.overflowLoss > 0.5) {
    warnings.push({
      code: 'royal_overflow',
      title: 'ข้าวหลวงจะล้นยุ้ง',
      body: `คาดว่าข้าวหลวงเกินความจุ ${Math.round(fc.granaryCap)} จะเสียส่วนเกินครึ่งหนึ่งราว ${Math.round(fc.overflowLoss)} หน่วย`,
      actionLabel: 'ดูยุ้งฉาง',
      targetTab: 'develop',
      severity: 'warn',
    });
  }

  if (fc.soldiersUnpaid) {
    warnings.push({
      code: 'silver_low',
      title: 'เงินหรือข้าวหลวงไม่พอเลี้ยงทหาร',
      body: `ทหารต้องการข้าว ${Math.round(fc.soldierGrainNeed)} และเบี้ย ${Math.round(fc.soldierSilverNeed)} ตำลึง ถ้าขาดทหารจะหนี 30% และความนิยม −2`,
      actionLabel: 'ไปจัดการคลัง',
      targetTab: 'actions',
      severity: 'danger',
    });
  }

  if (state.season === 2) {
    warnings.push({
      code: 'autumn_quota',
      title: 'โควตาภาษีหลวงฤดูใบไม้ร่วง (ส่งครบอัตโนมัติ)',
      body: `คาดว่าจะส่งโควตาราชสำนัก ข้าว ${Math.round(fc.quotaGrainPaid)} หน่วย และเงิน ${Math.round(fc.quotaSilverPaid)} ตำลึง`,
      severity: 'info',
    });
  }

  if (state.commandsLeft > 0) {
    const bonus = Math.min(2, state.commandsLeft);
    warnings.push({
      code: 'commands_left',
      title: `คำสั่งเหลือ ${state.commandsLeft}`,
      body: `ถ้าไม่ใช้ ความนิยม +${bonus}`,
      actionLabel: 'กลับไปใช้คำสั่ง',
      targetTab: 'economy',
      severity: 'info',
    });
  }

  return warnings;
}

export { BUILDINGS_DATA };
