import villageSpringSvg from './village-spring.svg?raw';
import villageSummerSvg from './village-summer.svg?raw';
import villageAutumnSvg from './village-autumn.svg?raw';
import villageWinterSvg from './village-winter.svg?raw';
import titleArtSvg from './title-art.svg?raw';
import flagYuanSvg from './flag-yuan.svg?raw';
import flagPlayerSvg from './flag-player.svg?raw';
import raidWinSvg from './raid-win.svg?raw';
import raidLostSvg from './raid-lost.svg?raw';
import banditStarvingSvg from './bandit-starving.svg?raw';
import banditForestSvg from './bandit-forest.svg?raw';
import banditDeserterSvg from './bandit-deserter.svg?raw';
import banditHorseSvg from './bandit-horse.svg?raw';
import banditWaterSvg from './bandit-water.svg?raw';
import banditSaltSvg from './bandit-salt.svg?raw';
import mookBanditSvg from './mook-bandit.svg?raw';
import mookMilitiaSvg from './mook-militia.svg?raw';
import mookGarrisonSvg from './mook-garrison.svg?raw';
import mookArcherSvg from './mook-archer.svg?raw';
import mookHeavySvg from './mook-heavy.svg?raw';
import mookCavalrySvg from './mook-cavalry.svg?raw';

// 16 Player Portraits (4 ethnicities x 2 genders x 2 styles)
import pHanSouthM0 from './player-han_south-male-0.svg?raw';
import pHanSouthM1 from './player-han_south-male-1.svg?raw';
import pHanSouthF0 from './player-han_south-female-0.svg?raw';
import pHanSouthF1 from './player-han_south-female-1.svg?raw';
import pHanNorthM0 from './player-han_north-male-0.svg?raw';
import pHanNorthM1 from './player-han_north-male-1.svg?raw';
import pHanNorthF0 from './player-han_north-female-0.svg?raw';
import pHanNorthF1 from './player-han_north-female-1.svg?raw';
import pSemuM0 from './player-semu-male-0.svg?raw';
import pSemuM1 from './player-semu-male-1.svg?raw';
import pSemuF0 from './player-semu-female-0.svg?raw';
import pSemuF1 from './player-semu-female-1.svg?raw';
import pMongolM0 from './player-mongol-male-0.svg?raw';
import pMongolM1 from './player-mongol-male-1.svg?raw';
import pMongolF0 from './player-mongol-female-0.svg?raw';
import pMongolF1 from './player-mongol-female-1.svg?raw';

// 6 Townsfolk Portraits (Phase 3 events & market)
import npcVillageHeadSvg from './npc-village-head.svg?raw';
import npcMerchantWomanSvg from './npc-merchant-woman.svg?raw';
import npcCaravanTraderSvg from './npc-caravan-trader.svg?raw';
import npcInspectorSvg from './npc-inspector.svg?raw';
import npcClerkSvg from './npc-clerk.svg?raw';
import npcMonkSvg from './npc-monk.svg?raw';

import type { BuildingId, BuildJob, PlayerProfile, SeasonIndex, TownsfolkRole } from '../../engine/types';

const SEASON_SVGS: Record<SeasonIndex, string> = {
  0: villageSpringSvg,
  1: villageSummerSvg,
  2: villageAutumnSvg,
  3: villageWinterSvg,
};

const PLAYER_PORTRAITS: Record<string, string> = {
  'han_south-male-0': pHanSouthM0,
  'han_south-male-1': pHanSouthM1,
  'han_south-female-0': pHanSouthF0,
  'han_south-female-1': pHanSouthF1,
  'han_north-male-0': pHanNorthM0,
  'han_north-male-1': pHanNorthM1,
  'han_north-female-0': pHanNorthF0,
  'han_north-female-1': pHanNorthF1,
  'semu-male-0': pSemuM0,
  'semu-male-1': pSemuM1,
  'semu-female-0': pSemuF0,
  'semu-female-1': pSemuF1,
  'mongol-male-0': pMongolM0,
  'mongol-male-1': pMongolM1,
  'mongol-female-0': pMongolF0,
  'mongol-female-1': pMongolF1,
};

const TOWNSFOLK_PORTRAITS: Record<TownsfolkRole, string> = {
  village_head: npcVillageHeadSvg,
  merchant_woman: npcMerchantWomanSvg,
  caravan_trader: npcCaravanTraderSvg,
  inspector: npcInspectorSvg,
  clerk: npcClerkSvg,
  monk: npcMonkSvg,
};

const BANDIT_PORTRAITS: Record<string, string> = {
  starving_peasants: banditStarvingSvg,
  forest_bandits: banditForestSvg,
  deserters: banditDeserterSvg,
  horse_bandits: banditHorseSvg,
  water_bandits: banditWaterSvg,
  raider_mobile: banditWaterSvg,
  salt_smugglers: banditSaltSvg,
};

export type MookKind = 'bandit' | 'militia' | 'garrison' | 'archer' | 'heavy' | 'cavalry';

const MOOK_SVGS: Record<MookKind, string> = {
  bandit: mookBanditSvg,
  militia: mookMilitiaSvg,
  garrison: mookGarrisonSvg,
  archer: mookArcherSvg,
  heavy: mookHeavySvg,
  cavalry: mookCavalrySvg,
};

function buildingVisualState(
  id: BuildingId,
  buildings: Record<BuildingId, number>,
  queue: BuildJob[],
): 'built' | 'building' | 'none' {
  if ((buildings[id] ?? 0) > 0) return 'built';
  if (queue.some((j) => j.buildingId === id)) return 'building';
  return 'none';
}

export function TitleArt() {
  return <div class="title-art-wrap" aria-label="ภาพปก ปลายหยวน 1351" dangerouslySetInnerHTML={{ __html: titleArtSvg }} />;
}

export function VillageScene(props: {
  season: SeasonIndex;
  buildings: Record<BuildingId, number>;
  buildQueue: BuildJob[];
  captionLeft: string;
  captionRight: string;
}) {
  // HANDOFF §1.5: Mount ONLY ONE season SVG at a time because bld-* IDs repeat across season files
  return (
    <div
      class="village-scene-wrap"
      data-granary={buildingVisualState('granary', props.buildings, props.buildQueue)}
      data-irrigation={buildingVisualState('irrigation', props.buildings, props.buildQueue)}
      data-wall={buildingVisualState('wall', props.buildings, props.buildQueue)}
      data-barracks={buildingVisualState('barracks', props.buildings, props.buildQueue)}
    >
      <div dangerouslySetInnerHTML={{ __html: SEASON_SVGS[props.season] }} />
      <div class="scene-caption">
        <span>{props.captionLeft}</span>
        <span>{props.captionRight}</span>
      </div>
    </div>
  );
}

export function FlagYuan() {
  return <div class="flag-box" aria-label="ธงราชวงศ์หยวน (元)" dangerouslySetInnerHTML={{ __html: flagYuanSvg }} />;
}

export function FlagPlayer(props: { banner?: string }) {
  const ch = (props.banner && props.banner.trim().slice(0, 1)) || '林';
  const html = ch === '林' ? flagPlayerSvg : flagPlayerSvg.replace('>林<', `>${ch}<`);
  return <div class="flag-box" aria-label={`ธงประจำตระกูลผู้เล่น (${ch})`} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function PlayerPortrait(props: {
  ethnicity?: PlayerProfile['ethnicity'];
  gender?: PlayerProfile['gender'];
  variant?: 0 | 1;
  aged?: boolean;
  label?: string;
  className?: string;
}) {
  const eth = props.ethnicity ?? 'han_south';
  const gen = props.gender ?? 'male';
  const v = props.variant ?? 0;
  let svg = PLAYER_PORTRAITS[`${eth}-${gen}-${v}`] ?? pHanSouthM0;
  // NPC§2.4: Hair turns gray after 1360 (replaces dark ink hair fills with silver-gray)
  if (props.aged) {
    svg = svg.replace(/fill="#1c1612"/g, 'fill="#7d776e"').replace(/fill="#2b241e"/g, 'fill="#8a847a"');
  }
  return (
    <div
      class={`portrait-box ${props.aged ? 'portrait-aged' : ''} ${props.className ?? ''}`}
      aria-label={props.label ?? 'ภาพตัวละครผู้เล่น'}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function TownsfolkPortrait(props: { role: TownsfolkRole; label?: string; className?: string }) {
  const svg = TOWNSFOLK_PORTRAITS[props.role] ?? npcVillageHeadSvg;
  return (
    <div
      class={`bandit-portrait-box ${props.className ?? ''}`}
      aria-label={props.label ?? 'ภาพชาวบ้าน'}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function BanditPortrait(props: { banditId: string; isHorseRegion?: boolean; label?: string }) {
  const key =
    props.banditId === 'raider_mobile'
      ? props.isHorseRegion
        ? 'horse_bandits'
        : 'water_bandits'
      : props.banditId;
  const svg = BANDIT_PORTRAITS[key] ?? banditForestSvg;
  return (
    <div
      class="bandit-portrait-box"
      aria-label={props.label ?? 'ภาพหัวหน้าโจร'}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function MookSprite(props: { kind: MookKind; flip?: boolean; className?: string }) {
  return (
    <div
      class={`mook-sprite ${props.flip ? 'flip' : ''} ${props.className ?? ''}`}
      dangerouslySetInnerHTML={{ __html: MOOK_SVGS[props.kind] }}
    />
  );
}

export function RaidSceneArt(props: { defended: boolean }) {
  return (
    <div
      class="raid-art"
      aria-label={props.defended ? 'ฉากกันโจรได้' : 'ฉากหมู่บ้านถูกปล้น'}
      dangerouslySetInnerHTML={{ __html: props.defended ? raidWinSvg : raidLostSvg }}
    />
  );
}
