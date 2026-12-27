import { createInitialState, applyAction, endSeason } from '../../src/engine/engine';
import type { GameState, EngineOptions } from '../../src/engine/types';

export interface BotConfig {
  seed: number;
  farmPct: number;
  grainTax: 0 | 10 | 20 | 30 | 45;
  seasons?: number;
  examMode?: boolean;
}

export interface BotRunResult {
  alive: boolean;
  civilians: number;
  approval: number;
  silver: number;
  elapsed: number;
  state: GameState;
}

function splitRemainingLabor(farmPct: number): [number, number, number, number, number] {
  const rest = 100 - farmPct;
  const forestry = rest * 0.35;
  const trade = rest * 0.35;
  const crafts = rest * 0.15;
  const construction = rest - forestry - trade - crafts;
  return [farmPct, forestry, crafts, trade, construction];
}

export function runVillageBot(cfg: BotConfig): BotRunResult {
  const seasons = cfg.seasons ?? 12;
  const opts: EngineOptions = { examMode: cfg.examMode ?? true };
  let state = createInitialState(cfg.seed, {
    examMode: opts.examMode,
    grainTax: cfg.grainTax,
  });

  // Ensure relief = 'fill' and mining = 100% materials
  state = applyAction(state, { type: 'set_relief', policy: 'fill' }, opts).state;
  state = applyAction(state, { type: 'set_mining_mode', mode: [100, 0] }, opts).state;

  for (let t = 0; t < seasons; t++) {
    const s = state.season;
    const f = s === 0 || s === 2 ? cfg.farmPct : s === 1 ? cfg.farmPct * 0.5 : 0;
    state = applyAction(state, { type: 'set_labor', pct: splitRemainingLabor(f) }, opts).state;

    // Build one at a time in order: granary -> irrigation -> granary -> irrigation, then clear_land when land < P * 0.5
    if (state.buildQueue.length === 0) {
      const granLv = state.buildings.granary ?? 0;
      const irrLv = state.buildings.irrigation ?? 0;
      const desiredOrder: Array<'granary' | 'irrigation'> = [];
      if (granLv < 1) desiredOrder.push('granary');
      else if (irrLv < 1) desiredOrder.push('irrigation');
      else if (granLv < 2) desiredOrder.push('granary');
      else if (irrLv < 2) desiredOrder.push('irrigation');

      const target = desiredOrder[0];
      if (target === 'granary' && state.stock.silver > 60 && state.stock.materials > 70) {
        state = applyAction(state, { type: 'start_build', buildingId: 'granary' }, opts).state;
      } else if (target === 'irrigation' && state.stock.silver > 70 && state.stock.materials > 80) {
        state = applyAction(state, { type: 'start_build', buildingId: 'irrigation' }, opts).state;
      } else if (
        !target &&
        state.stock.silver > 60 &&
        state.stock.materials > 50 &&
        state.land + state.pendingLand < state.civilians * 0.5
      ) {
        state = applyAction(state, { type: 'clear_land' }, opts).state;
      }
    }

    const res = endSeason(state, opts);
    state = res.state;
    if (state.outcome && state.outcome.kind === 'defeat') {
      return {
        alive: false,
        civilians: state.civilians,
        approval: state.approval,
        silver: state.stock.silver,
        elapsed: state.elapsed,
        state,
      };
    }
  }

  return {
    alive: true,
    civilians: state.civilians,
    approval: state.approval,
    silver: state.stock.silver,
    elapsed: state.elapsed,
    state,
  };
}
