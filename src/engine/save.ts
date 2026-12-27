import { DATA_HASH, fnv1aHex } from './data';
import { generateBanditChief } from './localMap';
import type { GameState, RegionId, SaveFile } from './types';

export const SAVE_VERSION = 3;

export type MigrationFn = (state: Record<string, unknown>) => Record<string, unknown>;

export const migrations: Record<number, MigrationFn> = {
  // v1 (Phase 1) -> v2 (Phase 2: local map, 2-beat battle, Tier 1-2 units, Stage 2-3 buildings)
  1: (oldState) => {
    const s = JSON.parse(JSON.stringify(oldState)) as Record<string, any>;
    const rng0 = (typeof s.rngState === 'number' ? s.rngState : 1351) >>> 0;
    const region = (s.player?.region ?? 'mid_yangtze') as RegionId;
    const c5 = generateBanditChief(rng0, 'forest_bandits', region);
    const c6 = generateBanditChief(c5.nextRng, 'deserters', region);

    s.stage2UpgradeSeasonsLeft = 0;
    s.stock = { horses: 0, ...(s.stock ?? {}) };
    s.buildings = {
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
      ...(s.buildings ?? {}),
    };
    s.silverSpent = {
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
      ...(s.silverSpent ?? {}),
    };
    s.counters = {
      battlesTotal: 0,
      battlesWon: 0,
      mercenariesHiredThisSeason: 0,
      ...(s.counters ?? {}),
    };
    s.localMap = {
      ownedNodes: [1],
      clearedDens: [],
      denChiefs: { 5: c5.chief, 6: c6.chief },
      banditSweepSeasonsLeft: 0,
      attackedThisSeason: false,
      returnedChief: null,
    };
    s.pendingBattle = null;
    s.pendingRaidChoice = null;
    s.pendingChiefChoice = null;
    s.rngState = c6.nextRng;
    return s;
  },
  // v2 (Phase 2) -> v3 (Phase 3: full market, caravans, politics A/B/C, titles, events, 1351 dam)
  2: (oldState) => {
    const s = JSON.parse(JSON.stringify(oldState)) as Record<string, any>;
    s.stock = {
      banknotes: 0,
      silk: 0,
      salt: 0,
      tea: 0,
      dried_fish: 0,
      ...(s.stock ?? {}),
    };
    s.pendingEvent = null;
    s.dam1351Status =
      s.player?.region === 'central_plains' && s.year === 1351 && s.season === 0 ? 'available' : 'none';
    s.politics = {
      status: 'A',
      courtRank: null,
      activeDecree: null,
      titlesEarned: [],
      equippedTitles: [],
      missedQuotaStreak: s.history?.defaultsInRow ?? 0,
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
    };
    s.market = {
      seasonPriceRand: 1.0,
      prevGrainBuyPrice: 0.55,
      regionalSurge: 0,
      caravans: [],
      nextCaravanId: 1,
      caravanHaltSeasons: 0,
      portHaltSeasons: 0,
      lastCaravanSummary: null,
    };
    s.events = {
      cooldowns: {},
      lastQuoteIdx: {},
      canalLaborCutSeasons: 0,
      refugeeRaidBoostSeasons: 0,
      epidemicBoostSeasons: 0,
      blizzardWinterOverride: false,
      locustHarvestOverride: false,
      lastDisasterBanner: null,
    };
    return s;
  },
};

export function computeChecksum(state: GameState): string {
  return fnv1aHex(JSON.stringify(state));
}

export function createSaveFile(state: GameState, savedAtIso = ''): SaveFile {
  return {
    format: 'yuan-save',
    version: SAVE_VERSION,
    dataHash: DATA_HASH,
    savedAt: savedAtIso,
    checksum: computeChecksum(state),
    state,
  };
}

export type ParseSaveResult =
  | { ok: true; save: SaveFile; dataHashMismatch: boolean }
  | { ok: false; error: string };

export function parseAndValidateSave(rawJson: string): ParseSaveResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'ไฟล์ไม่ใช่ JSON ที่ถูกต้อง' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'โครงสร้างไฟล์เซฟไม่ถูกต้อง' };
  }

  const obj = parsed as Partial<SaveFile>;
  if (obj.format !== 'yuan-save') {
    return { ok: false, error: 'ไม่ใช่ไฟล์เซฟของเกมปลายหยวน (format ไม่ตรง)' };
  }

  if (typeof obj.version !== 'number' || !Number.isInteger(obj.version) || obj.version < 1) {
    return { ok: false, error: 'เลขเวอร์ชันเซฟไม่ถูกต้อง' };
  }

  if (obj.version > SAVE_VERSION) {
    return {
      ok: false,
      error: `ไฟล์เซฟเป็นเวอร์ชัน ${obj.version} ซึ่งใหม่กว่าโปรแกรมรุ่นนี้ (รองรับสูงสุดเวอร์ชัน ${SAVE_VERSION})`,
    };
  }

  if (!obj.state || typeof obj.state !== 'object') {
    return { ok: false, error: 'ไม่พบข้อมูลสถานะเกมในไฟล์เซฟ' };
  }

  const expectedChecksum = computeChecksum(obj.state as GameState);
  if (typeof obj.checksum !== 'string' || obj.checksum !== expectedChecksum) {
    return { ok: false, error: 'Checksum ไม่ตรงกัน ไฟล์เซฟอาจเสียหายหรือถูกแก้ไข' };
  }

  const st = obj.state as Partial<GameState>;
  if (
    typeof st.seed !== 'number' ||
    typeof st.rngState !== 'number' ||
    typeof st.year !== 'number' ||
    typeof st.season !== 'number' ||
    typeof st.civilians !== 'number' ||
    !st.stock ||
    typeof st.stock.civ_grain !== 'number' ||
    typeof st.stock.royal_grain !== 'number'
  ) {
    return { ok: false, error: 'ข้อมูลในไฟล์เซฟไม่ครบถ้วนตามโครงสร้างเกม' };
  }

  let migratedState = obj.state as unknown as Record<string, unknown>;
  let ver = obj.version;
  while (ver < SAVE_VERSION) {
    const fn = migrations[ver];
    if (!fn) {
      return { ok: false, error: `ไม่มีตัวแปลงไฟล์เซฟจากเวอร์ชัน ${ver} เป็น ${ver + 1}` };
    }
    migratedState = fn(migratedState);
    ver += 1;
  }

  const finalState = migratedState as unknown as GameState;
  const save: SaveFile = {
    format: 'yuan-save',
    version: SAVE_VERSION,
    dataHash: typeof obj.dataHash === 'string' ? obj.dataHash : '',
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : '',
    checksum: computeChecksum(finalState),
    state: finalState,
  };

  return {
    ok: true,
    save,
    dataHashMismatch: save.dataHash !== DATA_HASH,
  };
}
