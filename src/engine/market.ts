import { CONSTANTS, getEthnicity, getOccupation, getRegion } from './data';
import type { BreakdownItem, GameState, MarketGoodId, RegionId } from './types';

export const MARKET_GOODS: ReadonlyArray<{ id: MarketGoodId; th: string; zh: string; basePrice: number }> = [
  { id: 'royal_grain', th: 'ข้าว', zh: '糧', basePrice: 0.5 },
  { id: 'materials', th: 'วัสดุ', zh: '木', basePrice: 0.6 },
  { id: 'iron', th: 'เหล็ก', zh: '鐵', basePrice: 1.5 },
  { id: 'weapons', th: 'อาวุธ', zh: '兵', basePrice: 4.0 },
  { id: 'silk', th: 'ผ้าไหม', zh: '絹', basePrice: 8.0 },
  { id: 'salt', th: 'เกลือ', zh: '鹽', basePrice: 3.0 },
  { id: 'tea', th: 'ชา', zh: '茶', basePrice: 4.0 },
  { id: 'dried_fish', th: 'ปลาแห้ง', zh: '魚', basePrice: 0.45 },
  { id: 'horses', th: 'ม้า', zh: '馬', basePrice: 15.0 },
];

export const REGION_SPECIALTY_GOOD: Record<
  RegionId,
  { good: MarketGoodId | null; perWorker: number; th: string }
> = {
  central_plains: { good: null, perWorker: 0, th: 'ไม่มีสินค้าพิเศษ (ย้ายเข้า ×1.3, เกณฑ์ถูก −20%)' },
  jiangnan: { good: 'silk', perWorker: 0.15, th: 'ผ้าไหม (0.15/คน)' },
  mid_yangtze: { good: 'tea', perWorker: 0.3, th: 'ชา (0.30/คน)' },
  southeast_coast: { good: 'salt', perWorker: 0.4, th: 'เกลือ (0.40/คน)' },
  north: { good: 'horses', perWorker: 0.06, th: 'ม้าศึก (0.06/คน)' },
  northwest: { good: 'horses', perWorker: 0.06, th: 'ม้าศึก (0.06/คน)' },
  sichuan_yunnan: { good: 'salt', perWorker: 0.4, th: 'เกลือ (0.40/คน)' },
};

const REGION_ADJACENCY: Record<RegionId, readonly RegionId[]> = {
  central_plains: ['north', 'northwest', 'mid_yangtze', 'jiangnan'],
  jiangnan: ['central_plains', 'mid_yangtze', 'southeast_coast'],
  mid_yangtze: ['central_plains', 'jiangnan', 'southeast_coast', 'sichuan_yunnan', 'northwest'],
  southeast_coast: ['jiangnan', 'mid_yangtze'],
  north: ['central_plains', 'northwest'],
  northwest: ['north', 'central_plains', 'mid_yangtze', 'sichuan_yunnan'],
  sichuan_yunnan: ['northwest', 'mid_yangtze'],
};

const WATER_REGIONS = new Set<RegionId>(['jiangnan', 'mid_yangtze', 'southeast_coast']);

export function getCaravanRouteInfo(from: RegionId, to: RegionId, caravanPostLv: number, hasPromoteMerchants: boolean) {
  const isAdjacent = REGION_ADJACENCY[from].includes(to);
  const seasons = isAdjacent ? 1 : 2;
  const isWater = isAdjacent && WATER_REGIONS.has(from) && WATER_REGIONS.has(to);
  const baseCostPct = isWater
    ? CONSTANTS.caravan.travel_cost_water.v
    : CONSTANTS.caravan.travel_cost_per_region.v;
  const postDiscount = Math.max(0.5, 1 - caravanPostLv * 0.1);
  const decreeDiscount = hasPromoteMerchants ? 0.85 : 1.0;
  const travelCostRate = baseCostPct * postDiscount * decreeDiscount;
  return { isAdjacent, seasons, isWater, travelCostRate };
}

export function getRegionalPriceMul(region: RegionId, good: MarketGoodId): number {
  const pm = CONSTANTS.market.region_mul.v[region] as Record<string, number>;
  if (good === 'royal_grain') return pm.grain ?? 1.0;
  if (good === 'dried_fish') return pm.dried_fish ?? 1.0;
  return pm[good] ?? 1.0;
}

export function getBanknoteValueRate(year: number): number {
  const tbl = CONSTANTS.treasury.banknote_value.v as Record<string, number>;
  const clamped = Math.min(1359, Math.max(1351, year));
  return tbl[String(clamped)] ?? 0;
}

export function computeMarketQuote(params: {
  state: GameState;
  good: MarketGoodId;
  side: 'buy' | 'sell';
  amount: number;
  destRegion?: RegionId;
  ignoreRandom?: boolean;
}): {
  unitPrice: number;
  totalSilver: number;
  depthLimit: number;
  breakdown: BreakdownItem[];
} {
  const { state, good, side, amount, destRegion, ignoreRandom } = params;
  const region = destRegion ?? state.player.region;
  const def = MARKET_GOODS.find((g) => g.id === good)!;
  const occ = getOccupation(state.player.occupation);
  const eth = getEthnicity(state.player.ethnicity);

  const seasonNames = ['spring', 'summer', 'autumn', 'winter'] as const;
  const seasonMul =
    good === 'royal_grain'
      ? CONSTANTS.market.grain_season_mul.v[seasonNames[state.season]!]
      : 1.0;
  const regionMul = getRegionalPriceMul(region, good);

  // War/disaster price surge (BP§8)
  const surge = state.market.regionalSurge ?? 0;
  let warMul = 1.0;
  if (surge > 0) {
    if (good === 'royal_grain' || good === 'salt') warMul = 1 + 0.4 * surge;
    else if (good === 'iron' || good === 'weapons') warMul = 1 + 0.5 * surge;
  }

  // Spread (BP§8: 10% total -> ±5%; poor_merchant 4% -> ±2%)
  const halfSpread = (occ.market_spread ?? 0.1) / 2;
  const spreadMul = side === 'buy' ? 1 + halfSpread : 1 - halfSpread;

  // Trade tax 5% gives -5% buy price (BP§7)
  const lowTaxMul = side === 'buy' && state.policy.tradeTax === 5 ? 0.95 : 1.0;

  // pass_captain court rank gives -20% on buying weapons (BP§14)
  const rankWeaponMul =
    side === 'buy' && good === 'weapons' && state.politics.courtRank !== null ? 0.8 : 1.0;

  // han_north weapon_cost_mul 0.85 (BP§13)
  const ethWeaponMul =
    side === 'buy' && good === 'weapons' ? (eth.weapon_cost_mul ?? 1.0) : 1.0;

  // Per-season random factor 0.92-1.08 (BP§8; bypassed in Phase 1 examMode)
  const randMul = ignoreRandom ? 1.0 : (state.market.seasonPriceRand ?? 1.0);

  const baseUnit =
    def.basePrice * seasonMul * regionMul * warMul * spreadMul * lowTaxMul * rankWeaponMul * ethWeaponMul * randMul;

  // Depth limit D = 0.15 * P * (1 + 0.5 * marketLv)
  const D = Math.max(
    1,
    state.civilians * CONSTANTS.market.depth_x_civilians.v * (1 + (state.buildings.market ?? 0) * 0.5),
  );
  const projectedValue = state.counters.buyValueThisSeason + baseUnit * Math.max(0, amount);
  const stepsOver = Math.floor(projectedValue / D);
  const depthPenalty =
    side === 'buy'
      ? Math.pow(1 + CONSTANTS.market.depth_step_penalty.v, stepsOver)
      : Math.pow(1 - CONSTANTS.market.depth_step_penalty.v, stepsOver);

  // Title: black_market_boss (+15% trade sell profit)
  const titleMul =
    side === 'sell' && state.politics.equippedTitles.includes('black_market_boss') ? 1.15 : 1.0;

  const unitPrice = Math.max(0.05, baseUnit * depthPenalty * titleMul);
  const totalSilver = unitPrice * Math.max(0, amount);

  const breakdown: BreakdownItem[] = [
    { key: 'base', label: `ราคาฐาน${def.th}`, value: def.basePrice, kind: 'base' },
    ...(good === 'royal_grain'
      ? [{ key: 'season', label: '× ตัวคูณฤดู', value: seasonMul, kind: 'mul' as const }]
      : []),
    { key: 'reg', label: `× ภูมิภาค (${getRegion(region).th})`, value: regionMul, kind: 'mul' },
    ...(warMul !== 1 ? [{ key: 'war', label: '× ภัย/สงครามในถิ่น', value: Number(warMul.toFixed(2)), kind: 'mul' as const }] : []),
    { key: 'spread', label: side === 'buy' ? '× ส่วนต่างซื้อ' : '× ส่วนต่างขาย', value: Number(spreadMul.toFixed(2)), kind: 'mul' },
    ...(randMul !== 1 ? [{ key: 'rand', label: '× ความผันผวนตลาดฤดูนี้', value: Number(randMul.toFixed(2)), kind: 'mul' as const }] : []),
    ...(stepsOver > 0
      ? [{ key: 'depth', label: `× เกินเพดาน D (${stepsOver} ขั้น)`, value: Number(depthPenalty.toFixed(2)), kind: 'mul' as const }]
      : []),
    { key: 'total', label: `ราคาต่อหน่วย (${side === 'buy' ? 'ซื้อ' : 'ขาย'})`, value: Number(unitPrice.toFixed(2)), kind: 'total' },
  ];

  return { unitPrice, totalSilver, depthLimit: D, breakdown };
}
