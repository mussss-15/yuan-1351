import { DATA_HASH, fnv1aHex } from './data';
import type { GameState, SaveFile } from './types';

export const SAVE_VERSION = 1;

export type MigrationFn = (state: Record<string, unknown>) => Record<string, unknown>;

export const migrations: Record<number, MigrationFn> = {
  // Future versions add migrations[1] -> v2, etc.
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

  // Verify checksum before migration
  const expectedChecksum = computeChecksum(obj.state as GameState);
  if (typeof obj.checksum !== 'string' || obj.checksum !== expectedChecksum) {
    return { ok: false, error: 'Checksum ไม่ตรงกัน ไฟล์เซฟอาจเสียหายหรือถูกแก้ไข' };
  }

  // Validate required core state shape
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

  // Run migrations sequentially if version < SAVE_VERSION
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
