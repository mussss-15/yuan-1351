import namesData from '../../data/names.json';
import { randInt, mulberry32Step } from './rng';
import type { PlayerProfile, RegionId } from './types';

export type EthnicityId = PlayerProfile['ethnicity'];
export type GenderId = PlayerProfile['gender'];
export type OccupationId = PlayerProfile['occupation'];

export interface GeneratedName {
  nameTh: string;
  nameZh: string;
  banner: string;
  sublineTh?: string; // Mongol tribe or Semu clan (NPC§3.3, §3.4)
  isNumeric: boolean;
  nextRng: number;
}

const FORBIDDEN_BANNERS = new Set<string>(namesData.forbidden_player_banners);
const BLOCKLIST_ZH = new Set<string>(namesData.blocklist.zh);
const BLOCKLIST_TH = new Set<string>(namesData.blocklist.th);

export function isNameBlocked(nameTh: string, nameZh: string): boolean {
  const thNorm = nameTh.trim();
  const zhNorm = nameZh.trim();
  if (BLOCKLIST_TH.has(thNorm) || BLOCKLIST_ZH.has(zhNorm)) return true;
  // Also check without spaces for Thai historical names
  if (BLOCKLIST_TH.has(thNorm.replace(/\s+/g, ''))) return true;
  return false;
}

export function isBannerForbidden(banner: string): boolean {
  return FORBIDDEN_BANNERS.has(banner);
}

/**
 * NPC§2.3: 18 safe Han surname banner characters for custom player names (A-30 for 2-char surnames).
 */
export function getPlayerBannerChoices(): Array<{ banner: string; surnameTh: string; surnameZh: string }> {
  return [
    ...namesData.han.surnames_south.map((s) => ({ banner: s.banner, surnameTh: s.th, surnameZh: s.zh })),
    ...namesData.han.surnames_north.map((s) => ({ banner: s.banner, surnameTh: s.th, surnameZh: s.zh })),
  ];
}

function pickFrom<T>(rng: number, arr: readonly T[]): [T, number] {
  const [idx, next] = randInt(rng, 0, arr.length - 1);
  return [arr[idx]!, next];
}

function rollSingleCandidate(params: {
  ethnicity: EthnicityId;
  gender: GenderId;
  role: 'player' | 'general' | 'commoner';
  rngState: number;
}): GeneratedName {
  const { ethnicity, gender, role } = params;
  let rng = params.rngState;

  if (ethnicity === 'han_south' || ethnicity === 'han_north') {
    const baseSurnames =
      ethnicity === 'han_south' ? namesData.han.surnames_south : namesData.han.surnames_north;
    const pool =
      role === 'player'
        ? baseSurnames
        : [
            ...baseSurnames,
            ...namesData.han.surnames_npc_only.map((s) => ({ ...s, banner: s.zh[0]! })),
          ];
    const [sur, r1] = pickFrom(rng, pool);
    rng = r1;

    // NPC§3.2: commoner/bandit 80% numeric, novice general 35% numeric, player 0% numeric
    const [uNum, r2] = mulberry32Step(rng);
    rng = r2;
    const useNumeric = role === 'commoner' ? uNum < 0.8 : role === 'general' ? uNum < 0.35 : false;

    if (useNumeric) {
      const [numG, r3] = pickFrom(rng, namesData.han.numeric_given);
      rng = r3;
      return {
        nameTh: `${sur.th}${numG.th}`,
        nameZh: `${sur.zh}${numG.zh}`,
        banner: sur.banner,
        isNumeric: true,
        nextRng: rng,
      };
    }

    const givenPool = gender === 'male' ? namesData.han.given_male : namesData.han.given_female;
    const [giv, r3] = pickFrom(rng, givenPool);
    rng = r3;
    return {
      nameTh: `${sur.th}${giv.th}`,
      nameZh: `${sur.zh}${giv.zh}`,
      banner: sur.banner,
      isNumeric: false,
      nextRng: rng,
    };
  }

  if (ethnicity === 'mongol') {
    const [tribe, rT] = pickFrom(rng, namesData.mongol.tribes);
    rng = rT;
    if (gender === 'male') {
      const [giv, r1] = pickFrom(rng, namesData.mongol.given_male);
      const [suf, r2] = pickFrom(r1, namesData.mongol.suffix_male);
      rng = r2;
      const nameTh = suf ? `${giv.th} ${suf.th}` : giv.th;
      const nameZh = suf ? `${giv.zh}${suf.zh}` : giv.zh;
      return {
        nameTh,
        nameZh,
        banner: giv.banner,
        sublineTh: tribe.th,
        isNumeric: false,
        nextRng: rng,
      };
    }
    const [giv, r1] = pickFrom(rng, namesData.mongol.given_female);
    rng = r1;
    return {
      nameTh: giv.th,
      nameZh: giv.zh,
      banner: giv.banner,
      sublineTh: tribe.th,
      isNumeric: false,
      nextRng: rng,
    };
  }

  // semu
  const [clan, rC] = pickFrom(rng, namesData.semu.clans);
  rng = rC;
  if (gender === 'male') {
    const [giv, r1] = pickFrom(rng, namesData.semu.given_male);
    const [suf, r2] = pickFrom(r1, namesData.semu.suffix_male);
    rng = r2;
    const nameTh = suf ? `${giv.th} ${suf.th}` : giv.th;
    const nameZh = giv.zh; // AUDIT (e): Semu suffixes have no Chinese chars
    return {
      nameTh,
      nameZh,
      banner: giv.banner,
      sublineTh: `ตระกูล${clan}`,
      isNumeric: false,
      nextRng: rng,
    };
  }
  const [giv, r1] = pickFrom(rng, namesData.semu.given_female);
  rng = r1;
  return {
    nameTh: giv.th,
    nameZh: giv.zh,
    banner: giv.banner,
    sublineTh: `ตระกูล${clan}`,
    isNumeric: false,
    nextRng: rng,
  };
}

/**
 * NPC§3.6 compliant name generator:
 * - Never matches historical blocklist (including A-39 脫歡帖木兒)
 * - Never matches prevFullNameTh (no consecutive duplicates on reroll)
 * - Never collides with forbidden_player_banners when role === 'player'
 * - Retries up to 20 times against livingNames before appending " ผู้น้อง"
 */
export function generateName(params: {
  ethnicity: EthnicityId;
  gender: GenderId;
  role?: 'player' | 'general' | 'commoner';
  rngState: number;
  prevFullNameTh?: string;
  livingNames?: ReadonlySet<string>;
}): GeneratedName {
  const role = params.role ?? 'player';
  let rng = params.rngState;
  let lastValid: GeneratedName | null = null;

  for (let attempt = 0; attempt < 20; attempt++) {
    const cand = rollSingleCandidate({
      ethnicity: params.ethnicity,
      gender: params.gender,
      role,
      rngState: rng,
    });
    rng = cand.nextRng;

    if (isNameBlocked(cand.nameTh, cand.nameZh)) continue;
    if (role === 'player' && isBannerForbidden(cand.banner)) continue;
    if (params.prevFullNameTh && cand.nameTh === params.prevFullNameTh) continue;

    lastValid = cand;
    if (!params.livingNames || !params.livingNames.has(cand.nameTh)) {
      return cand;
    }
  }

  // Fallback after 20 retries if all collided with livingNames (NPC§3.6 rule 1)
  if (lastValid) {
    return {
      ...lastValid,
      nameTh: `${lastValid.nameTh} ผู้น้อง`,
      nextRng: rng,
    };
  }

  // Guaranteed safe fallback
  return {
    nameTh: 'หลินจื้อหย่วน',
    nameZh: '林志遠',
    banner: '林',
    isNumeric: false,
    nextRng: rng,
  };
}

const ALL_ETHNICITIES: readonly EthnicityId[] = ['han_south', 'han_north', 'semu', 'mongol'];
const ALL_GENDERS: readonly GenderId[] = ['male', 'female'];
const ALL_OCCUPATIONS: readonly OccupationId[] = ['fallen_scholar', 'ex_officer', 'poor_merchant', 'hunter'];
const ALL_REGIONS: readonly RegionId[] = [
  'central_plains',
  'jiangnan',
  'mid_yangtze',
  'southeast_coast',
  'north',
  'northwest',
  'sichuan_yunnan',
];

const REGION_HOME_CITY: Record<RegionId, number> = {
  central_plains: 3,
  jiangnan: 14,
  mid_yangtze: 21,
  southeast_coast: 25,
  north: 33,
  northwest: 35,
  sichuan_yunnan: 40,
};

export function getHomeCityForRegion(region: RegionId): number {
  return REGION_HOME_CITY[region];
}

export function generateRandomPlayer(
  rngState: number,
  prevNameTh?: string,
): { profile: PlayerProfile; nextRng: number } {
  const [eth, r1] = pickFrom(rngState, ALL_ETHNICITIES);
  const [gen, r2] = pickFrom(r1, ALL_GENDERS);
  const [occ, r3] = pickFrom(r2, ALL_OCCUPATIONS);
  const [reg, r4] = pickFrom(r3, ALL_REGIONS);
  const [portraitIdx, r5] = randInt(r4, 0, 1);

  const nameRes = generateName({
    ethnicity: eth,
    gender: gen,
    role: 'player',
    rngState: r5,
    prevFullNameTh: prevNameTh,
  });

  return {
    profile: {
      nameTh: nameRes.nameTh,
      nameZh: nameRes.nameZh,
      banner: nameRes.banner,
      gender: gen,
      ethnicity: eth,
      occupation: occ,
      region: reg,
      homeCity: REGION_HOME_CITY[reg],
      portraitIdx: portraitIdx as 0 | 1,
      sublineTh: nameRes.sublineTh,
    },
    nextRng: nameRes.nextRng,
  };
}
