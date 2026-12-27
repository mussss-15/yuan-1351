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

export type TerrainId = 'plain' | 'hill' | 'mountain' | 'river_basin' | 'coast';

export type BuildingId =
  | 'granary'
  | 'irrigation'
  | 'wall'
  | 'barracks'
  | 'market'
  | 'watchtower'
  | 'workshop'
  | 'mine_smelter'
  | 'armory'
  | 'stable';

export type UnitId =
  | 'spear_militia'
  | 'hunter_bow'
  | 'scout_cavalry'
  | 'spear_shield'
  | 'crossbow'
  | 'lancer_horse_archer'
  | 'mercenaries';

export type MarketGoodId =
  | 'royal_grain'
  | 'materials'
  | 'iron'
  | 'weapons'
  | 'silk'
  | 'salt'
  | 'tea'
  | 'dried_fish'
  | 'horses';

export type ResourceId =
  | 'civ_grain'
  | 'royal_grain'
  | 'silver'
  | 'banknotes'
  | 'materials'
  | 'iron'
  | 'weapons'
  | 'horses'
  | 'silk'
  | 'salt'
  | 'tea'
  | 'dried_fish';

export type CropType = 'staple' | 'hardy' | 'cash_crop';
export type WeatherKind = 'good' | 'normal' | 'bad' | 'disaster';
export type OmenKind = 'good' | 'unclear' | 'bad';
export type ReliefPolicy = 'none' | 'fill' | 'feast' | 'ration75';
export type QuotaChoice = 'over' | 'full' | 'half' | 'none';
export type GrainTaxRate = 0 | 10 | 20 | 30 | 45;
export type TradeTaxRate = 5 | 10 | 20 | 35;
export type MiningMode = [number, number]; // [materials%, iron%]
export type CraftMode = 'general' | 'weapons' | 'specialty';

export type PoliticalStatus = 'A' | 'B' | 'C';
export type CourtRankId = 'pass_captain' | 'magistrate' | 'governor' | 'grand_pacifier' | 'chancellor';
export type DecreeId = 'open_gates' | 'martial_law' | 'abolish_caste' | 'mobilize' | 'promote_merchants';
export type TitleId =
  | 'granary_savior'
  | 'bloodsucker_official'
  | 'black_market_boss'
  | 'bandit_slayer'
  | 'ruthless_warlord'
  | 'pillar_of_yuan'
  | 'hidden_fang_wolf'
  | 'frontier_rebel';

export type TownsfolkRole = 'village_head' | 'merchant_woman' | 'caravan_trader' | 'inspector' | 'clerk' | 'monk';

export interface ActiveEventChoice {
  id: string;
  label: string;
  detail: string;
  disabled?: boolean;
}

export interface ActiveEventModal {
  id: string;
  title: string;
  narrative: string;
  speakerRole: TownsfolkRole;
  speakerName: string;
  speakerQuote: string;
  quoteKey: string;
  quoteIdx: number;
  choices: ActiveEventChoice[];
}

export interface CaravanMission {
  id: number;
  good: MarketGoodId;
  amount: number;
  valueSent: number;
  destRegion: RegionId;
  seasonsLeft: number;
  isWater: boolean;
  escortSoldiers: number;
}

export type TacticId = 'spear_wall' | 'cavalry_charge' | 'volley';
export type Beat2Choice = 'advance' | 'all_in' | 'gamble' | 'retreat';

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
  portraitIdx?: 0 | 1;
  sublineTh?: string;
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

export interface BanditChiefInfo {
  alias: string;
  realNameTh: string;
  realNameZh: string;
  banditId: string;
  banditTh: string;
  banditZh: string;
  skillId: string;
}

export interface PendingRaidPreBattle {
  banditId: string;
  banditTh: string;
  banditZh: string;
  banditForce: number;
  baseForce: number;
  optionKind: 'hungry_grain' | 'deserter_bribe' | 'mobile_wall' | 'salt_buy';
  optionLabel: string;
  optionDetail: string;
  canUseOption: boolean;
}

export interface PendingChiefCapture {
  chief: BanditChiefInfo;
  source: 'raid_defended' | 'den_5' | 'den_6';
  recruitChancePct: number;
}

export interface BattleSideSummary {
  nameTh: string;
  nameZh: string;
  troops: number;
  militia?: number;
  quality: number;
  morale: number;
  comp: [number, number, number]; // [infantry, ranged, cavalry] shares 0..1
  tacticWeights: [number, number, number]; // [charge, wall, volley] % sum 100
  mookKind: 'bandit' | 'militia' | 'garrison' | 'archer';
  banditId?: string;
}

export interface Beat1Snapshot {
  ourTactic: TacticId;
  enemyTactic: TacticId;
  tacticMul: number;
  outcome: 'win' | 'draw' | 'lose';
  r1: number;
  ourLossRate: number;
  enemyLossRate: number;
  ourMoraleAfter: number;
  enemyMoraleAfter: number;
  r2: number;
  baseV: number;
  winProbAdvance: number;
}

export interface BattleResultSummary {
  won: boolean;
  choice: Beat2Choice;
  ourTotalLossRate: number;
  enemyTotalLossRate: number;
  ourSoldiersLost: number;
  enemyTroopsLost: number;
  vScore: number;
  summaryText: string;
  rewardsText?: string;
}

export interface ActiveBattleState {
  context: 'attack_node' | 'bandit_sweep' | 'stage3_raid' | 'punitive_force';
  targetNodeId?: number;
  locationTh: string;
  terrain: TerrainId;
  wallLevel: number;
  isPlayerDefender: boolean;
  r: number;
  rLabel: string;
  rBreakdown: BreakdownItem[];
  ourSide: BattleSideSummary;
  enemySide: BattleSideSummary;
  intelLevel: number; // from watchtower
  shieldVolleyProtected: boolean;
  phase: 'beat1' | 'beat2' | 'resolved';
  beat1?: Beat1Snapshot;
  result?: BattleResultSummary;
}

export interface LocalMapState {
  ownedNodes: number[];
  clearedDens: number[];
  denChiefs: Record<number, BanditChiefInfo>;
  banditSweepSeasonsLeft: number;
  attackedThisSeason: boolean;
  returnedChief: null | {
    chief: BanditChiefInfo;
    forceMul: number;
  };
}

export interface SeasonReport {
  year: number;
  season: SeasonIndex;
  isForecast: boolean;
  workforce: number;
  workforceBreakdown: BreakdownItem[];
  completedBuildings: BuildingId[];
  buildingUpkeep: number;
  materialsProduced: number;
  ironProduced: number;
  weaponsProduced: number;
  craftSilver: number;
  tradeTaxSilver: number;
  weather: WeatherKind | null;
  sownArea: number;
  careFactor: number;
  harvestFactor: number;
  harvestTotal: number;
  harvestBreakdown: BreakdownItem[];
  grainTaxCollected: number;
  civGrainFromHarvest: number;
  quotaApplied: QuotaChoice | null;
  quotaGrainPaid: number;
  quotaSilverPaid: number;
  loyaltyDelta: number;
  meritDelta: number;
  civNeed: number;
  civAteOwn: number;
  royalReliefUsed: number;
  feastExtraUsed: number;
  shortfall: number;
  shortfallRatio: number;
  soldierGrainNeed: number;
  soldierSilverNeed: number;
  soldiersUnpaid: boolean;
  soldiersDeserted: number;
  granaryCap: number;
  overflowLoss: number;
  spoilLoss: number;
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
  raid: RaidReport | null;
  riot: RiotReport | null;
  promotedToStage: StageId | null;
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
  weaponsBefore: number;
  weaponsAfter: number;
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
  stage2UpgradeSeasonsLeft: number;
  player: PlayerProfile;
  civilians: number;
  soldiers: Partial<Record<UnitId, number>>;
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
    battlesTotal: number;
    battlesWon: number;
    end12Dismissed: boolean;
    mercenariesHiredThisSeason: number;
  };
  localMap: LocalMapState;
  pendingBattle: ActiveBattleState | null;
  pendingRaidChoice: PendingRaidPreBattle | null;
  pendingChiefChoice: PendingChiefCapture | null;
  pendingEvent: ActiveEventModal | null;
  dam1351Status: 'none' | 'available' | 'repaired' | 'missed';
  politics: {
    status: PoliticalStatus;
    courtRank: CourtRankId | null;
    activeDecree: DecreeId | null;
    titlesEarned: TitleId[];
    equippedTitles: TitleId[];
    missedQuotaStreak: number;
    blacklisted: boolean;
    punitiveEta: number; // seasons until Yuan punitive force arrives (0 = none)
    punitiveCooldown: number;
    taxWaivedThisYear: boolean;
    disasterSurvivedStreak: number;
    highTaxYearsStreak: number;
    overArmySeasonsStreak: number;
    warCaravansCompleted: number;
    ruthlessActsCount: number;
    credibility: number;
  };
  market: {
    seasonPriceRand: number;
    prevGrainBuyPrice: number;
    regionalSurge: number;
    caravans: CaravanMission[];
    nextCaravanId: number;
    caravanHaltSeasons: number;
    portHaltSeasons: number;
    lastCaravanSummary: string | null;
  };
  events: {
    cooldowns: Record<string, number>;
    lastQuoteIdx: Record<string, number>;
    canalLaborCutSeasons: number;
    refugeeRaidBoostSeasons: number;
    epidemicBoostSeasons: number;
    blizzardWinterOverride: boolean;
    locustHarvestOverride: boolean;
    lastDisasterBanner: string | null;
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
  | { type: 'set_craft_mode'; mode: CraftMode }
  | { type: 'set_crop'; crop: CropType }
  | { type: 'set_relief'; policy: ReliefPolicy }
  | { type: 'set_tax'; grainTax?: GrainTaxRate; tradeTax?: TradeTaxRate }
  | { type: 'set_quota'; choice: QuotaChoice }
  | { type: 'buy_grain'; amount: number }
  | { type: 'trade_market'; good: MarketGoodId; side: 'buy' | 'sell'; amount: number }
  | { type: 'send_caravan'; good: MarketGoodId; amount: number; destRegion: RegionId; escort: number }
  | { type: 'exchange_banknotes' }
  | { type: 'repair_dam_1351' }
  | { type: 'petition_rank'; rankId: CourtRankId }
  | { type: 'declare_rebellion' }
  | { type: 'set_decree'; decree: DecreeId | null }
  | { type: 'waive_tax_emergency' }
  | { type: 'toggle_equip_title'; titleId: TitleId }
  | { type: 'resolve_event_choice'; choiceId: string }
  | { type: 'start_build'; buildingId: BuildingId }
  | { type: 'demolish_building'; buildingId: BuildingId }
  | { type: 'clear_land' }
  | { type: 'recruit_spear'; count: number }
  | { type: 'recruit_unit'; unitId: UnitId; count: number }
  | { type: 'upgrade_unit'; fromUnit: UnitId; toUnit: UnitId; count: number }
  | { type: 'train_army' }
  | { type: 'bandit_sweep' }
  | { type: 'persuade_node'; nodeId: number }
  | { type: 'attack_node'; nodeId: number }
  | { type: 'battle_beat1'; tactic: TacticId }
  | { type: 'battle_beat2'; choice: Beat2Choice }
  | { type: 'battle_auto_resolve' }
  | { type: 'battle_dismiss' }
  | { type: 'resolve_raid_option'; useOption: boolean }
  | { type: 'resolve_chief_choice'; choice: 'execute' | 'release' | 'recruit' }
  | { type: 'goodwill_grain' }
  | { type: 'emergency_levy'; kind: 'silver' | 'civ_grain' }
  | { type: 'dismiss_end12' };

export type GameEventType =
  | 'action_applied'
  | 'action_denied'
  | 'grain_bought'
  | 'market_traded'
  | 'caravan_sent'
  | 'caravan_returned'
  | 'build_started'
  | 'build_demolished'
  | 'build_completed'
  | 'land_cleared'
  | 'recruited'
  | 'trained'
  | 'node_annexed'
  | 'battle_started'
  | 'battle_beat1'
  | 'battle_won'
  | 'battle_lost'
  | 'battle_retreated'
  | 'chief_resolved'
  | 'stage_promoted'
  | 'rank_promoted'
  | 'rebellion_declared'
  | 'decree_changed'
  | 'event_triggered'
  | 'title_earned'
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
  region?: RegionId;
  player?: Partial<PlayerProfile>;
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
