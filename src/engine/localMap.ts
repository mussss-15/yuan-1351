import localMapRaw from '../../data/local_map_template.json';
import namesRaw from '../../data/names.json';
import { BANDITS_DATA } from './data';
import { clamp } from './math';
import { randInt } from './rng';
import type { BanditChiefInfo, RegionId, TerrainId } from './types';

export const LOCAL_MAP_DATA = localMapRaw;

export interface ResolvedLocalNode {
  id: number;
  kind: 'home' | 'village' | 'bandit' | 'stronghold' | 'market' | 'resource' | 'district_office';
  roleTh: string;
  th: string;
  zh: string;
  terrain: TerrainId;
  pop: number;
  defense: number;
  wall: number;
  x: number;
  y: number;
  neighbors: number[];
  defenderQuality: number;
  persuade?: { prestige?: number; approval?: number; or_silver_x_civilians?: number };
  reward: Record<string, unknown>;
}

export function getLocalNodesForRegion(region: RegionId): ResolvedLocalNode[] {
  const variant = LOCAL_MAP_DATA.regional_variants[region];
  const qualMap = LOCAL_MAP_DATA.defender_quality as Record<string, number>;

  return LOCAL_MAP_DATA.nodes.map((n) => {
    const vNode = variant.nodes[String(n.id) as keyof typeof variant.nodes];
    return {
      id: n.id,
      kind: n.kind as ResolvedLocalNode['kind'],
      roleTh: n.role_th,
      th: vNode.th,
      zh: vNode.zh,
      terrain: vNode.terrain as TerrainId,
      pop: n.pop,
      defense: n.defense ?? 0,
      wall: n.wall,
      x: n.x,
      y: n.y,
      neighbors: [...n.neighbors],
      defenderQuality: qualMap[n.kind] ?? 0.5,
      persuade: (n as { persuade?: ResolvedLocalNode['persuade'] }).persuade,
      reward: n.reward as Record<string, unknown>,
    };
  });
}

export function isNodeReachable(ownedNodes: readonly number[], targetId: number): boolean {
  if (ownedNodes.includes(targetId)) return false;
  const target = LOCAL_MAP_DATA.nodes.find((n) => n.id === targetId);
  if (!target) return false;
  return target.neighbors.some((nb) => ownedNodes.includes(nb));
}

/**
 * NPC§5.3 & AUDIT A-28 & NPC§10 Exam 6:
 * Bandit chief recruitment probability = min(80%, 20% + prestige * 2%)
 * At prestige 6 -> 20% + 12% = 32%.
 */
export function computeBanditChiefRecruitChance(prestige: number): number {
  const cfg = BANDITS_DATA.chief_rules;
  return clamp(cfg.recruit_base_chance + prestige * cfg.recruit_prestige_mul, 0, cfg.recruit_cap);
}

/**
 * Deterministic Bandit Chief generator using the single save PRNG (NPC§3.5 & §5.3).
 */
export function generateBanditChief(
  rngState: number,
  banditId: string,
  region: RegionId,
): { chief: BanditChiefInfo; nextRng: number } {
  const aliases = namesRaw.bandit_aliases;
  const [patIdx, rng1] = randInt(rngState, 0, aliases.length - 1);
  const pat = aliases[patIdx]!;
  const [preIdx, rng2] = randInt(rng1, 0, pat.prefix.length - 1);
  const [sufIdx, rng3] = randInt(rng2, 0, pat.suffix.length - 1);
  const alias = `${pat.prefix[preIdx]!}${pat.pattern === 'origin_job' ? ' ' : ''}${pat.suffix[sufIdx]!}`;

  const allSurnames = [...namesRaw.han.surnames_south, ...namesRaw.han.surnames_north, ...namesRaw.han.surnames_npc_only];
  const [surIdx, rng4] = randInt(rng3, 0, allSurnames.length - 1);
  const [numIdx, rng5] = randInt(rng4, 0, namesRaw.han.numeric_given.length - 1);
  const sur = allSurnames[surIdx]!;
  const num = namesRaw.han.numeric_given[numIdx]!;

  const bDef = BANDITS_DATA.types.find((b) => b.id === banditId) ?? BANDITS_DATA.types[1]!;
  let th = bDef.th;
  let zh = bDef.zh;
  let skillId = bDef.chief_skill ?? 'defense';
  if (bDef.id === 'raider_mobile' && bDef.variants) {
    const isHorse = bDef.variants.horse.regions.includes(region);
    const v = isHorse ? bDef.variants.horse : bDef.variants.water;
    th = v.th;
    zh = v.zh;
    skillId = v.chief_skill;
  }

  return {
    chief: {
      alias,
      realNameTh: `${sur.th}${num.th}`,
      realNameZh: `${sur.zh}${num.zh}`,
      banditId: bDef.id,
      banditTh: th,
      banditZh: zh,
      skillId,
    },
    nextRng: rng5,
  };
}
