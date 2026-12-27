import { useState } from 'preact/hooks';
import { CONSTANTS, TEXT_PHASE1, getUnitDef } from '../../engine/data';
import {
  computeGrainBuyPrice,
  computeK,
  getUnitRecruitInfo,
  standingSoldiers,
  totalSoldiers,
} from '../../engine/engine';
import type { GameAction, GameState, UnitId } from '../../engine/types';
import type { SourceInspectPayload } from './TopBar';

const PHASE2_UNITS: readonly UnitId[] = [
  'spear_militia',
  'hunter_bow',
  'scout_cavalry',
  'spear_shield',
  'crossbow',
  'lancer_horse_archer',
  'mercenaries',
];

const UPGRADE_PATHS: Array<{ from: UnitId; to: UnitId; label: string }> = [
  { from: 'spear_militia', to: 'spear_shield', label: 'หอกบ้าน → พลหอก-โล่' },
  { from: 'hunter_bow', to: 'crossbow', label: 'ธนูพราน → หน้าไม้' },
  { from: 'scout_cavalry', to: 'lancer_horse_archer', label: 'ม้าลาดตระเวน → ม้าหอก/ม้าธนู' },
];

export function SetActionSheet(props: {
  state: GameState;
  onAction: (action: GameAction) => void;
  onInspect: (payload: SourceInspectPayload) => void;
  onClose: () => void;
}) {
  const { state, onAction, onInspect, onClose } = props;
  const [buyAmount, setBuyAmount] = useState(50);
  const [selectedUnit, setSelectedUnit] = useState<UnitId>('spear_militia');

  const buyQuote = computeGrainBuyPrice(state, buyAmount);
  const unitQuote = computeGrainBuyPrice(state, 1);
  const maxWithoutPenalty = Math.floor(buyQuote.depthLimit / Math.max(0.01, unitQuote.unitPrice));
  const canBuy =
    !state.counters.freeBuyUsedThisSeason &&
    buyAmount > 0 &&
    state.stock.silver + 1e-9 >= buyQuote.totalCost;

  // Recruit selected unit (BP§17, A-47)
  const SStanding = standingSoldiers(state);
  const STotal = totalSoldiers(state);
  const rInfo = getUnitRecruitInfo(state, selectedUnit);
  const recruitCount = rInfo.maxCount;
  const totalSilverCost = rInfo.silverPerUnit * recruitCount;
  const totalWeapCost = rInfo.weaponsPerUnit * recruitCount;
  const totalMatCost = rInfo.materialsPerUnit * recruitCount;
  const totalHorseCost = rInfo.horsesPerUnit * recruitCount;
  const pctNow = (SStanding / Math.max(1, state.civilians)) * 100;
  const pctAfter =
    ((SStanding + (rInfo.def.counts_in_cap ? recruitCount : 0)) / Math.max(1, state.civilians)) * 100;

  const canRecruit =
    state.commandsLeft >= 1 &&
    rInfo.unlocked &&
    recruitCount > 0 &&
    state.stock.silver + 1e-9 >= totalSilverCost &&
    state.stock.weapons + 1e-9 >= totalWeapCost &&
    state.stock.materials + 1e-9 >= totalMatCost &&
    state.stock.horses + 1e-9 >= totalHorseCost;

  // Train army
  const trainGain =
    state.season === 3 ? CONSTANTS.army.discipline.v.train_winter : CONSTANTS.army.discipline.v.train;
  const canTrain = state.commandsLeft >= 1 && STotal > 0 && state.discipline < 100;

  // Bandit sweep
  const canSweep =
    state.commandsLeft >= 1 && !state.localMap.attackedThisSeason && !state.pendingBattle && STotal > 0;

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

  const activeUnitsSummary = PHASE2_UNITS.filter((u) => (state.soldiers[u] ?? 0) > 0)
    .map((u) => `${getUnitDef(u).th} ${state.soldiers[u]}`)
    .join(' · ');

  return (
    <div class="sheet-backdrop" role="dialog" aria-modal="true" aria-label="ซื้อข้าว ทหาร และคำสั่ง" onClick={onClose}>
      <div class="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div class="sheet-header">
          <h2 class="sheet-title">ซื้อข้าว · ทหาร · คำสั่ง</h2>
          <button type="button" class="sheet-close" onClick={onClose}>
            ปิด
          </button>
        </div>

        <div class="main-scroll">
          {/* Buy Grain */}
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
              <button type="button" class="btn" onClick={() => setBuyAmount((v) => Math.min(1000, v + 25))}>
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

          {/* Recruit Units Tier 1-2 (BP§17, A-47) */}
          <section class="card">
            <div class="card-header">
              <h3 class="card-title">เกณฑ์ทหาร (ขั้น 1–2)</h3>
              <span class="card-sub">รวม {STotal} คน · วินัย {Math.round(state.discipline)}</span>
            </div>
            {activeUnitsSummary && <div class="card-sub">ทัพปัจจุบัน: {activeUnitsSummary}</div>}
            <div class="preset-row">
              {PHASE2_UNITS.map((uid) => {
                const uDef = getUnitDef(uid);
                const info = getUnitRecruitInfo(state, uid);
                return (
                  <button
                    key={uid}
                    type="button"
                    class={`preset-pill ${selectedUnit === uid ? 'active' : ''}`}
                    style={!info.unlocked ? 'opacity: 0.55' : ''}
                    onClick={() => setSelectedUnit(uid)}
                  >
                    {uDef.th}
                  </button>
                );
              })}
            </div>

            <div style="background: var(--paper-hi); border: 1.5px solid var(--border-soft); border-radius: 4px; padding: 7px 9px; display: flex; flex-direction: column; gap: 3px">
              <div class="row-kv">
                <strong>
                  {rInfo.def.th} (ขั้น {rInfo.def.tier})
                </strong>
                <span class="card-sub">
                  พลัง {rInfo.def.power} · เบี้ย {rInfo.def.upkeep}/ฤดู
                </span>
              </div>
              <div class="card-sub">
                ต้นทุน/คน: เงิน {rInfo.silverPerUnit.toFixed(1)}
                {rInfo.weaponsPerUnit > 0 ? ` · อาวุธ ${rInfo.weaponsPerUnit}` : ''}
                {rInfo.materialsPerUnit > 0 ? ` · วัสดุ ${rInfo.materialsPerUnit}` : ''}
                {rInfo.horsesPerUnit > 0 ? ` · ม้า ${rInfo.horsesPerUnit}` : ''}
                {state.stock.horses > 0 ? ` (มีม้า ${Math.round(state.stock.horses)})` : ''}
              </div>
              <div class="row-kv">
                <span>ประจำการ {SStanding} คน ({pctNow.toFixed(1)}%)</span>
                <span class={rInfo.overFree ? 'val-neg' : 'val-strong'}>
                  {rInfo.def.counts_in_cap ? `หลังเกณฑ์ ${pctAfter.toFixed(1)}%` : 'ไม่นับเพดานประจำการ'}
                </span>
              </div>
              {!rInfo.unlocked && (
                <div class="card-sub" style="color: var(--cinnabar); font-weight: 700">
                  ล็อก: {rInfo.lockReason}
                </div>
              )}
              {rInfo.overFree && rInfo.unlocked && (
                <div class="card-sub" style="color: var(--cinnabar)">
                  เกิน 5% ของพลเรือน: ความนิยมลดทุกฤดูตามเศษจริง และค่าเกณฑ์ ×1.5
                </div>
              )}
            </div>

            <button
              type="button"
              class="btn btn-primary"
              disabled={!canRecruit}
              onClick={() => onAction({ type: 'recruit_unit', unitId: selectedUnit, count: recruitCount })}
            >
              {!rInfo.unlocked
                ? rInfo.lockReason
                : recruitCount <= 0
                  ? 'เต็มเพดานแล้ว'
                  : `เกณฑ์ ${rInfo.def.th} ${recruitCount} คน · เงิน ${Math.ceil(totalSilverCost)}${
                      totalWeapCost > 0 ? ` · อาวุธ ${totalWeapCost}` : ''
                    }`}
            </button>
          </section>

          {/* Upgrade Units */}
          {(state.buildings.barracks ?? 0) >= 1 && (
            <section class="card">
              <div class="card-header">
                <h3 class="card-title">อัปเกรดหน่วย</h3>
                <span class="card-sub">1 คำสั่ง · จ่ายเฉพาะส่วนต่าง</span>
              </div>
              {UPGRADE_PATHS.map((p) => {
                const have = state.soldiers[p.from] ?? 0;
                const toDef = getUnitDef(p.to);
                const fromDef = getUnitDef(p.from);
                const count = Math.min(have, 40);
                const dSil = Math.max(0, toDef.silver - fromDef.silver) * count;
                const dWeap = Math.max(0, toDef.weapons - fromDef.weapons) * count;
                const dHorse = Math.max(0, toDef.horses - fromDef.horses) * count;
                const needStable = toDef.unit_class === 'cavalry' && (state.buildings.stable ?? 0) < 1;
                const ok =
                  count > 0 &&
                  !needStable &&
                  state.commandsLeft >= 1 &&
                  state.stock.silver + 1e-9 >= dSil &&
                  state.stock.weapons + 1e-9 >= dWeap &&
                  state.stock.horses + 1e-9 >= dHorse;
                if (have <= 0) return null;
                return (
                  <button
                    key={p.from}
                    type="button"
                    class="btn btn-compact"
                    disabled={!ok}
                    onClick={() => onAction({ type: 'upgrade_unit', fromUnit: p.from, toUnit: p.to, count })}
                  >
                    {p.label} ({count} คน · เงิน {Math.ceil(dSil)}
                    {dWeap > 0 ? ` · อาวุธ ${dWeap}` : ''}
                    {dHorse > 0 ? ` · ม้า ${dHorse}` : ''})
                  </button>
                );
              })}
              {UPGRADE_PATHS.every((p) => (state.soldiers[p.from] ?? 0) <= 0) && (
                <div class="card-sub">ไม่มีหน่วยขั้น 1 ที่พร้อมอัปเกรด</div>
              )}
            </section>
          )}

          {/* Train Army & Bandit Sweep */}
          <section class="card">
            <div class="card-header">
              <h3 class="card-title">ฝึกทัพ และกวาดล้างโจร</h3>
              <span class="card-sub">วินัย {Math.round(state.discipline)}/100</span>
            </div>
            <div class="card-sub">
              วินัย ≥ 60 ได้ขวัญเริ่มศึก +5 · วินัย &lt; 30 เสียขวัญ −8 · ฝึกฤดูหนาวได้ +{CONSTANTS.army.discipline.v.train_winter}
            </div>
            <div class="btn-grid-2">
              <button
                type="button"
                class="btn btn-compact"
                disabled={!canTrain}
                onClick={() => onAction({ type: 'train_army' })}
              >
                ฝึกทัพ (วินัย +{trainGain})
              </button>
              <button
                type="button"
                class="btn btn-compact"
                disabled={!canSweep}
                onClick={() => {
                  onClose();
                  onAction({ type: 'bandit_sweep' });
                }}
              >
                {state.localMap.banditSweepSeasonsLeft > 0
                  ? `กวาดล้าง (ผลเหลือ ${state.localMap.banditSweepSeasonsLeft} ฤดู)`
                  : 'กวาดล้างโจร · รบ'}
              </button>
            </div>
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
