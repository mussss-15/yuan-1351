import { useState } from 'preact/hooks';
import { CONSTANTS, TEXT_PHASE1, getEthnicity, getUnitDef } from '../../engine/data';
import { computeGrainBuyPrice, computeK, totalSoldiers } from '../../engine/engine';
import { floorSafe } from '../../engine/math';
import type { GameAction, GameState } from '../../engine/types';
import type { SourceInspectPayload } from './TopBar';

export function SetActionSheet(props: {
  state: GameState;
  onAction: (action: GameAction) => void;
  onInspect: (payload: SourceInspectPayload) => void;
  onClose: () => void;
}) {
  const { state, onAction, onInspect, onClose } = props;
  const [buyAmount, setBuyAmount] = useState(50);

  const buyQuote = computeGrainBuyPrice(state, buyAmount);
  const unitQuote = computeGrainBuyPrice(state, 1);
  const maxWithoutPenalty = Math.floor(buyQuote.depthLimit / Math.max(0.01, unitQuote.unitPrice));
  const canBuy =
    !state.counters.freeBuyUsedThisSeason &&
    buyAmount > 0 &&
    state.stock.silver + 1e-9 >= buyQuote.totalCost;

  // Recruit spear_militia (A-47: only spear_militia in Phase 1)
  const S = totalSoldiers(state);
  const hardCap = floorSafe(state.civilians * CONSTANTS.population.standing_army_hard_cap.v);
  const maxPerCmd = Math.max(
    CONSTANTS.army.recruit_per_command.v.min,
    floorSafe(state.civilians * CONSTANTS.army.recruit_per_command.v.x_civilians),
  );
  const recruitCount = Math.min(maxPerCmd, Math.max(0, hardCap - S));
  const spear = getUnitDef('spear_militia');
  const eth = getEthnicity(state.player.ethnicity);
  const pctNow = (S / Math.max(1, state.civilians)) * 100;
  const pctAfter = ((S + recruitCount) / Math.max(1, state.civilians)) * 100;
  const overFree = pctAfter > 5;
  const recruitCost =
    recruitCount * spear.silver * (eth.recruit_cost_mul ?? 1.0) * (overFree ? CONSTANTS.population.over_free_recruit_cost_mul.v : 1.0);
  const canRecruit = state.commandsLeft >= 1 && recruitCount > 0 && state.stock.silver + 1e-9 >= recruitCost;

  // Clear land
  const K = computeK(state.civilians);
  const clearCfg = CONSTANTS.commands.clear_land.v;
  const clearSilver = clearCfg.silver_x_k * K;
  const clearMat = clearCfg.materials_x_k * K;
  const clearGain = Math.round(state.civilians * clearCfg.land_x_civilians);
  const canClear =
    state.commandsLeft >= 1 && state.stock.silver + 1e-9 >= clearSilver && state.stock.materials + 1e-9 >= clearMat;

  // Goodwill grain
  const gwCfg = CONSTANTS.commands.goodwill_grain.v;
  const gwCost = state.civilians * gwCfg.royal_grain_x_civilians;
  const canGoodwill =
    state.commandsLeft >= 1 &&
    state.counters.goodwillUsedThisYear < gwCfg.max_per_year &&
    state.stock.royal_grain + 1e-9 >= gwCost;

  // Emergency levy
  const emCfg = CONSTANTS.commands.emergency_levy.v;
  const emSilverGain = Math.round(state.civilians * emCfg.silver_x_civilians);
  const emGrainGain = Math.round(Math.min(state.stock.civ_grain, state.civilians * emCfg.or_civ_grain_x_civilians));
  const canLevy = state.commandsLeft >= 1 && state.counters.emergencyLevyCooldown === 0;

  return (
    <div class="sheet-backdrop" role="dialog" aria-modal="true" aria-label="ซื้อข้าวและคำสั่ง" onClick={onClose}>
      <div class="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div class="sheet-header">
          <h2 class="sheet-title">ซื้อข้าว · ทหาร · คำสั่ง</h2>
          <button type="button" class="sheet-close" onClick={onClose}>
            ปิด
          </button>
        </div>

        <div class="main-scroll">
          {/* Buy Grain (A-20 / A-49) */}
          <section class="card">
            <div class="card-header">
              <h3 class="card-title">ซื้อข้าว</h3>
              <span class="card-sub">{TEXT_PHASE1.ui.M_BUY}</span>
            </div>
            <button
              type="button"
              class="row-kv-btn"
              onClick={() =>
                onInspect({
                  title: `ราคาซื้อข้าว ${buyQuote.unitPrice.toFixed(2)} ตำลึง/หน่วย`,
                  description: TEXT_PHASE1.ui.M_BUY,
                  items: buyQuote.breakdown,
                })
              }
            >
              <span>ราคาซื้อฤดูนี้ ⓘ</span>
              <span class="val-strong">{buyQuote.unitPrice.toFixed(2)} เงิน/หน่วย</span>
            </button>
            <div class="row-kv">
              <span>ซื้อได้โดยราคาไม่ขยับ (D)</span>
              <span class="val-strong">ประมาณ {maxWithoutPenalty} หน่วย</span>
            </div>
            <div style="display: grid; grid-template-columns: 48px 1fr 48px; gap: 6px">
              <button type="button" class="btn" onClick={() => setBuyAmount((v) => Math.max(10, v - 25))}>
                −
              </button>
              <div
                style="border: 2px solid var(--ink); border-radius: 4px; display: flex; align-items: center; justify-content: center; font-size: 17px; font-weight: 700; background: var(--paper-hi)"
              >
                {buyAmount} หน่วย
              </div>
              <button type="button" class="btn" onClick={() => setBuyAmount((v) => Math.min(500, v + 25))}>
                +
              </button>
            </div>
            <button
              type="button"
              class="btn btn-primary"
              disabled={!canBuy}
              onClick={() => onAction({ type: 'buy_grain', amount: buyAmount })}
            >
              {state.counters.freeBuyUsedThisSeason
                ? 'ซื้อครบสิทธิ์ฤดูนี้แล้ว'
                : `ซื้อเข้าข้าวหลวง · จ่าย ${Math.round(buyQuote.totalCost)} เงิน`}
            </button>
          </section>

          {/* Recruit Spear Militia (A-47: only หอกบ้าน in Phase 1) */}
          <section class="card">
            <div class="card-header">
              <h3 class="card-title">เกณฑ์หอกบ้าน</h3>
              <span class="card-sub">1 คำสั่ง · สูงสุด {maxPerCmd} คน</span>
            </div>
            <div class="card-sub">{TEXT_PHASE1.ui.U_SPEAR} · {TEXT_PHASE1.ui.A_RECRUIT}</div>
            <div class="row-kv">
              <span>ทหารตอนนี้ {S} คน ({pctNow.toFixed(1)}%)</span>
              <span class={overFree ? 'val-neg' : 'val-strong'}>
                หลังเกณฑ์ {S + recruitCount} คน ({pctAfter.toFixed(1)}%)
              </span>
            </div>
            {overFree && (
              <div class="card-sub" style="color: var(--cinnabar)">
                เกิน 5% ของพลเรือน: ความนิยมลดทุกฤดูตามเศษจริง และค่าเกณฑ์ ×1.5
              </div>
            )}
            <button
              type="button"
              class="btn"
              disabled={!canRecruit}
              onClick={() => onAction({ type: 'recruit_spear', count: recruitCount })}
            >
              {recruitCount <= 0
                ? 'เต็มเพดานแข็ง 10% แล้ว'
                : `เกณฑ์ ${recruitCount} คน · จ่าย ${Math.ceil(recruitCost)} เงิน`}
            </button>
          </section>

          {/* Clear Land */}
          <section class="card">
            <div class="card-header">
              <h3 class="card-title">บุกเบิกนา</h3>
              <span class="card-sub">1 คำสั่ง</span>
            </div>
            <div class="row-kv">
              <span>ค่าใช้จ่าย</span>
              <span class="val-strong">เงิน {Math.round(clearSilver)} · วัสดุ {Math.round(clearMat)}</span>
            </div>
            <div class="row-kv">
              <span>ที่นา (พร้อมใช้ใบไม้ผลิ {state.year + 1})</span>
              <span class="val-strong">
                {Math.round(state.land)} → {Math.round(state.land + state.pendingLand + clearGain)} แปลง
              </span>
            </div>
            <button type="button" class="btn" disabled={!canClear} onClick={() => onAction({ type: 'clear_land' })}>
              บุกเบิกนา (+{clearGain} แปลง)
            </button>
          </section>

          {/* Goodwill Grain */}
          <section class="card">
            <div class="card-header">
              <h3 class="card-title">แจกข้าวซื้อใจ</h3>
              <span class="card-sub">1 คำสั่ง · ใช้แล้ว {state.counters.goodwillUsedThisYear}/{gwCfg.max_per_year} ปีนี้</span>
            </div>
            <div class="card-sub">{TEXT_PHASE1.ui.A_GIFT}</div>
            <button
              type="button"
              class="btn"
              disabled={!canGoodwill}
              onClick={() => onAction({ type: 'goodwill_grain' })}
            >
              แจกข้าวหลวง {Math.round(gwCost)} หน่วย → ความนิยม +5
            </button>
          </section>

          {/* Emergency Levy */}
          <section class="card">
            <div class="card-header">
              <h3 class="card-title">เรี่ยไรฉุกเฉิน</h3>
              <span class="card-sub">
                {state.counters.emergencyLevyCooldown > 0
                  ? `เว้นอีก ${state.counters.emergencyLevyCooldown} ฤดู`
                  : '1 คำสั่ง · ความนิยม −12'}
              </span>
            </div>
            <div class="card-sub">{TEXT_PHASE1.ui.A_EMERG}</div>
            <div class="btn-grid-2">
              <button
                type="button"
                class="btn btn-compact"
                disabled={!canLevy}
                onClick={() => onAction({ type: 'emergency_levy', kind: 'silver' })}
              >
                เรี่ยไรเงิน +{emSilverGain}
              </button>
              <button
                type="button"
                class="btn btn-compact"
                disabled={!canLevy || emGrainGain <= 0}
                onClick={() => onAction({ type: 'emergency_levy', kind: 'civ_grain' })}
              >
                เรี่ยไรข้าว +{emGrainGain}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
