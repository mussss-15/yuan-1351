import {
  CONSTANTS,
  SEASON_NAMES,
  SEASON_SHORT_TH,
  TEXT_PHASE1,
  getBuildingDef,
  getEthnicity,
  getOccupation,
  getRegion,
  getUnitDef,
} from './data';
import { clamp, floorSafe } from './math';
import { mulberry32Step, randFloat, randInt } from './rng';
import { formatTemplate, resolvePhase1Raid } from './bandits';
import type {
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
  TradeTaxRate,
  WarningItem,
  WeatherKind,
} from './types';

const PHASE1_BUILDINGS: readonly BuildingId[] = ['granary', 'irrigation', 'wall', 'barracks'];

function cloneState(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

export function totalSoldiers(state: Pick<GameState, 'soldiers'>): number {
  return Object.values(state.soldiers).reduce((a, b) => a + b, 0);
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
      laborRequired: 0, // Exam 4 reference (AUDIT f) uses fixed 2-season completion with flat cost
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
  const depthLimit = CONSTANTS.market.depth_x_civilians.v * state.civilians;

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

  // Stepwise depth penalty: every D exceeded raises price by +15% (BP§8)
  const spentBefore = state.counters.buyValueThisSeason;
  const baseTradeValue = amount * baseUnit;
  const totalValueAfter = spentBefore + baseTradeValue;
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
  void totalValueAfter;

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

  // A-14: 70% accurate omen; 30% uniform among the other 2 signals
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
  const eth = getEthnicity(premade.ethnicity);
  const occ = getOccupation(premade.occupation);

  const initialRng = seed >>> 0;
  // A-57: roll first year's hidden weather and omen using the single save PRNG
  const rolled = rollWeatherAndOmen(initialRng);

  const startCivilians = start.civilians;
  const startSoldiers = start.soldiers + (examMode ? 0 : (occ.start_bonus.soldiers ?? 0));
  const startApproval = examMode ? start.approval_base : eth.approval_start;
  const startLoyalty = eth.loyalty_start;
  const startDiscipline = CONSTANTS.start.discipline.v + (examMode ? 0 : (occ.start_discipline_bonus ?? 0));
  const startGrainTax = options?.grainTax ?? (CONSTANTS.treasury.grain_tax_default.v as GrainTaxRate);
  const startTradeTax = options?.tradeTax ?? (CONSTANTS.treasury.trade_tax_default.v as TradeTaxRate);

  const springPreset = CONSTANTS.labor.presets.v.spring_sow as [number, number, number, number, number];

  return {
    seed: seed >>> 0,
    rngState: rolled.nextRng,
    year: CONSTANTS.time.start_year.v,
    season: 0,
    elapsed: 0,
    stage: 1,
    player: {
      nameTh: premade.name_th,
      nameZh: premade.name_zh,
      banner: premade.banner,
      gender: premade.gender as 'male' | 'female',
      ethnicity: premade.ethnicity as GameState['player']['ethnicity'],
      occupation: premade.occupation as GameState['player']['occupation'],
      region: premade.region as GameState['player']['region'],
      homeCity: premade.home_city,
    },
    civilians: startCivilians,
    soldiers: { spear_militia: startSoldiers },
    discipline: startDiscipline,
    stock: {
      civ_grain: start.civ_grain,
      royal_grain: start.royal_grain,
      silver: start.silver,
      materials: start.materials,
      iron: start.iron,
      weapons: start.weapons,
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
    buildings: {
      granary: 0,
      irrigation: 0,
      wall: 0,
      barracks: 0,
    },
    silverSpent: {
      granary: 0,
      irrigation: 0,
      wall: 0,
      barracks: 0,
    },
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
      end12Dismissed: false,
    },
    approval: startApproval,
    loyalty: startLoyalty,
    prestige: start.prestige,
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
    chronicle: [],
    lastReport: null,
    outcome: null,
  };
}

export function canEditTax(state: GameState): boolean {
  // BP§7 + A-55: Winter every year, plus Spring 1351 (first season)
  return state.season === 3 || state.elapsed === 0;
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

    case 'set_crop': {
      if (state.season !== 0) {
        return deny('เลือกพืชได้เฉพาะฤดูใบไม้ผลิ');
      }
      if (action.crop === 'cash_crop') {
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
      // A-20: Phase 1 allows 1 free grain purchase per season
      if (state.counters.freeBuyUsedThisSeason) {
        return deny('เฟส 1 ซื้อข้าวได้ฤดูละ 1 ครั้ง (ฟรี)');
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
      next.counters.freeBuyUsedThisSeason = true;
      next.counters.buyValueThisSeason += quote.totalCost;
      events.push({ type: 'grain_bought', payload: { amount: action.amount, cost: quote.totalCost } });
      return { state: next, events };
    }

    case 'start_build': {
      if (!PHASE1_BUILDINGS.includes(action.buildingId)) {
        return deny('อาคารนี้ยังไม่ปลดล็อกในขั้น 1');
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
      if (state.stock.silver < cost.silver - 1e-9) {
        return deny('เงินไม่พอ');
      }
      if (state.stock.materials < cost.materials - 1e-9) {
        return deny('วัสดุไม่พอ');
      }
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
      if (current < 1) {
        return deny('ไม่มีอาคารนี้ให้รื้อ');
      }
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
      if (state.commandsLeft < 1) {
        return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      }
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
      if (options?.examMode) {
        next.land += landGain;
      } else {
        // BP§4: พร้อมใช้ใบไม้ผลิถัดไป
        next.pendingLand += landGain;
      }
      events.push({ type: 'land_cleared', payload: { landGain } });
      return { state: next, events };
    }

    case 'recruit_spear': {
      if (state.commandsLeft < 1) return deny('คำสั่งหมดแล้วสำหรับฤดูนี้');
      const count = Math.floor(action.count);
      if (count <= 0) return deny('จำนวนเกณฑ์ต้องมากกว่า 0');
      const S = totalSoldiers(state);
      const hardCap = floorSafe(state.civilians * CONSTANTS.population.standing_army_hard_cap.v);
      const maxPerCmd = Math.max(
        CONSTANTS.army.recruit_per_command.v.min,
        floorSafe(state.civilians * CONSTANTS.army.recruit_per_command.v.x_civilians),
      );
      if (count > maxPerCmd) return deny(`เกณฑ์ได้ไม่เกิน ${maxPerCmd} คนต่อคำสั่ง`);
      if (S + count > hardCap) return deny(`เกินเพดานแข็ง 10% ของพลเรือน (${hardCap} คน)`);

      const spear = getUnitDef('spear_militia');
      const eth = getEthnicity(state.player.ethnicity);
      const overFree = (S + count) / state.civilians > CONSTANTS.population.standing_army_free_ratio.v;
      const overMul = overFree ? CONSTANTS.population.over_free_recruit_cost_mul.v : 1.0;
      const cost = count * spear.silver * (eth.recruit_cost_mul ?? 1.0) * overMul;
      if (state.stock.silver < cost - 1e-9) return deny('เงินไม่พอเกณฑ์ทหาร');

      next.stock.silver = Math.max(0, next.stock.silver - cost);
      const prevS = S;
      const newS = prevS + count;
      const newDisc = CONSTANTS.army.discipline.v.new + (state.buildings.barracks > 0 ? 5 : 0);
      next.discipline = newS > 0 ? (state.discipline * prevS + newDisc * count) / newS : newDisc;
      next.soldiers.spear_militia = (next.soldiers.spear_militia ?? 0) + count;
      next.commandsLeft -= 1;
      events.push({ type: 'recruited', payload: { count, cost } });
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
        const gain = state.civilians * cfg.silver_x_civilians;
        next.stock.silver += gain;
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

/**
 * Core Stage C pipeline (BP§3 Steps 6–14, 16, 18, 19).
 * Shared identically by endSeason() and forecast().
 * When isForecast = true: uses normal weather, skips raids/riots, never advances rngState.
 */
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

  // ------------------------------------------------------------------
  // STEP 6: Construction progresses (completed buildings take effect NEXT season per BP§3) + Building upkeep
  // ------------------------------------------------------------------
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

  // ------------------------------------------------------------------
  // STEP 7: Production (forestry/mining, crafts general work, trade tax)
  // ------------------------------------------------------------------
  const [matPct, ironPct] = state.miningMode;
  const hunterMatMul = !examMode && occ.materials_mul ? occ.materials_mul : 1.0;
  const materialsProduced = forestWorkers * (matPct / 100) * CONSTANTS.labor.materials_per_worker.v * hunterMatMul;
  const ironProduced = forestWorkers * (ironPct / 100) * CONSTANTS.labor.iron_per_worker.v;
  state.stock.materials += materialsProduced;
  state.stock.iron += ironProduced;

  const craftSilver = craftWorkers * CONSTANTS.labor.general_work_silver.v;
  state.stock.silver += craftSilver;

  const tradeTaxVolumeMap: Record<TradeTaxRate, number> = {
    5: CONSTANTS.treasury.trade_tax.v['5'].volume,
    10: CONSTANTS.treasury.trade_tax_standard.v.volume,
    20: CONSTANTS.treasury.trade_tax.v['20'].volume,
    35: CONSTANTS.treasury.trade_tax.v['35'].volume,
  };
  const ethTradeMul = !examMode ? (eth.trade_value_mul ?? 1.0) : 1.0;
  const tradeValue = tradeWorkers * CONSTANTS.labor.trade_value_per_worker.v * tradeTaxVolumeMap[state.policy.tradeTax] * ethTradeMul;
  const tradeTaxSilver = tradeValue * (state.policy.tradeTax / 100);
  state.stock.silver += tradeTaxSilver;
  state.history.tradeTaxLast4 = [...state.history.tradeTaxLast4, tradeTaxSilver].slice(-4);

  // ------------------------------------------------------------------
  // STEP 8: Farming (Spring sow / Summer care + south 20% / Autumn harvest + grain tax)
  // ------------------------------------------------------------------
  const irrLv = state.buildings.irrigation;
  const fertility = examMode ? CONSTANTS.phase1_test_overrides.village_exam.v.fertility_override : reg.fertility;
  const charFarmMul = examMode ? 1.0 : (eth.farm_yield_mul ?? 1.0);
  const isSouthernEarly = !examMode && CONSTANTS.farming.southern_regions.v.includes(state.player.region);
  const cropKey = state.crop.type === 'hardy' ? 'hardy' : 'staple';
  const cropDef = CONSTANTS.farming.crops.v[cropKey];

  let weatherObserved: WeatherKind | null = null;
  let harvestFactor = 1.0;
  let harvestTotal = 0;
  let grainTaxCollected = 0;
  let civGrainFromHarvest = 0;
  const harvestBreakdown: BreakdownItem[] = [];

  if (season === 0) {
    // Spring: check iron tool shortage & compute sown area A
    const ironShortage = !examMode && state.stock.iron < P0 * CONSTANTS.farming.tool_iron_ratio.v;
    state.crop.ironShortage = ironShortage;
    state.crop.sownArea = Math.min(farmWorkers, state.land);
    state.crop.careFactor = 1.0;
    state.crop.earlyHarvestCollected = 0;
    state.crop.earlyTaxCollected = 0;
  } else if (season === 1) {
    // Summer: care factor + southern 20% early harvest (A-13)
    const A = state.crop.sownArea;
    state.crop.careFactor = A > 0 ? Math.min(1, farmWorkers / (0.5 * A)) : 0;

    if (isSouthernEarly && A > 0) {
      const wUsed: WeatherKind = isForecast ? 'normal' : state.crop.hiddenWeather;
      const wMul = effectiveWeatherMul(wUsed, state.crop.type, irrLv);
      const irrYieldMul = 1 + CONSTANTS.farming.irrigation_yield_per_level.v * irrLv;
      const toolMul = state.crop.ironShortage ? 1 + CONSTANTS.farming.tool_shortage_yield.v : 1.0;
      const earlyShare = CONSTANTS.farming.southern_early_share.v;
      harvestTotal =
        earlyShare * A * cropDef.yield * fertility * irrYieldMul * state.crop.careFactor * 1.0 * wMul * charFarmMul * toolMul;
      grainTaxCollected = harvestTotal * (state.policy.grainTax / 100);
      civGrainFromHarvest = harvestTotal - grainTaxCollected;
      state.stock.royal_grain += grainTaxCollected;
      state.stock.civ_grain += civGrainFromHarvest;
      state.crop.earlyHarvestCollected = harvestTotal;
      state.crop.earlyTaxCollected = grainTaxCollected;
      state.history.grainTaxThisYear += grainTaxCollected;
      if (!isForecast && harvestTotal > 0) events.push({ type: 'harvest_collected', payload: { amount: harvestTotal } });

      harvestBreakdown.push(
        { key: 'sown', label: 'พื้นที่หว่าน A', value: Number(A.toFixed(1)), kind: 'base' },
        { key: 'early_share', label: '× สัดส่วนภาคใต้มาเร็ว (A-13)', value: earlyShare, kind: 'mul' },
        { key: 'crop', label: `× ${cropDef.th} ต่อแปลง`, value: cropDef.yield, kind: 'mul' },
        { key: 'fert', label: `× ความอุดม${reg.th}`, value: fertility, kind: 'mul' },
        { key: 'irr', label: `× ชลประทานระดับ ${irrLv}`, value: Number(irrYieldMul.toFixed(2)), kind: 'mul' },
        { key: 'care', label: '× ดูแลฤดูร้อน', value: Number(state.crop.careFactor.toFixed(2)), kind: 'mul' },
        { key: 'weather', label: `× อากาศ (${isForecast ? 'ปกติ' : wUsed})`, value: Number(wMul.toFixed(2)), kind: 'mul' },
        { key: 'char', label: `× เชื้อชาติ (${eth.th})`, value: charFarmMul, kind: 'mul' },
      );
      if (state.crop.ironShortage) {
        harvestBreakdown.push({ key: 'iron_tool', label: '× ขาดเหล็กทำเครื่องมือ', value: 0.9, kind: 'mul' });
      }
      harvestBreakdown.push({ key: 'total', label: 'ได้ข้าวปลายฤดูร้อน', value: Math.round(harvestTotal), kind: 'total' });
    }
  } else if (season === 2) {
    // Autumn: main harvest
    const A = state.crop.sownArea;
    harvestFactor = A > 0 ? Math.min(1, farmWorkers / A) : 0;
    const wUsed: WeatherKind = isForecast ? 'normal' : state.crop.hiddenWeather;
    weatherObserved = wUsed;
    const wMul = effectiveWeatherMul(wUsed, state.crop.type, irrLv);
    const irrYieldMul = 1 + CONSTANTS.farming.irrigation_yield_per_level.v * irrLv;
    const toolMul = state.crop.ironShortage ? 1 + CONSTANTS.farming.tool_shortage_yield.v : 1.0;
    const autumnShare = isSouthernEarly ? 1 - CONSTANTS.farming.southern_early_share.v : 1.0;

    harvestTotal =
      autumnShare *
      A *
      cropDef.yield *
      fertility *
      irrYieldMul *
      state.crop.careFactor *
      harvestFactor *
      wMul *
      charFarmMul *
      toolMul;
    grainTaxCollected = harvestTotal * (state.policy.grainTax / 100);
    civGrainFromHarvest = harvestTotal - grainTaxCollected;
    state.stock.royal_grain += grainTaxCollected;
    state.stock.civ_grain += civGrainFromHarvest;
    state.history.grainTaxThisYear += grainTaxCollected;
    if (!isForecast && harvestTotal > 0) events.push({ type: 'harvest_collected', payload: { amount: harvestTotal } });

    const weatherTh: Record<WeatherKind, string> = {
      good: 'ดี',
      normal: 'ปกติ',
      bad: 'แย่',
      disaster: 'หายนะ',
    };
    harvestBreakdown.push(
      { key: 'sown', label: 'พื้นที่หว่านฤดูใบไม้ผลิ', detail: 'น้อยกว่าระหว่างชาวนากับที่นา', value: Number(A.toFixed(1)), kind: 'base' },
      { key: 'crop', label: `× ${cropDef.th} ต่อแปลง`, detail: 'พืชที่เลือกปีนี้', value: cropDef.yield, kind: 'mul' },
      { key: 'fert', label: `× ความอุดม${reg.th}`, detail: 'ถิ่นเกิด', value: fertility, kind: 'mul' },
      { key: 'irr', label: `× ชลประทาน`, detail: irrLv > 0 ? `ระดับ ${irrLv}` : 'ยังไม่มี', value: Number(irrYieldMul.toFixed(2)), kind: 'mul' },
      { key: 'care', label: '× ดูแลฤดูร้อน', detail: 'ชาวนา ÷ (0.5 × A) ไม่เกิน 1', value: Number(state.crop.careFactor.toFixed(2)), kind: 'mul' },
      { key: 'harv', label: '× เก็บเกี่ยว', detail: `ชาวนา ${Math.round(farmWorkers)} ÷ พื้นที่ ${Math.round(A)} ไม่เกิน 1`, value: Number(harvestFactor.toFixed(2)), kind: 'mul' },
      { key: 'weather', label: `× อากาศ${weatherTh[wUsed]}`, detail: 'ปีนี้ (รวมผลพืชทนและชลประทาน)', value: Number(wMul.toFixed(2)), kind: 'mul' },
      { key: 'char', label: '× ตัวละคร', detail: examMode ? 'โหมดข้อสอบ' : eth.th, value: charFarmMul, kind: 'mul' },
    );
    if (isSouthernEarly) {
      harvestBreakdown.push({ key: 'south_share', label: '× สัดส่วนรอบใบไม้ร่วง (ภาคใต้)', detail: 'เก็บล่วงหน้าไปแล้ว 20% ปลายร้อน', value: autumnShare, kind: 'mul' });
    }
    if (state.crop.ironShortage) {
      harvestBreakdown.push({ key: 'iron_tool', label: '× ขาดเหล็กทำเครื่องมือ', detail: 'เหล็ก < 2% ของพลเรือนตอนใบไม้ผลิ', value: 0.9, kind: 'mul' });
    }
    harvestBreakdown.push({ key: 'total', label: 'ได้ข้าวรอบใบไม้ร่วง', value: Math.round(harvestTotal), kind: 'total' });
  }

  // ------------------------------------------------------------------
  // STEP 9: Imperial Quota (Autumn only, under Yuan; Phase 1 locked to 'full' per A-46, auto-downgrade if short per A-16)
  // ------------------------------------------------------------------
  let quotaApplied: SeasonReport['quotaApplied'] = null;
  let quotaGrainPaid = 0;
  let quotaSilverPaid = 0;
  let loyaltyDelta = 0;
  let meritDelta = 0;

  if (season === 2) {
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
      // A-46 + A-16: default 'full'; if unable to pay full, downgrade to highest affordable ('half' -> 'none')
      let chosen: 'full' | 'half' | 'none' = 'full';
      if (state.stock.royal_grain + 1e-9 < fullGrainDue || state.stock.silver + 1e-9 < fullSilverDue) {
        if (state.stock.royal_grain + 1e-9 >= fullGrainDue * 0.5 && state.stock.silver + 1e-9 >= fullSilverDue * 0.5) {
          chosen = 'half';
        } else {
          chosen = 'none';
        }
      }
      const qCfg = CONSTANTS.treasury.quota_choices.v[chosen];
      quotaApplied = chosen;
      quotaGrainPaid = fullGrainDue * qCfg.mul;
      quotaSilverPaid = fullSilverDue * qCfg.mul;
      state.stock.royal_grain = Math.max(0, state.stock.royal_grain - quotaGrainPaid);
      state.stock.silver = Math.max(0, state.stock.silver - quotaSilverPaid);
      loyaltyDelta = qCfg.loyalty;
      meritDelta = qCfg.merit;
      state.loyalty = clamp(state.loyalty + loyaltyDelta, 0, 100);
      state.merit += meritDelta;
      if (chosen === 'none') {
        state.history.defaultsInRow += 1;
      } else {
        state.history.defaultsInRow = 0;
      }
    }
    state.history.grainTaxThisYear = 0;
  }

  // ------------------------------------------------------------------
  // STEP 10: Civilian Food Consumption -> Royal Relief -> Shortfall F
  // ------------------------------------------------------------------
  const isNorthWinter =
    season === 3 && (state.player.region === 'north' || state.player.region === 'northwest') && !examMode;
  const basePerCiv =
    season === 3
      ? isNorthWinter
        ? CONSTANTS.food.civilian_winter_north.v
        : CONSTANTS.food.civilian_winter.v
      : CONSTANTS.food.civilian.v;
  const rationMul = state.policy.relief === 'ration75' ? CONSTANTS.food.relief_policies.v.ration75.consume : 1.0;
  const civNeed = P0 * basePerCiv * rationMul;

  const civAteOwn = Math.min(state.stock.civ_grain, civNeed);
  state.stock.civ_grain = Math.max(0, state.stock.civ_grain - civAteOwn);
  let shortfall = Math.max(0, civNeed - civAteOwn);

  let royalReliefUsed = 0;
  let feastExtraUsed = 0;
  let refusedReliefWithStock = false;
  let feastActive = false;

  if (state.policy.relief === 'none') {
    if (shortfall > 1e-9 && state.stock.royal_grain > 1e-9) {
      refusedReliefWithStock = true;
    }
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

  // Exam 4 special mode ONLY (AUDIT f): auto-buy grain shortfall with remaining silver at 0.5*seasonMul*1.05
  if (examMode && shortfall > 1e-9 && state.stock.silver > 1e-9) {
    const unitP = computeGrainBuyPrice(state, 1, { examMode: true }).unitPrice;
    const canBuy = Math.min(shortfall, state.stock.silver / unitP);
    state.stock.silver = Math.max(0, state.stock.silver - canBuy * unitP);
    shortfall = Math.max(0, shortfall - canBuy);
  }

  const shortfallRatio = civNeed > 0 ? clamp(shortfall / civNeed, 0, 1) : 0;

  // ------------------------------------------------------------------
  // STEP 11: Soldiers Eat Royal Grain & Silver Upkeep (A-37: penalty ONCE per season)
  // ------------------------------------------------------------------
  const soldierGrainNeed = S0 * CONSTANTS.food.soldier_home.v;
  const spearUpkeep = getUnitDef('spear_militia').upkeep;
  const officerUpkeepMul =
    !examMode && state.player.occupation === 'ex_officer' && state.elapsed < 12
      ? (occ.upkeep_mul_first_12_seasons ?? 1.0)
      : 1.0;
  const soldierSilverNeed = S0 * spearUpkeep * officerUpkeepMul;

  const grainUnpaid = state.stock.royal_grain + 1e-9 < soldierGrainNeed;
  const silverUnpaid = state.stock.silver + 1e-9 < soldierSilverNeed;
  const soldiersUnpaid = S0 > 0 && (grainUnpaid || silverUnpaid);

  state.stock.royal_grain = Math.max(0, state.stock.royal_grain - soldierGrainNeed);
  state.stock.silver = Math.max(0, state.stock.silver - soldierSilverNeed);

  let soldiersDeserted = 0;
  if (soldiersUnpaid) {
    if (!examMode) {
      const kept = floorSafe(S0 * (1 - CONSTANTS.treasury.unpaid_desert.v));
      soldiersDeserted = S0 - kept;
      state.soldiers.spear_militia = kept;
      state.discipline = clamp(state.discipline + CONSTANTS.treasury.unpaid_discipline.v, 0, 100);
    }
  }

  // ------------------------------------------------------------------
  // STEP 12: Granary Overflow (A-54) & Royal Grain Spoilage
  // ------------------------------------------------------------------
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

  // ------------------------------------------------------------------
  // STEP 13: Approval & Population Changes (single floorSafe at end of step!)
  // ------------------------------------------------------------------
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
    const fedBonus = CONSTANTS.approval.fed_bonus.v;
    appDelta += fedBonus;
    approvalBreakdown.push({ key: 'fed', label: 'ชาวบ้านกินอิ่มทุกคน', value: fedBonus, kind: 'add' });
  } else {
    const hungerPen = CONSTANTS.approval.shortage_x_f.v * shortfallRatio;
    appDelta += hungerPen;
    approvalBreakdown.push({ key: 'hunger', label: `ขาดข้าว ${(shortfallRatio * 100).toFixed(0)}%`, value: Number(hungerPen.toFixed(1)), kind: 'add' });
    state.ledger.approvalLossByCause.POP_HUNGER! += Math.abs(hungerPen);
  }

  if (soldiersUnpaid) {
    const unp = CONSTANTS.treasury.unpaid_approval.v;
    appDelta += unp;
    approvalBreakdown.push({ key: 'unpaid', label: 'ขาดข้าวหรือเบี้ยเลี้ยงทหาร', value: unp, kind: 'add' });
  }

  // A-15: Standing army over 5% of P (exact decimal penalty)
  const SNow = totalSoldiers(state);
  const armyPct = P0 > 0 ? (SNow / P0) * 100 : 0;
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
    const bonus = CONSTANTS.food.relief_policies.v.feast.approval;
    appDelta += bonus;
    approvalBreakdown.push({ key: 'feast', label: 'นโยบายแจกเกินอิ่ม', value: bonus, kind: 'add' });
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

  // Population changes (float math, single floorSafe at end of step 13)
  let birthsFloat = 0;
  let migrationFloat = 0;
  let starveDeathsFloat = 0;
  let famineFleeFloat = 0;
  let lowApprovalFleeFloat = 0;

  if (shortfallRatio > 1e-9) {
    starveDeathsFloat = state.policy.relief === 'ration75' ? 0 : P0 * shortfallRatio * CONSTANTS.population.famine_death_x_f.v;
    famineFleeFloat = P0 * shortfallRatio * CONSTANTS.population.famine_flee_x_f.v;
    state.history.shortageLog.push({ year, season, ratio: shortfallRatio, relief: state.policy.relief });
    if (!isForecast && starveDeathsFloat >= 0.5) {
      events.push({ type: 'famine', payload: { deaths: Math.round(starveDeathsFloat) } });
    }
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

  const nextCiviliansAfterPop = Math.max(
    0,
    floorSafe(P0 + birthsFloat + migrationFloat - starveDeathsFloat - famineFleeFloat - lowApprovalFleeFloat),
  );
  state.civilians = nextCiviliansAfterPop;

  const birthsDisp = Math.round(birthsFloat);
  const migrationDisp = Math.round(migrationFloat);
  const starveDeathsDisp = Math.round(starveDeathsFloat);
  const famineFleeDisp = Math.round(famineFleeFloat);
  const lowApprovalFleeDisp = Math.round(lowApprovalFleeFloat);

  state.ledger.birthsAndMigration += birthsDisp + migrationDisp;
  state.ledger.starveDeaths += starveDeathsDisp;
  state.ledger.famineFlee += famineFleeDisp;
  state.ledger.lowApprovalFlee += lowApprovalFleeDisp;

  // ------------------------------------------------------------------
  // STEP 16: Bandit Raid (no raid on elapsed === 0; skipped during forecast)
  // ------------------------------------------------------------------
  let raidReport: RaidReport | null = null;
  if (!isForecast && state.elapsed > 0) {
    const raidChance = CONSTANTS.raid.chance.v[SEASON_NAMES[season]!];
    const [uRaid, rngAfterCheck] = mulberry32Step(state.rngState);
    state.rngState = rngAfterCheck;

    if (uRaid < raidChance) {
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
      state.counters.raidsTotal += 1;

      if (report.defended) {
        state.counters.raidsDefended += 1;
        state.approval = clamp(state.approval + report.approvalDelta, 0, 100);
        state.prestige = clamp(state.prestige + report.prestigeDelta, 0, 100);
        state.soldiers.spear_militia = Math.max(0, (state.soldiers.spear_militia ?? 0) - report.soldiersLost);
        events.push({ type: 'raid_defended', payload: { bandit: report.banditTh } });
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

  // ------------------------------------------------------------------
  // STEP 18: Check Riot (approval <= 0), Defeat, and 12-season milestone
  // ------------------------------------------------------------------
  let riotReport: RiotReport | null = null;
  if (!isForecast) {
    if (state.approval <= 0 && state.counters.riotCalmSeasons <= 0) {
      if (examMode) {
        state.outcome = { kind: 'defeat', cause: 'LOSE_RIOT' };
        events.push({ type: 'defeat', payload: { cause: 'LOSE_RIOT' } });
      } else {
        // A-17 shortcut riot battle
        const riotCfg = CONSTANTS.approval.riot.v;
        const sc = CONSTANTS.approval.riot_phase1_shortcut.v;
        const rebelForce = floorSafe(state.civilians * riotCfg.rebels_x_civilians * riotCfg.power_each);
        const [rMin, rMax] = sc.rand as [number, number];
        const [rVal, nextR] = randFloat(state.rngState, rMin, rMax);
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
  }

  // ------------------------------------------------------------------
  // STEP 19: Chronicle, Apply completed buildings for NEXT season, Advance time
  // ------------------------------------------------------------------
  if (!isForecast) {
    // A-48: Chronicle records disaster survived, raids, and famine seasons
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
        text: formatTemplate(TEXT_PHASE1.chronicle.CH_FAMINE, {
          ฤดู: SEASON_SHORT_TH[season]!,
          ปี: year,
          n: starveDeathsDisp,
        }),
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

    // Apply buildings finished in Step 6 so they take effect starting NEXT season
    for (const bid of completedBuildings) {
      state.buildings[bid] = (state.buildings[bid] ?? 0) + 1;
    }

    // Decrement cooldowns
    if (state.counters.emergencyLevyCooldown > 0) state.counters.emergencyLevyCooldown -= 1;
    if (state.counters.riotCalmSeasons > 0) state.counters.riotCalmSeasons -= 1;

    // Advance season clock
    state.elapsed += 1;
    const nextSeason = ((season + 1) % 4) as SeasonIndex;
    state.season = nextSeason;
    if (nextSeason === 0) {
      state.year += 1;
      state.land += state.pendingLand;
      state.pendingLand = 0;
      state.counters.goodwillUsedThisYear = 0;

      // Roll new year's hidden weather and omen
      const nextRoll = rollWeatherAndOmen(state.rngState);
      state.rngState = nextRoll.nextRng;
      state.crop = {
        type: state.crop.type === 'hardy' ? 'hardy' : 'staple',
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

    state.commandsLeft = CONSTANTS.commands.per_stage.v[String(state.stage) as '1'];
    state.counters.freeBuyUsedThisSeason = false;
    state.counters.buyValueThisSeason = 0;
    state.history.popBySeason.push(state.civilians);

    // A-58: 12-season Phase 1 milestone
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

  // Compute how many seasons current civ_grain can feed civilians next season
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
