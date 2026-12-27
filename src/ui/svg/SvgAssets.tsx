import villageSpringSvg from './village-spring.svg?raw';
import villageSummerSvg from './village-summer.svg?raw';
import villageAutumnSvg from './village-autumn.svg?raw';
import villageWinterSvg from './village-winter.svg?raw';
import flagYuanSvg from './flag-yuan.svg?raw';
import flagPlayerSvg from './flag-player.svg?raw';
import playerNan00Svg from './player-nan00.svg?raw';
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
import type { BuildingId, BuildJob, SeasonIndex } from '../../engine/types';

const SEASON_SVGS: Record<SeasonIndex, string> = {
  0: villageSpringSvg,
  1: villageSummerSvg,
  2: villageAutumnSvg,
  3: villageWinterSvg,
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

export function FlagPlayer() {
  return <div class="flag-box" aria-label="ธงประจำตระกูลผู้เล่น (林)" dangerouslySetInnerHTML={{ __html: flagPlayerSvg }} />;
}

export function PlayerPortrait() {
  return <div class="portrait-box" aria-label="ภาพผู้เล่น หลินจื้อหย่วน" dangerouslySetInnerHTML={{ __html: playerNan00Svg }} />;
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
