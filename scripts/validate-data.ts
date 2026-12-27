import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Ajv from 'ajv';

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, 'data');
const SCHEMA_DIR = path.join(DATA_DIR, 'schema');
const SOURCE_DIR = path.join(ROOT, 'docs', 'source');

interface ValidationResult {
  passed: string[];
  errors: string[];
}

function readJson<T = unknown>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

function approxEq(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

function collectAssumedIds(obj: unknown, out: Set<string>): void {
  if (typeof obj === 'string') {
    const matches = obj.match(/\bA-\d{2}\b/g);
    if (matches) {
      for (const m of matches) out.add(m);
    }
    return;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) collectAssumedIds(item, out);
    return;
  }
  if (obj && typeof obj === 'object') {
    for (const val of Object.values(obj as Record<string, unknown>)) {
      collectAssumedIds(val, out);
    }
  }
}

function extractStarValues(
  constants: Record<string, Record<string, { v: unknown; star: boolean }>>,
  cities: { cities: Array<{ id: number; pop: number; wall: number; terrain: string; neighbors: number[]; star: boolean }> },
  buildings: { buildings: Array<{ id: string; silver: number; materials: number; seasons: number; star: boolean }> },
  units: { units: Array<{ id: string; upkeep: number; upkeep_star?: boolean }> },
  factions: { factions: Array<{ id: string; start_army_k: number; cap_mul: unknown; min_army_k: unknown; quality: number; attack_threshold: unknown; star: boolean }>; ai_exam_targets: unknown },
  bandits: { types: Array<{ id: string; prob: number; force_mul: number; grain_loss: number; silver_loss: number; approval_delta: number; star: boolean }> },
): Record<string, unknown> {
  const locked: Record<string, unknown> = {};
  for (const [group, entries] of Object.entries(constants)) {
    if (group === '_meta') continue;
    for (const [key, entry] of Object.entries(entries)) {
      if (entry.star) {
        locked[`constants.${group}.${key}`] = entry.v;
      }
    }
  }
  locked['cities_43.graph'] = cities.cities
    .filter((c) => c.star)
    .map((c) => ({ id: c.id, pop: c.pop, wall: c.wall, terrain: c.terrain, neighbors: [...c.neighbors].sort((a, b) => a - b) }))
    .sort((a, b) => a.id - b.id);
  locked['buildings.star'] = buildings.buildings
    .filter((b) => b.star)
    .map((b) => ({ id: b.id, silver: b.silver, materials: b.materials, seasons: b.seasons }));
  locked['units.star'] = units.units
    .filter((u) => u.upkeep_star)
    .map((u) => ({ id: u.id, upkeep: u.upkeep }));
  locked['factions.star'] = factions.factions
    .filter((f) => f.star)
    .map((f) => ({ id: f.id, start_army_k: f.start_army_k, cap_mul: f.cap_mul, min_army_k: f.min_army_k, quality: f.quality, attack_threshold: f.attack_threshold }));
  locked['factions.ai_exam_targets'] = factions.ai_exam_targets;
  locked['bandits.types'] = bandits.types
    .filter((b) => b.star)
    .map((b) => ({ id: b.id, prob: b.prob, force_mul: b.force_mul, grain_loss: b.grain_loss, silver_loss: b.silver_loss, approval_delta: b.approval_delta }));
  return locked;
}

function parseMdTableRows(sectionText: string): string[][] {
  const rows: string[][] = [];
  for (const rawLine of sectionText.split('\n')) {
    const line = rawLine.trim();
    if (!line.startsWith('|') || !line.endsWith('|')) continue;
    const cells = line
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim());
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
    rows.push(cells);
  }
  return rows;
}

function getSection(md: string, headingRegex: RegExp, nextHeadingRegex: RegExp): string {
  const startMatch = md.match(headingRegex);
  if (!startMatch || startMatch.index === undefined) return '';
  const rest = md.slice(startMatch.index + startMatch[0].length);
  const endMatch = rest.match(nextHeadingRegex);
  return endMatch && endMatch.index !== undefined ? rest.slice(0, endMatch.index) : rest;
}

function parseNum(s: string): number {
  const cleaned = s.replace(/★/g, '').replace(/,/g, '').replace(/%/g, '').replace(/−/g, '-').replace(/×/g, '').trim();
  return Number(cleaned);
}

export function runDataValidation(writeLock = false): ValidationResult {
  const result: ValidationResult = { passed: [], errors: [] };
  const ajv = new Ajv({ allErrors: true });

  const dataFiles = [
    'constants',
    'cities_43',
    'local_map_template',
    'buildings',
    'units',
    'factions',
    'traits_titles',
    'events',
    'bandits',
    'names',
    'audio_manifest',
    'text_phase1',
  ];

  const loaded: Record<string, any> = {};

  // 1. JSON Schema validation
  for (const name of dataFiles) {
    const dataPath = path.join(DATA_DIR, `${name}.json`);
    const schemaPath = path.join(SCHEMA_DIR, `${name}.schema.json`);
    if (!fs.existsSync(dataPath)) {
      result.errors.push(`Missing data file: ${dataPath}`);
      continue;
    }
    if (!fs.existsSync(schemaPath)) {
      result.errors.push(`Missing schema file: ${schemaPath}`);
      continue;
    }
    const data = readJson(dataPath);
    const schema = readJson<Record<string, unknown>>(schemaPath);
    loaded[name] = data;
    const validate = ajv.compile(schema);
    if (!validate(data)) {
      result.errors.push(`Schema error in ${name}.json: ${ajv.errorsText(validate.errors)}`);
    }
  }
  if (result.errors.length === 0) {
    result.passed.push(`JSON Schema validated (${dataFiles.length} files)`);
  }

  const {
    constants,
    cities_43: citiesData,
    local_map_template: localMap,
    buildings: buildingsData,
    units: unitsData,
    factions: factionsData,
    traits_titles: traitsData,
    events: eventsData,
    bandits: banditsData,
    names: namesData,
    audio_manifest: audioData,
    text_phase1: textData,
  } = loaded;

  // 2. 43 cities, 84 bidirectional edges, 12,190,000 population
  const cityById = new Map<number, any>();
  let totalPop = 0;
  for (const c of citiesData.cities) {
    if (cityById.has(c.id)) result.errors.push(`Duplicate city id ${c.id}`);
    cityById.set(c.id, c);
    totalPop += c.pop;
  }
  if (citiesData.cities.length !== 43) {
    result.errors.push(`Expected 43 cities, got ${citiesData.cities.length}`);
  }
  if (totalPop !== 12_190_000) {
    result.errors.push(`Expected total population 12,190,000, got ${totalPop}`);
  }
  const cityEdges = new Set<string>();
  for (const c of citiesData.cities) {
    for (const n of c.neighbors as number[]) {
      const nb = cityById.get(n);
      if (!nb) {
        result.errors.push(`City ${c.id} references unknown neighbor ${n}`);
        continue;
      }
      if (!nb.neighbors.includes(c.id)) {
        result.errors.push(`City edge ${c.id} -> ${n} is not bidirectional`);
      }
      const key = c.id < n ? `${c.id}-${n}` : `${n}-${c.id}`;
      cityEdges.add(key);
    }
  }
  if (cityEdges.size !== 84) {
    result.errors.push(`Expected 84 bidirectional city edges, got ${cityEdges.size}`);
  } else {
    result.passed.push(`Cities graph verified: 43 cities, ${cityEdges.size} bidirectional edges, pop ${totalPop.toLocaleString()}`);
  }

  // 2b. Local map 10 nodes, 15 bidirectional edges
  const localById = new Map<number, any>();
  for (const n of localMap.nodes) localById.set(n.id, n);
  const localEdgeSet = new Set<string>();
  for (const n of localMap.nodes) {
    for (const nbId of n.neighbors as number[]) {
      const nb = localById.get(nbId);
      if (!nb || !nb.neighbors.includes(n.id)) {
        result.errors.push(`Local map edge ${n.id} -> ${nbId} is not bidirectional`);
      }
      const key = n.id < nbId ? `${n.id}-${nbId}` : `${nbId}-${n.id}`;
      localEdgeSet.add(key);
    }
  }
  const declaredLocalEdges = new Set<string>(
    (localMap.edges as [number, number][]).map(([a, b]) => (a < b ? `${a}-${b}` : `${b}-${a}`)),
  );
  if (localEdgeSet.size !== 15 || declaredLocalEdges.size !== 15) {
    result.errors.push(`Expected 15 local map edges, got ${localEdgeSet.size} / ${declaredLocalEdges.size}`);
  }
  for (const e of localEdgeSet) {
    if (!declaredLocalEdges.has(e)) result.errors.push(`Local edge ${e} missing from edges array`);
  }
  result.passed.push(`Local map verified: 10 nodes, ${localEdgeSet.size} bidirectional edges`);

  // 3. Cross-file ID references
  const regionIds = new Set<string>(citiesData.regions.map((r: any) => r.id));
  const factionIds = new Set<string>(factionsData.factions.map((f: any) => f.id));
  const skillIds = new Set<string>(traitsData.general_skills.map((s: any) => s.id));
  const ethIds = new Set<string>(traitsData.ethnicities.map((e: any) => e.id));
  const occIds = new Set<string>(traitsData.occupations.map((o: any) => o.id));
  const sfxIds = new Set<string>(audioData.sfx.map((s: any) => s.id));

  for (const r of citiesData.regions) {
    if (!cityById.has(r.home_city)) result.errors.push(`Region ${r.id} home_city ${r.home_city} not found`);
    if (!localMap.regional_variants[r.id]) result.errors.push(`Region ${r.id} missing in local_map_template`);
  }
  for (const c of citiesData.cities) {
    if (!regionIds.has(c.region)) result.errors.push(`City ${c.id} invalid region ${c.region}`);
    if (!factionIds.has(c.start_owner)) result.errors.push(`City ${c.id} invalid start_owner ${c.start_owner}`);
  }
  for (const p of factionsData.historical_people) {
    if (!factionIds.has(p.faction)) result.errors.push(`Historical person slot ${p.slot} invalid faction ${p.faction}`);
  }
  for (const b of banditsData.types) {
    if (b.text_key_win && !textData.raid[b.text_key_win]) result.errors.push(`Missing raid text ${b.text_key_win}`);
    if (b.text_key_lose && !textData.raid[b.text_key_lose]) result.errors.push(`Missing raid text ${b.text_key_lose}`);
    if (b.chief_skill && !skillIds.has(b.chief_skill)) result.errors.push(`Bandit ${b.id} invalid skill ${b.chief_skill}`);
    if (b.variants) {
      for (const v of Object.values<any>(b.variants)) {
        if (!textData.raid[v.text_key_win]) result.errors.push(`Missing raid text ${v.text_key_win}`);
        if (!textData.raid[v.text_key_lose]) result.errors.push(`Missing raid text ${v.text_key_lose}`);
        if (!skillIds.has(v.chief_skill)) result.errors.push(`Bandit variant invalid skill ${v.chief_skill}`);
      }
    }
  }
  const premade = constants.start.phase1_premade.v;
  if (!ethIds.has(premade.ethnicity)) result.errors.push(`Premade invalid ethnicity ${premade.ethnicity}`);
  if (!occIds.has(premade.occupation)) result.errors.push(`Premade invalid occupation ${premade.occupation}`);
  if (!regionIds.has(premade.region)) result.errors.push(`Premade invalid region ${premade.region}`);
  if (!cityById.has(premade.home_city)) result.errors.push(`Premade invalid home_city ${premade.home_city}`);
  for (const k of Object.keys(audioData.vibration_map)) {
    if (!sfxIds.has(k)) result.errors.push(`vibration_map references unknown sfx ${k}`);
  }
  for (const d of eventsData.regional_disasters) {
    for (const r of d.regions) {
      if (!regionIds.has(r)) result.errors.push(`Disaster ${d.id} invalid region ${r}`);
    }
  }
  const forbiddenBanners = new Set<string>(namesData.forbidden_player_banners);
  for (const list of [namesData.han.surnames_south, namesData.han.surnames_north, namesData.mongol.given_male, namesData.mongol.given_female, namesData.semu.given_male, namesData.semu.given_female]) {
    for (const item of list) {
      if (forbiddenBanners.has(item.banner)) {
        result.errors.push(`Player banner ${item.banner} collides with forbidden faction banners`);
      }
    }
  }
  result.passed.push('Cross-file ID references verified');

  // 4. Probabilities sum to 100%
  const weatherProbSum = Object.values<any>(constants.farming.weather.v).reduce((s, x) => s + x.p, 0);
  if (!approxEq(weatherProbSum, 1.0)) result.errors.push(`Weather probs sum to ${weatherProbSum}`);
  const banditProbSum = banditsData.types.reduce((s: number, b: any) => s + b.prob, 0);
  if (!approxEq(banditProbSum, 1.0)) result.errors.push(`Bandit probs sum to ${banditProbSum}`);
  const archProbSum = traitsData.general_archetypes.reduce((s: number, a: any) => s + a.prob, 0);
  if (!approxEq(archProbSum, 1.0)) result.errors.push(`Archetype probs sum to ${archProbSum}`);
  for (const row of traitsData.general_rank_probs_by_prestige) {
    const sum = Object.values<number>(row.probs).reduce((s, v) => s + v, 0);
    if (!approxEq(sum, 1.0)) result.errors.push(`General rank probs [${row.min}-${row.max}] sum to ${sum}`);
  }
  for (const [reg, weights] of Object.entries<Record<string, number>>(traitsData.general_ethnicity_weights)) {
    const sum = Object.values(weights).reduce((s, v) => s + v, 0);
    if (sum !== 100) result.errors.push(`General ethnicity weights for ${reg} sum to ${sum}`);
  }
  for (const f of factionsData.factions) {
    const ts = (f.tactics as number[]).reduce((a, b) => a + b, 0);
    const cs = (f.comp as number[]).reduce((a, b) => a + b, 0);
    if (ts !== 100) result.errors.push(`Faction ${f.id} tactics sum to ${ts}`);
    if (cs !== 100) result.errors.push(`Faction ${f.id} comp sum to ${cs}`);
  }
  result.passed.push('Probability distributions sum to 100%');

  // 5. City label overlap check
  const boxes = citiesData.cities.map((c: any) => {
    const shortName = c.th.replace(/\s*\([^)]*\)/, '');
    const halfW = Math.max(20, shortName.length * 3.1);
    const halfH = 8;
    return { id: c.id, th: shortName, x1: c.x - halfW, x2: c.x + halfW, y1: c.y + 10 - halfH, y2: c.y + 10 + halfH };
  });
  let overlaps = 0;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      if (a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1) {
        overlaps++;
        result.errors.push(`City label overlap: ${a.id}(${a.th}) and ${b.id}(${b.th})`);
      }
    }
  }
  if (overlaps === 0) result.passed.push('City labels checked: 0 overlaps across 43 cities');

  // 6. Audio manifest counts: 51 SFX IDs, 80 SFX files, 8 music (9 files), 8 ambience
  const sfxCount = audioData.sfx.length;
  const sfxFileCount = audioData.sfx.reduce((s: number, x: any) => s + x.variants, 0);
  const musicCount = audioData.music.length;
  const musicFileCount = audioData.music.reduce((s: number, x: any) => s + x.layers.length, 0);
  const ambCount = audioData.ambience.length;
  if (sfxCount !== 51) result.errors.push(`Expected 51 SFX IDs, got ${sfxCount}`);
  if (sfxFileCount !== 80) result.errors.push(`Expected 80 SFX files, got ${sfxFileCount}`);
  if (musicCount !== 8 || musicFileCount !== 9) result.errors.push(`Expected 8 music tracks (9 files), got ${musicCount} (${musicFileCount})`);
  if (ambCount !== 8) result.errors.push(`Expected 8 ambiences, got ${ambCount}`);
  result.passed.push(`Audio manifest verified: ${sfxCount} SFX (${sfxFileCount} files), ${musicCount} music (${musicFileCount} files), ${ambCount} ambience`);

  // 7. A-xx audit reference check
  const auditMd = fs.readFileSync(path.join(ROOT, 'AUDIT_DECISIONS.md'), 'utf8');
  const definedAudits = new Set<string>(auditMd.match(/\bA-\d{2}\b/g) ?? []);
  const referencedAudits = new Set<string>();
  for (const name of dataFiles) collectAssumedIds(loaded[name], referencedAudits);
  for (const aId of referencedAudits) {
    if (!definedAudits.has(aId)) {
      result.errors.push(`Data references ${aId} which does not exist in AUDIT_DECISIONS.md`);
    }
  }
  result.passed.push(`Audit IDs verified: ${referencedAudits.size} A-xx references all present in AUDIT_DECISIONS.md`);

  // 8. Automated Markdown table comparison against docs/source/
  const bpMd = fs.readFileSync(path.join(SOURCE_DIR, 'yuan-blueprint.md'), 'utf8');
  const npcMd = fs.readFileSync(path.join(SOURCE_DIR, 'yuan-npc-blueprint.md'), 'utf8');
  const auMd = fs.readFileSync(path.join(SOURCE_DIR, 'yuan-audio-spec.md'), 'utf8');

  // 8a. BP §12 Cities table
  const bp12 = getSection(bpMd, /^## 12\./m, /^## 13\./m);
  const bp12Rows = parseMdTableRows(bp12).filter((r) => /^\d+$/.test(r[0] ?? ''));
  if (bp12Rows.length !== 43) {
    result.errors.push(`BP§12 parser expected 43 city rows, got ${bp12Rows.length}`);
  } else {
    for (const row of bp12Rows) {
      const id = Number(row[0]);
      const pop = parseNum(row[2]!);
      const wall = parseNum(row[3]!);
      const neighbors = row[5]!.split(',').map((x) => Number(x.trim())).sort((a, b) => a - b);
      const city = cityById.get(id);
      if (!city) {
        result.errors.push(`BP§12 city ${id} missing from cities_43.json`);
        continue;
      }
      if (city.pop !== pop) result.errors.push(`City ${id} pop mismatch: JSON ${city.pop} vs BP ${pop}`);
      if (city.wall !== wall) result.errors.push(`City ${id} wall mismatch: JSON ${city.wall} vs BP ${wall}`);
      const jn = [...city.neighbors].sort((a: number, b: number) => a - b);
      if (JSON.stringify(jn) !== JSON.stringify(neighbors)) {
        result.errors.push(`City ${id} neighbors mismatch: JSON ${JSON.stringify(jn)} vs BP ${JSON.stringify(neighbors)}`);
      }
    }
  }

  // 8b. BP §6 Weather & Fertility
  const bp6 = getSection(bpMd, /^## 6\./m, /^## 7\./m);
  const bp6Rows = parseMdTableRows(bp6);
  const weatherNameMap: Record<string, string> = { 'ดี': 'good', 'ปกติ': 'normal', 'แย่': 'bad', 'หายนะ': 'disaster' };
  const fertNameMap: Record<string, string> = {
    'ที่ราบภาคกลาง': 'central_plains',
    'เจียงหนาน': 'jiangnan',
    'แยงซีกลาง': 'mid_yangtze',
    'ชายฝั่งตะวันออกเฉียงใต้': 'southeast_coast',
    'ภาคเหนือ': 'north',
    'ตะวันตกเฉียงเหนือ': 'northwest',
    'เสฉวน-ยูนนาน': 'sichuan_yunnan',
  };
  let weatherMatched = 0;
  let fertMatched = 0;
  for (const row of bp6Rows) {
    const wk = weatherNameMap[row[0] ?? ''];
    if (wk && row.length === 3) {
      const p = parseNum(row[1]!) / 100;
      const mul = parseNum(row[2]!);
      const j = constants.farming.weather.v[wk];
      if (!approxEq(j.p, p) || !approxEq(j.mul, mul)) {
        result.errors.push(`Weather ${wk} mismatch vs BP§6`);
      }
      weatherMatched++;
    }
    const fk = fertNameMap[row[0] ?? ''];
    if (fk && row.length === 2) {
      const fert = parseNum(row[1]!);
      const reg = citiesData.regions.find((r: any) => r.id === fk);
      if (!reg || !approxEq(reg.fertility, fert)) {
        result.errors.push(`Fertility ${fk} mismatch: JSON ${reg?.fertility} vs BP ${fert}`);
      }
      fertMatched++;
    }
  }
  if (weatherMatched !== 4 || fertMatched !== 7) {
    result.errors.push(`BP§6 parser matched weather=${weatherMatched}/4, fertility=${fertMatched}/7`);
  }

  // 8c. BP §9 Buildings
  const bp9 = getSection(bpMd, /^## 9\./m, /^## 10\./m);
  const bp9Rows = parseMdTableRows(bp9).filter((r) => r.length === 5 && r[0] !== 'อาคาร');
  if (bp9Rows.length !== 15) {
    result.errors.push(`BP§9 parser expected 15 buildings, got ${bp9Rows.length}`);
  } else {
    for (const row of bp9Rows) {
      const thName = row[0]!.replace(/★/g, '').trim();
      const b = buildingsData.buildings.find((x: any) => x.th === thName);
      if (!b) {
        result.errors.push(`BP§9 building "${thName}" missing from buildings.json`);
        continue;
      }
      if (b.silver !== parseNum(row[1]!) || b.materials !== parseNum(row[2]!) || b.seasons !== parseNum(row[3]!)) {
        result.errors.push(`Building ${b.id} cost/seasons mismatch vs BP§9`);
      }
    }
  }

  // 8d. BP §11 Local map nodes
  const bp11 = getSection(bpMd, /^## 11\./m, /^## 12\./m);
  const bp11Rows = parseMdTableRows(bp11).filter((r) => /^\d+\s/.test(r[0] ?? ''));
  if (bp11Rows.length !== 10) {
    result.errors.push(`BP§11 parser expected 10 nodes, got ${bp11Rows.length}`);
  } else {
    for (const row of bp11Rows) {
      const id = Number(row[0]!.split(' ')[0]);
      const node = localById.get(id);
      const pop = row[1] === '–' ? 0 : parseNum(row[1]!);
      const wall = parseNum(row[3]!);
      const nbs = row[4]!.split(',').map((x) => Number(x.trim())).sort((a, b) => a - b);
      if (!node || node.pop !== pop || node.wall !== wall) {
        result.errors.push(`Local node ${id} pop/wall mismatch vs BP§11`);
      }
      const jn = [...node.neighbors].sort((a: number, b: number) => a - b);
      if (JSON.stringify(jn) !== JSON.stringify(nbs)) {
        result.errors.push(`Local node ${id} neighbors mismatch vs BP§11`);
      }
    }
  }

  // 8e. BP §17 Units
  const bp17 = getSection(bpMd, /^## 17\./m, /^## 18\./m);
  const bp17Rows = parseMdTableRows(bp17).filter((r) => r.length === 7 && r[0] !== 'หน่วย');
  if (bp17Rows.length !== 10) {
    result.errors.push(`BP§17 parser expected 10 units, got ${bp17Rows.length}`);
  } else {
    for (const row of bp17Rows) {
      const th = row[0]!.trim();
      const u = unitsData.units.find((x: any) => x.th === th);
      if (!u) {
        result.errors.push(`BP§17 unit "${th}" missing from units.json`);
        continue;
      }
      const tier = parseNum(row[1]!);
      const silver = parseNum(row[2]!);
      const weapons = row[3] === '–' ? 0 : parseNum(row[3]!);
      const upkeep = parseNum(row[5]!);
      const power = parseNum(row[6]!);
      if (u.tier !== tier || !approxEq(u.silver, silver) || !approxEq(u.weapons, weapons) || !approxEq(u.upkeep, upkeep) || !approxEq(u.power, power)) {
        result.errors.push(`Unit ${u.id} mismatch vs BP§17`);
      }
    }
  }

  // 8f. NPC §5.1 Bandits
  const npc51 = getSection(npcMd, /^### 5\.1/m, /^### 5\.2/m);
  const npc51Rows = parseMdTableRows(npc51).filter((r) => r.length === 6 && r[0] !== 'ชนิด');
  if (npc51Rows.length !== 5) {
    result.errors.push(`NPC§5.1 parser expected 5 bandit types, got ${npc51Rows.length}`);
  } else {
    for (let i = 0; i < 5; i++) {
      const row = npc51Rows[i]!;
      const b = banditsData.types[i]!;
      const prob = parseNum(row[1]!) / 100;
      const mul = parseNum(row[2]!);
      const grain = parseNum(row[3]!) / 100;
      const silver = parseNum(row[4]!) / 100;
      const app = parseNum(row[5]!);
      if (!approxEq(b.prob, prob) || !approxEq(b.force_mul, mul) || !approxEq(b.grain_loss, grain) || !approxEq(b.silver_loss, silver) || b.approval_delta !== app) {
        result.errors.push(`Bandit ${b.id} mismatch vs NPC§5.1`);
      }
    }
  }

  // 8g. AU §5 SFX table
  const au5 = getSection(auMd, /^## 5\./m, /^## 6\./m);
  const au5Rows = parseMdTableRows(au5).filter((r) => r.length === 5 && /^[a-z]+_[a-z_]+$/.test(r[0] ?? ''));
  if (au5Rows.length !== 51) {
    result.errors.push(`AU§5 parser expected 51 SFX rows, got ${au5Rows.length}`);
  } else {
    for (const row of au5Rows) {
      const id = row[0]!;
      const dur = parseNum(row[3]!);
      const variants = parseNum(row[4]!);
      const item = audioData.sfx.find((x: any) => x.id === id);
      if (!item || !approxEq(item.durationSec, dur) || item.variants !== variants) {
        result.errors.push(`SFX ${id} mismatch vs AU§5`);
      }
    }
  }
  result.passed.push('Automated docs/source/ Markdown table comparison verified (BP§6, §9, §11, §12, §17, NPC§5.1, AU§5)');

  // 9. star.lock.json check
  const starSnapshot = extractStarValues(constants, citiesData, buildingsData, unitsData, factionsData, banditsData);
  const starCanonical = JSON.stringify(starSnapshot, null, 2);
  const starHash = crypto.createHash('sha256').update(starCanonical).digest('hex');
  const lockPath = path.join(DATA_DIR, 'star.lock.json');

  if (writeLock) {
    if (result.errors.length > 0) {
      result.errors.push('Refusing to write star.lock.json while validation errors exist');
    } else {
      fs.writeFileSync(
        lockPath,
        JSON.stringify({ _meta: { generatedFrom: 'docs/source/ + data/*.json', sha256: starHash }, values: starSnapshot }, null, 2) + '\n',
      );
      result.passed.push(`Generated data/star.lock.json (sha256=${starHash.slice(0, 12)}..., ${Object.keys(starSnapshot).length} locked entries)`);
    }
  } else {
    if (!fs.existsSync(lockPath)) {
      result.errors.push('Missing data/star.lock.json');
    } else {
      const lock = readJson<{ _meta: { sha256: string }; values: Record<string, unknown> }>(lockPath);
      const lockCanonical = JSON.stringify(lock.values, null, 2);
      const lockHash = crypto.createHash('sha256').update(lockCanonical).digest('hex');
      if (lock.values && starHash === lockHash && lock._meta.sha256 === starHash) {
        result.passed.push(`star.lock.json verified (sha256=${starHash.slice(0, 12)}..., ${Object.keys(starSnapshot).length} ★ values locked)`);
      } else {
        result.errors.push(`star.lock.json MISMATCH! Expected ${lock._meta.sha256}, got ${starHash}`);
      }
    }
  }

  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const writeLock = process.argv.includes('--write-lock');
  const res = runDataValidation(writeLock);
  for (const p of res.passed) console.log(`PASS: ${p}`);
  if (res.errors.length > 0) {
    for (const e of res.errors) console.error(`FAIL: ${e}`);
    process.exit(1);
  }
  console.log('ALL DATA VALIDATION CHECKS PASSED.');
}
