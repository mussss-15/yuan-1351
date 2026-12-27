import { describe, it, expect } from 'vitest';
import {
  applyAction,
  createInitialState,
  endSeason,
  getBuildingCost,
  getUnitRecruitInfo,
  standingSoldiers,
  totalSoldiers,
} from '../../../src/engine/engine';
import { getLocalNodesForRegion, isNodeReachable } from '../../../src/engine/localMap';
import { createSaveFile, parseAndValidateSave } from '../../../src/engine/save';
import type { RegionId, TacticId } from '../../../src/engine/types';

function pickCounterTactic(weights: [number, number, number]): TacticId {
  // weights = [charge, wall, volley]; counter highest weight
  const [c, w, v] = weights;
  if (c >= w && c >= v) return 'spear_wall';
  if (w >= c && w >= v) return 'volley';
  return 'cavalry_charge';
}

function playPhase2Bot(seed: number, region: RegionId, maxSeasons = 28) {
  let state = createInitialState(seed, { region });
  let stage2Elapsed: number | null = null;
  let stage3Elapsed: number | null = null;

  for (let t = 0; t < maxSeasons; t++) {
    // Seasonal labor preset (with extra crafts for weapons once barracks built)
    if (state.season === 0) state = applyAction(state, { type: 'apply_preset', preset: 'spring_sow' }).state;
    else if (state.season === 1) state = applyAction(state, { type: 'apply_preset', preset: 'summer' }).state;
    else if (state.season === 2) state = applyAction(state, { type: 'apply_preset', preset: 'harvest' }).state;
    else state = applyAction(state, { type: 'apply_preset', preset: 'winter' }).state;

    const coreBuildingsReady =
      (state.buildings.wall ?? 0) >= 1 && (state.buildings.barracks ?? 0) >= 1;
    const coreQueuedOrDone =
      ((state.buildings.wall ?? 0) >= 1 || state.buildQueue.some((q) => q.buildingId === 'wall')) &&
      ((state.buildings.barracks ?? 0) >= 1 || state.buildQueue.some((q) => q.buildingId === 'barracks'));

    // Prioritize materials & silver until wall + barracks are started; then 50/50 + forge weapons
    if (!coreQueuedOrDone) {
      state = applyAction(state, { type: 'set_mining_mode', mode: [100, 0] }).state;
      state = applyAction(state, { type: 'set_craft_mode', mode: 'general' }).state;
    } else {
      state = applyAction(state, { type: 'set_mining_mode', mode: [50, 50] }).state;
      if (state.stock.iron > state.civilians * 0.04 + 15) {
        state = applyAction(state, { type: 'set_craft_mode', mode: 'weapons' }).state;
      } else {
        state = applyAction(state, { type: 'set_craft_mode', mode: 'general' }).state;
      }
    }

    // Resolve any pending watchtower raid option / chief choice
    if (state.pendingRaidChoice) {
      state = applyAction(state, { type: 'resolve_raid_option', useOption: state.pendingRaidChoice.canUseOption }).state;
    }
    if (state.pendingChiefChoice) {
      state = applyAction(state, { type: 'resolve_chief_choice', choice: 'execute' }).state;
    }

    // Build priority: wall -> barracks -> granary -> market -> watchtower
    if (state.buildQueue.length === 0 && state.commandsLeft > 0) {
      const prio: Array<'wall' | 'barracks' | 'granary' | 'market' | 'watchtower'> = [
        'wall',
        'barracks',
        'granary',
        'market',
        'watchtower',
      ];
      for (const b of prio) {
        if ((state.buildings[b] ?? 0) >= 1) continue;
        if ((b === 'market' || b === 'watchtower') && state.stage < 2) continue;
        const cost = getBuildingCost(state, b);
        if (state.stock.silver >= cost.silver + 5 && state.stock.materials >= cost.materials) {
          state = applyAction(state, { type: 'start_build', buildingId: b }).state;
          break;
        }
      }
    }

    // Recruit / upgrade / train army
    while (state.commandsLeft > 0) {
      const beforeCmd = state.commandsLeft;
      // 1. Try persuading adjacent nodes if eligible (hold big pop nodes until wall+barracks started so K stays affordable)
      const nodes = getLocalNodesForRegion(region);
      let didNode = false;
      for (const nid of [2, 3, 4, 8, 7]) {
        if (!coreQueuedOrDone && nid >= 3) continue;
        if (isNodeReachable(state.localMap.ownedNodes, nid)) {
          const res = applyAction(state, { type: 'persuade_node', nodeId: nid });
          if (!res.error) {
            state = res.state;
            didNode = true;
            break;
          }
        }
      }
      if (didNode) continue;

      // 2. Attack reachable nodes in order when army has solid odds
      if (!state.localMap.attackedThisSeason) {
        const order = [2, 3, 5, 4, 9, 8, 7, 6, 10];
        for (const nid of order) {
          if (!isNodeReachable(state.localMap.ownedNodes, nid)) continue;
          const node = nodes.find((n) => n.id === nid)!;
          if (!coreQueuedOrDone && node.pop >= 300) continue;
          // Don't attack node 10 until Stage 2 & prestige >= 16 & army strong enough to clear wall 2
          if (node.id === 10 && (state.stage < 2 || !coreBuildingsReady || state.prestige < 16)) continue;
          const ourS = totalSoldiers(state);
          const wallMul = node.wall === 0 ? 1.0 : node.wall === 1 ? 1.3 : 1.5;
          const terrainMul =
            node.terrain === 'mountain'
              ? 1.5
              : node.terrain === 'hill'
                ? 1.25
                : node.terrain === 'river_basin'
                  ? 1.15
                  : node.terrain === 'coast'
                    ? 1.1
                    : 1.0;
          const approxQ = (state.buildings.barracks ?? 0) >= 1 ? 1.15 : 0.92;
          const minNeeded = Math.max(
            25,
            Math.ceil((node.defense * node.defenderQuality * wallMul * terrainMul * 1.08) / approxQ),
          );
          if (ourS >= minNeeded) {
            const atk = applyAction(state, { type: 'attack_node', nodeId: nid });
            if (!atk.error && atk.state.pendingBattle) {
              state = atk.state;
              const b = state.pendingBattle!;
              const desired = pickCounterTactic(b.enemySide.tacticWeights);
              const tac: TacticId =
                desired === 'cavalry_charge' && b.ourSide.comp[2] < 0.15
                  ? b.ourSide.comp[1] >= 0.15
                    ? 'volley'
                    : 'spear_wall'
                  : desired === 'volley' && b.ourSide.comp[1] < 0.15
                    ? 'spear_wall'
                    : desired;
              state = applyAction(state, { type: 'battle_beat1', tactic: tac }).state;
              const beat1 = state.pendingBattle!.beat1!;
              const choice = beat1.r2 < 0.72 ? 'retreat' : 'advance';
              state = applyAction(state, { type: 'battle_beat2', choice }).state;
              state = applyAction(state, { type: 'battle_dismiss' }).state;
              if (state.pendingChiefChoice) {
                state = applyAction(state, { type: 'resolve_chief_choice', choice: 'execute' }).state;
              }
              didNode = true;
              break;
            }
          }
        }
      }
      if (didNode) continue;

      // 3. Upgrade spear_militia -> spear_shield once barracks built & weapons available
      if ((state.buildings.barracks ?? 0) >= 1 && (state.soldiers.spear_militia ?? 0) >= 10 && state.stock.weapons >= 10) {
        const up = applyAction(state, { type: 'upgrade_unit', fromUnit: 'spear_militia', toUnit: 'spear_shield', count: 40 });
        if (!up.error) {
          state = up.state;
          continue;
        }
      }

      // 4. Recruit standing army up to 9% cap (hold silver reserve if wall/barracks not started yet)
      const silverReserve = coreQueuedOrDone ? 40 : 120;
      const targetArmy = Math.floor(state.civilians * 0.09);
      const curStand = standingSoldiers(state);
      if (curStand < targetArmy) {
        const curRanged = (state.soldiers.hunter_bow ?? 0) + (state.soldiers.crossbow ?? 0);
        const wantRanged = curStand >= 30 && curRanged < curStand * 0.25;
        const preferUnit = wantRanged
          ? (state.buildings.barracks ?? 0) >= 1 && state.stock.weapons >= 15
            ? 'crossbow'
            : 'hunter_bow'
          : (state.buildings.barracks ?? 0) >= 1 && state.stock.weapons >= 15
            ? 'spear_shield'
            : 'spear_militia';
        const info = getUnitRecruitInfo(state, preferUnit);
        const want = Math.min(info.maxCount, targetArmy - curStand);
        if (info.unlocked && want >= 5 && state.stock.silver >= info.silverPerUnit * want + silverReserve) {
          const rec = applyAction(state, { type: 'recruit_unit', unitId: preferUnit, count: want });
          if (!rec.error) {
            state = rec.state;
            continue;
          }
        }
      }

      // 4b. In Stage 2, hire mercenaries if nearing Node 10 assault and we have extra silver
      if (state.stage === 2 && state.localMap.ownedNodes.length >= 5 && totalSoldiers(state) < 750) {
        const mInfo = getUnitRecruitInfo(state, 'mercenaries');
        const want = Math.min(mInfo.maxCount, 80);
        if (mInfo.unlocked && want >= 10 && state.stock.silver >= mInfo.silverPerUnit * want + 100) {
          const rec = applyAction(state, { type: 'recruit_unit', unitId: 'mercenaries', count: want });
          if (!rec.error) {
            state = rec.state;
            continue;
          }
        }
      }

      // 5. Train discipline up to 75
      if (state.discipline < 75 && totalSoldiers(state) >= 20) {
        const tr = applyAction(state, { type: 'train_army' });
        if (!tr.error) {
          state = tr.state;
          continue;
        }
      }

      if (state.commandsLeft === beforeCmd) break;
    }

    state = endSeason(state).state;
    if (state.outcome?.kind === 'end12') {
      state = applyAction(state, { type: 'dismiss_end12' }).state;
    }
    if (state.stage >= 2 && stage2Elapsed === null) stage2Elapsed = state.elapsed;
    if (state.stage >= 3 && stage3Elapsed === null) {
      stage3Elapsed = state.elapsed;
      break;
    }
    if (state.outcome?.kind === 'defeat') break;
  }

  return {
    reachedStage2: stage2Elapsed !== null,
    stage2Year: stage2Elapsed !== null ? 1 + stage2Elapsed / 4 : null,
    reachedStage3: stage3Elapsed !== null,
    stage3Year: stage3Elapsed !== null ? 1 + stage3Elapsed / 4 : null,
    battlesTotal: state.counters.battlesTotal,
    battlesWon: state.counters.battlesWon,
    ownedNodes: state.localMap.ownedNodes.length,
    state,
  };
}

describe('Phase 2 Progression, Regional Terrain Win-Rates (A-52), and Save v2', () => {
  it('reaches Stage 3 around years 4–6 and reports win rates across all 7 regions (AUDIT A-52)', () => {
    const regions: RegionId[] = [
      'central_plains',
      'jiangnan',
      'mid_yangtze',
      'southeast_coast',
      'north',
      'northwest',
      'sichuan_yunnan',
    ];
    const summary: string[] = [];
    let midYangtzeStage3Count = 0;

    for (const reg of regions) {
      let s3Count = 0;
      let totalBat = 0;
      let totalWin = 0;
      const s3Years: number[] = [];
      for (let i = 0; i < 10; i++) {
        const r = playPhase2Bot(200 + i, reg, 28);
        totalBat += r.battlesTotal;
        totalWin += r.battlesWon;
        if (r.reachedStage3 && r.stage3Year !== null) {
          s3Count++;
          s3Years.push(r.stage3Year);
        }
      }
      const winRate = totalBat > 0 ? (totalWin / totalBat) * 100 : 0;
      const avgYear = s3Years.length > 0 ? (s3Years.reduce((a, b) => a + b, 0) / s3Years.length).toFixed(1) : 'N/A';
      summary.push(`${reg}: battleWin=${winRate.toFixed(1)}% (${totalWin}/${totalBat}), stage3=${s3Count}/10, avgYear=${avgYear}`);
      if (reg === 'mid_yangtze') midYangtzeStage3Count = s3Count;
    }
    console.log('[A-52 Regional Report]\n' + summary.join('\n'));
    expect(midYangtzeStage3Count).toBeGreaterThanOrEqual(5);
  });

  it('migrates v1 save cleanly to v2 and preserves byte-identical determinism across battles', () => {
    const base = createInitialState(777);
    const v2Save = createSaveFile(base);
    expect(v2Save.version).toBeGreaterThanOrEqual(2);

    // Simulate a Phase 1 v1 save (strip v2-only fields and recompute checksum)
    const v1State = JSON.parse(JSON.stringify(base)) as Record<string, any>;
    delete v1State.localMap;
    delete v1State.stage2UpgradeSeasonsLeft;
    delete v1State.pendingBattle;
    delete v1State.pendingRaidChoice;
    delete v1State.pendingChiefChoice;
    delete v1State.stock.horses;

    const fakeV1 = {
      format: 'yuan-save',
      version: 1,
      dataHash: v2Save.dataHash,
      savedAt: '2026-12-27T00:00:00.000Z',
      checksum: createSaveFile(v1State as any).checksum,
      state: v1State,
    };

    const migrated = parseAndValidateSave(JSON.stringify(fakeV1));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.save.version).toBeGreaterThanOrEqual(2);
    expect(migrated.save.state.localMap.ownedNodes).toEqual([1]);
    expect(migrated.save.state.buildings.watchtower).toBe(0);

    // Byte-identical battle determinism after save/load
    let sA = applyAction(migrated.save.state, { type: 'attack_node', nodeId: 2 }).state;
    const savedMid = JSON.stringify(createSaveFile(sA));
    const loaded = parseAndValidateSave(savedMid);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    let sB = loaded.save.state;

    sA = applyAction(sA, { type: 'battle_beat1', tactic: 'spear_wall' }).state;
    sA = applyAction(sA, { type: 'battle_beat2', choice: 'advance' }).state;
    sB = applyAction(sB, { type: 'battle_beat1', tactic: 'spear_wall' }).state;
    sB = applyAction(sB, { type: 'battle_beat2', choice: 'advance' }).state;

    expect(JSON.stringify(sB)).toBe(JSON.stringify(sA));
  });
});
