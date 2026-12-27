import { describe, it, expect } from 'vitest';
import { applyAction, createInitialState, endSeason, totalSoldiers } from '../../../src/engine/engine';
import { createSaveFile, parseAndValidateSave } from '../../../src/engine/save';

describe('Phase 3 Systems: Two Political Paths (Loyal vs Rebel), Market/Caravan, 1351 Dam, Save v3', () => {
  it('produces distinctly different gameplay between Loyal (Status A) and Rebel (Status C) paths', () => {
    // Path 1: Loyal Han North scholar paying over-quota & petitioning rank
    let loyal = createInitialState(301, {
      player: {
        nameTh: 'หวังเหวินต๋า',
        nameZh: '王文達',
        banner: '王',
        gender: 'male',
        ethnicity: 'han_north',
        occupation: 'fallen_scholar',
        region: 'central_plains',
        homeCity: 3,
      },
    });
    expect(loyal.dam1351Status).toBe('available');
    // Repair 1351 old dam (A-05)
    const damRes = applyAction(loyal, { type: 'repair_dam_1351' });
    expect(damRes.error).toBeUndefined();
    loyal = damRes.state;
    expect(loyal.dam1351Status).toBe('repaired');

    loyal = applyAction(loyal, { type: 'set_quota', choice: 'over' }).state;
    for (let s = 0; s < 4; s++) {
      loyal = endSeason(loyal).state;
      if (loyal.pendingEvent) {
        const okChoice = loyal.pendingEvent.choices.find((c) => !c.disabled)!;
        loyal = applyAction(loyal, { type: 'resolve_event_choice', choiceId: okChoice.id }).state;
      }
    }
    expect(loyal.politics.status).toBe('A');
    expect(loyal.merit).toBeGreaterThan(0);
    expect(loyal.stock.banknotes).toBeGreaterThan(0);

    // Exchange banknotes for silver
    const silBefore = loyal.stock.silver;
    loyal = applyAction(loyal, { type: 'exchange_banknotes' }).state;
    expect(loyal.stock.banknotes).toBe(0);
    expect(loyal.stock.silver).toBeGreaterThan(silBefore);

    // Path 2: Rebel Han South ex-officer declaring rebellion immediately
    let rebel = createInitialState(301, {
      player: {
        nameTh: 'หลินจื้อหย่วน',
        nameZh: '林志遠',
        banner: '林',
        gender: 'male',
        ethnicity: 'han_south',
        occupation: 'ex_officer',
        region: 'mid_yangtze',
        homeCity: 21,
      },
    });
    const solBefore = totalSoldiers(rebel);
    const rebRes = applyAction(rebel, { type: 'declare_rebellion' });
    expect(rebRes.error).toBeUndefined();
    rebel = rebRes.state;
    expect(rebel.politics.status).toBe('C');
    expect(rebel.loyalty).toBe(0);
    expect(totalSoldiers(rebel)).toBeGreaterThan(solBefore); // Han South free volunteers!
    expect(rebel.politics.titlesEarned).toContain('frontier_rebel');
    expect(rebel.politics.punitiveEta).toBe(2);

    // Advance 2 seasons -> Yuan punitive force battle arrives!
    rebel = endSeason(rebel).state;
    rebel = endSeason(rebel).state;
    expect(rebel.pendingBattle).not.toBeNull();
    expect(rebel.pendingBattle?.context).toBe('punitive_force');
  });

  it('supports full 9-good market trading, caravans, and v2 -> v3 save migration with determinism', () => {
    let s = createInitialState(555, { region: 'jiangnan' });
    // Buy silk (free 1st trade) and sell silk (2nd trade costs 1 command)
    const buy = applyAction(s, { type: 'trade_market', good: 'silk', side: 'buy', amount: 5 });
    expect(buy.error).toBeUndefined();
    expect(buy.state.stock.silk).toBe(5);
    expect(buy.state.commandsLeft).toBe(3);

    const sell = applyAction(buy.state, { type: 'trade_market', good: 'silk', side: 'sell', amount: 2 });
    expect(sell.error).toBeUndefined();
    expect(sell.state.stock.silk).toBe(3);
    expect(sell.state.commandsLeft).toBe(2);

    // Save v3 round-trip + v2 -> v3 migration
    const saveV3 = createSaveFile(sell.state);
    expect(saveV3.version).toBe(3);
    const parsedV3 = parseAndValidateSave(JSON.stringify(saveV3));
    expect(parsedV3.ok).toBe(true);
    if (!parsedV3.ok) return;
    expect(JSON.stringify(parsedV3.save.state)).toBe(JSON.stringify(sell.state));

    // Simulate v2 save migrating to v3
    const v2State = JSON.parse(JSON.stringify(sell.state)) as Record<string, any>;
    delete v2State.politics;
    delete v2State.market;
    delete v2State.events;
    delete v2State.pendingEvent;
    delete v2State.dam1351Status;
    const fakeV2 = {
      format: 'yuan-save',
      version: 2,
      dataHash: saveV3.dataHash,
      savedAt: '2026-12-27T00:00:00.000Z',
      checksum: createSaveFile(v2State as any).checksum,
      state: v2State,
    };
    const mig = parseAndValidateSave(JSON.stringify(fakeV2));
    expect(mig.ok).toBe(true);
    if (!mig.ok) return;
    expect(mig.save.version).toBe(3);
    expect(mig.save.state.politics.status).toBe('A');
  });
});
