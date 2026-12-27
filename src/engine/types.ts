export type SeasonIndex = 0 | 1 | 2 | 3; // 0=spring, 1=summer, 2=autumn, 3=winter
export type SeasonName = 'spring' | 'summer' | 'autumn' | 'winter';
export type StageId = 1 | 2 | 3 | 4 | 5 | 6;
export type RegionId =
  | 'central_plains'
  | 'jiangnan'
  | 'mid_yangtze'
  | 'southeast_coast'
  | 'north'
  | 'northwest'
  | 'sichuan_yunnan';

export type BuildingId = 'granary' | 'irrigation' | 'wall' | 'barracks';
export type UnitId = 'spear_militia';
export type ResourceId = 'civ_grain' | 'royal_grain' | 'silver' | 'materials' | 'iron' | 'weapons';
export type CropType = 'staple' | 'hardy' | 'cash_crop';
export type WeatherKind = 'good' | 'normal' | 'bad' | 'disaster';
export type OmenKind = 'good' | 'unclear' | 'bad';
export type ReliefPolicy = 'none' | 'fill' | 'feast' | 'ration75';
export type QuotaChoice = 'over' | 'full' | 'half' | 'none';
export type GrainTaxRate = 0 | 10 | 20 | 30 | 45;
export type TradeTaxRate = 5 | 10 | 20 | 35;
export type MiningMode = [number, number]; // [materials%, iron%]
export type CraftMode = 'general';

export interface BreakdownItem {
  key: string;
  label: string;
  detail?: string;
  value: number;
  kind?: 'add' | 'mul' | 'base' | 'total';
}

export interface PlayerProfile {
  nameTh: string;
  nameZh: string;
  banner: string;
  gender: 'male' | 'female';
  ethnicity: 'han_south' | 'han_north' | 'semu' | 'mongol';
  occupation: 'fallen_scholar' | 'ex_officer' | 'poor_merchant' | 'hunter';
  region: RegionId;
  homeCity: number;
}

export interface CropYear {
  type: CropType;
  sownArea: number;
  careFactor: number;
  hiddenWeather: WeatherKind;
  omen: OmenKind;
  omenVariantIdx: number;
  ironShortage: boolean;
  earlyHarvestCollected: number;
  earlyTaxCollected: number;
}

export interface BuildJob {
  buildingId: BuildingId;
  targetLevel: number;
  seasonsLeft: number;
  laborDone: number;
  laborRequired: number;
  silverCost: number;
  materialsCost: number;
}

export interface ChronicleEntry {
  year: number;
  season: SeasonIndex;
  code: string;
  iconZh: string;
  text: string;
}

export interface RaidReport {
  banditId: string;
  banditTh: string;
  banditZh: string;
  banditForce: number;
  ourForce: number;
  defended: boolean;
  grainLost: number;
  silverLost: number;
  civiliansLost: number;
  soldiersLost: number;
  approvalDelta: number;
  prestigeDelta: number;
  textKey: string;
  text: string;
  breakdown: BreakdownItem[];
}

export interface RiotReport {
  rebelForce: number;
  ourForce: number;
  won: boolean;
  civiliansLost: number;
}

export interface SeasonReport {
  year: number;
  season: SeasonIndex;
  isForecast: boolean;
  workforce: number;
  workforceBreakdown: BreakdownItem[];
  // Step 6
  completedBuildings: BuildingId[];
  buildingUpkeep: number;
  // Step 7
  materialsProduced: number;
  ironProduced: number;
  craftSilver: number;
  tradeTaxSilver: number;
  // Step 8
  weather: WeatherKind | null;
  sownArea: number;
  careFactor: number;
  harvestFactor: number;
  harvestTotal: number;
  harvestBreakdown: BreakdownItem[];
  grainTaxCollected: number;
  civGrainFromHarvest: number;
  // Step 9
  quotaApplied: QuotaChoice | null;
  quotaGrainPaid: number;
  quotaSilverPaid: number;
  loyaltyDelta: number;
  meritDelta: number;
  // Step 10
  civNeed: number;
  civAteOwn: number;
  royalReliefUsed: number;
  feastExtraUsed: number;
  shortfall: number;
  shortfallRatio: number;
  // Step 11
  soldierGrainNeed: number;
  soldierSilverNeed: number;
  soldiersUnpaid: boolean;
  soldiersDeserted: number;
  // Step 12
  granaryCap: number;
  overflowLoss: number;
  spoilLoss: number;
  // Step 13
  approvalBefore: number;
  approvalAfter: number;
  approvalBreakdown: BreakdownItem[];
  civiliansBefore: number;
  civiliansAfter: number;
  births: number;
  migration: number;
  starveDeaths: number;
  famineFlee: number;
  lowApprovalFlee: number;
  // Step 16 & 18
  raid: RaidReport | null;
  riot: RiotReport | null;
  // End-of-season snapshot
  civGrainBefore: number;
  civGrainAfter: number;
  royalGrainBefore: number;
  royalGrainAfter: number;
  silverBefore: number;
  silverAfter: number;
  materialsBefore: number;
  materialsAfter: number;
  ironBefore: number;
  ironAfter: number;
  civGrainSeasonsLeft: number;
}

export interface DefeatLedger {
  startPop: number;
  birthsAndMigration: number;
  starveDeaths: number;
  famineFlee: number;
  lowApprovalFlee: number;
  raidDeaths: number;
  riotDeaths: number;
  approvalLossByCause: Record<string, number>;
}

export interface GameState {
  seed: number;
  rngState: number;
  year: number;
  season: SeasonIndex;
  elapsed: number;
  stage: StageId;
  player: PlayerProfile;
  civilians: number;
  soldiers: Record<UnitId, number>;
  discipline: number;
  stock: Record<ResourceId, number>;
  land: number;
  pendingLand: number;
  crop: CropYear;
  laborPct: [number, number, number, number, number];
  miningMode: MiningMode;
  craftMode: CraftMode;
  policy: {
    grainTax: GrainTaxRate;
    tradeTax: TradeTaxRate;
    relief: ReliefPolicy;
    quota: QuotaChoice;
  };
  buildings: Record<BuildingId, number>;
  silverSpent: Record<BuildingId, number>;
  buildQueue: BuildJob[];
  commandsLeft: number;
  counters: {
    freeBuyUsedThisSeason: boolean;
    buyValueThisSeason: number;
    goodwillUsedThisYear: number;
    emergencyLevyCooldown: number;
    riotCalmSeasons: number;
    raidsTotal: number;
    raidsDefended: number;
    end12Dismissed: boolean;
  };
  approval: number;
  loyalty: number;
  prestige: number;
  merit: number;
  history: {
    tradeTaxLast4: number[];
    grainTaxThisYear: number;
    defaultsInRow: number;
    popBySeason: number[];
    shortageLog: Array<{ year: number; season: SeasonIndex; ratio: number; relief: ReliefPolicy }>;
    lastVillageHeadVariant: number;
  };
  ledger: DefeatLedger;
  chronicle: ChronicleEntry[];
  lastReport: SeasonReport | null;
  outcome: null | { kind: 'defeat' | 'end12'; cause: string };
}

export type GameAction =
  | { type: 'set_labor'; pct: [number, number, number, number, number] }
  | { type: 'apply_preset'; preset: 'spring_sow' | 'summer' | 'harvest' | 'winter' | 'war' }
  | { type: 'set_mining_mode'; mode: MiningMode }
  | { type: 'set_crop'; crop: CropType }
  | { type: 'set_relief'; policy: ReliefPolicy }
  | { type: 'set_tax'; grainTax?: GrainTaxRate; tradeTax?: TradeTaxRate }
  | { type: 'buy_grain'; amount: number }
  | { type: 'start_build'; buildingId: BuildingId }
  | { type: 'demolish_building'; buildingId: BuildingId }
  | { type: 'clear_land' }
  | { type: 'recruit_spear'; count: number }
  | { type: 'goodwill_grain' }
  | { type: 'emergency_levy'; kind: 'silver' | 'civ_grain' }
  | { type: 'dismiss_end12' };

export type GameEventType =
  | 'action_applied'
  | 'action_denied'
  | 'grain_bought'
  | 'build_started'
  | 'build_demolished'
  | 'build_completed'
  | 'land_cleared'
  | 'recruited'
  | 'goodwill_given'
  | 'emergency_levy_taken'
  | 'season_ended'
  | 'harvest_collected'
  | 'famine'
  | 'raid_defended'
  | 'raid_lost'
  | 'riot_won'
  | 'defeat'
  | 'end12_reached';

export interface GameEvent {
  type: GameEventType;
  season?: SeasonIndex;
  payload?: Record<string, string | number | boolean>;
}

export interface EngineOptions {
  /** Strictly for BP§26 Exam 4 automated tests (AUDIT A-09 / f). Never enable in normal gameplay. */
  examMode?: boolean;
}

export interface CreateStateOptions {
  examMode?: boolean;
  grainTax?: GrainTaxRate;
  tradeTax?: TradeTaxRate;
}

export interface WarningItem {
  code: 'civ_grain_short' | 'royal_overflow' | 'silver_low' | 'farmers_short' | 'commands_left' | 'autumn_quota';
  title: string;
  body: string;
  actionLabel?: string;
  targetTab?: 'economy' | 'develop' | 'actions';
  severity: 'danger' | 'warn' | 'info';
}

export interface SaveFile {
  format: 'yuan-save';
  version: number;
  dataHash: string;
  savedAt: string;
  checksum: string;
  state: GameState;
}
