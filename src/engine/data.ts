import constantsRaw from '../../data/constants.json';
import citiesRaw from '../../data/cities_43.json';
import buildingsRaw from '../../data/buildings.json';
import unitsRaw from '../../data/units.json';
import traitsRaw from '../../data/traits_titles.json';
import banditsRaw from '../../data/bandits.json';
import textPhase1Raw from '../../data/text_phase1.json';
import type { BuildingId, RegionId, SeasonName } from './types';

export const CONSTANTS = constantsRaw;
export const CITIES_DATA = citiesRaw;
export const BUILDINGS_DATA = buildingsRaw;
export const UNITS_DATA = unitsRaw;
export const TRAITS_DATA = traitsRaw;
export const BANDITS_DATA = banditsRaw;
export const TEXT_PHASE1 = textPhase1Raw;

export const SEASON_NAMES: readonly SeasonName[] = ['spring', 'summer', 'autumn', 'winter'];
export const SEASON_TH: readonly string[] = ['ใบไม้ผลิ', 'ฤดูร้อน', 'ใบไม้ร่วง', 'ฤดูหนาว'];
export const SEASON_SHORT_TH: readonly string[] = ['ใบไม้ผลิ', 'ร้อน', 'ใบไม้ร่วง', 'หนาว'];
export const SEASON_ZH: readonly string[] = ['春', '夏', '秋', '冬'];

export function getRegion(id: RegionId) {
  const reg = CITIES_DATA.regions.find((r) => r.id === id);
  if (!reg) throw new Error(`Unknown region: ${id}`);
  return reg;
}

export function getBuildingDef(id: BuildingId) {
  const b = BUILDINGS_DATA.buildings.find((x) => x.id === id);
  if (!b) throw new Error(`Unknown building: ${id}`);
  return b;
}

export function getEthnicity(id: string) {
  const e = TRAITS_DATA.ethnicities.find((x) => x.id === id);
  if (!e) throw new Error(`Unknown ethnicity: ${id}`);
  return e;
}

export function getOccupation(id: string) {
  const o = TRAITS_DATA.occupations.find((x) => x.id === id);
  if (!o) throw new Error(`Unknown occupation: ${id}`);
  return o;
}

export function getUnitDef(id: string) {
  const u = UNITS_DATA.units.find((x) => x.id === id);
  if (!u) throw new Error(`Unknown unit: ${id}`);
  return u;
}

/**
 * Deterministic FNV-1a 64-bit hex hash (browser-safe, no Node crypto needed in pure engine).
 */
export function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x9e3779b9 >>> 0;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export const DATA_HASH = fnv1aHex(
  JSON.stringify({
    constants: CONSTANTS,
    cities: CITIES_DATA,
    buildings: BUILDINGS_DATA,
    units: UNITS_DATA,
    bandits: BANDITS_DATA,
  }),
);
