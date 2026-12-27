import { CONSTANTS, SEASON_SHORT_TH, TEXT_PHASE1, getRegion } from '../../engine/data';
import { computeWorkforce, totalSoldiers } from '../../engine/engine';
import { REGION_SPECIALTY_GOOD } from '../../engine/market';
import { roundLargestRemainder } from '../../engine/math';
import { formatTemplate } from '../../engine/bandits';
import type { GameAction, GameState, MiningMode, SeasonReport } from '../../engine/types';
import { VillageScene } from '../svg/SvgAssets';
import type { SourceInspectPayload } from '../components/TopBar';

const LABOR_META = [
  { idx: 0, zh: '農', th: 'เกษตร', descKey: 'L_FARM' },
  { idx: 1, zh: '山', th: 'ไม้-แร่', descKey: 'L_FOREST' },
  { idx: 2, zh: '匠', th: 'หัตถกรรม', descKey: 'L_CRAFT' },
  { idx: 3, zh: '商', th: 'ค้าขาย', descKey: 'L_TRADE' },
  { idx: 4, zh: '築', th: 'ก่อสร้าง', descKey: 'L_BUILD' },
] as const;

const PRESETS: Array<{ id: 'spring_sow' | 'summer' | 'harvest' | 'winter' | 'war'; label: string; arr: number[] }> = [
  { id: 'spring_sow', label: 'หว่านไถ', arr: [70, 10, 5, 10, 5] },
  { id: 'summer', label: 'หน้าร้อน', arr: [35, 23, 10, 22, 10] },
  { id: 'harvest', label: 'เก็บเกี่ยว', arr: [70, 10, 5, 10, 5] },
  { id: 'winter', label: 'หน้าหนาว', arr: [0, 35, 15, 35, 15] },
  { id: 'war', label: 'เตรียมศึก', arr: [50, 15, 20, 5, 10] },
];

const MINING_MODES: Array<{ mode: MiningMode; label: string }> = [
  { mode: [100, 0], label: 'วัสดุ 100%' },
  { mode: [50, 50], label: 'วัสดุ 50 / เหล็ก 50' },
  { mode: [0, 100], label: 'เหล็ก 100%' },
];

function adjustLabor(
  current: [number, number, number, number, number],
  changedIdx: number,
  newValue: number,
): [number, number, number, number, number] {
  const clamped = Math.max(0, Math.min(100, Math.round(newValue)));
  const out = [...current] as [number, number, number, number, number];
  const oldVal = out[changedIdx]!;
  let delta = clamped - oldVal;
  if (delta === 0) return out;
  out[changedIdx] = clamped;

  // Distribute -delta proportionally across the other 4 sectors
  const otherIdxs = [0, 1, 2, 3, 4].filter((i) => i !== changedIdx);
  const otherSum = otherIdxs.reduce((s, i) => s + out[i]!, 0);

  if (otherSum > 0) {
    let remaining = 100 - clamped;
    for (let k = 0; k < otherIdxs.length; k++) {
      const idx = otherIdxs[k]!;
      if (k === otherIdxs.length - 1) {
        out[idx] = Math.max(0, remaining);
      } else {
        const share = Math.round((out[idx]! / otherSum) * (100 - clamped));
        const val = Math.max(0, Math.min(remaining, share));
        out[idx] = val;
        remaining -= val;
      }
    }
  } else {
    // All others were 0, put remainder on sector 1 (or 0 if changedIdx is 1)
    const fallback = changedIdx === 1 ? 0 : 1;
    out[fallback] = 100 - clamped;
  }
  return out;
}

export function EconomyTab(props: {
  state: GameState;
  forecast: SeasonReport;
  onAction: (action: GameAction) => void;
  onOpenTax: () => void;
  onOpenActions: () => void;
  onOpenMarket: () => void;
  onPressEndSeason: () => void;
  onInspect: (payload: SourceInspectPayload) => void;
  onSliderTick: () => void;
}) {
  const {
    state,
    forecast,
    onAction,
    onOpenTax,
    onOpenActions,
    onOpenMarket,
    onPressEndSeason,
    onInspect,
    onSliderTick,
  } = props;
  const W = computeWorkforce(state.civilians, totalSoldiers(state), state.policy.relief);
  const workerCounts = roundLargestRemainder(
    W,
    state.laborPct.map((p) => p / 100),
  );
  const reg = getRegion(state.player.region);
  const specialty = REGION_SPECIALTY_GOOD[state.player.region];

  // Village head warning (B1) if forecast predicts civ grain shortage this season
  const civShortageNow = Math.max(0, forecast.civNeed - state.stock.civ_grain);
  const showVillageHead = civShortageNow > 0.5;
  const vhIdx = (state.elapsed + state.seed) % TEXT_PHASE1.village_head_grain.length;
  const vhText = showVillageHead
    ? formatTemplate(TEXT_PHASE1.village_head_grain[vhIdx]!.text, {
        ขาด: Math.round(civShortageNow),
        ต้องกิน: Math.round(forecast.civNeed),
        มี: Math.round(state.stock.civ_grain),
      })
    : '';

  // Spring omen (B2)
  const omenList = TEXT_PHASE1.omen[state.crop.omen];
  const omenText = omenList[state.crop.omenVariantIdx % omenList.length]!.text;
  const omenBadge =
    state.crop.omen === 'good' ? 'ลางดี' : state.crop.omen === 'bad' ? 'ลางร้าย' : 'ลางไม่ชัด';

  const reliefLabelMap = {
    none: 'ไม่แจก',
    fill: 'อุดส่วนขาด',
    feast: 'แจกเกินอิ่ม',
    ration75: 'ปันส่วน 75%',
  };

  return (
    <div class="main-scroll">
      <VillageScene
        season={state.season}
        buildings={state.buildings}
        buildQueue={state.buildQueue}
        captionLeft={`${reg.th} · ที่นา ${Math.round(state.land)} แปลง${state.pendingLand > 0 ? ` (+${Math.round(state.pendingLand)} ปีหน้า)` : ''}`}
        captionRight={`ทหาร ${totalSoldiers(state)} คน · ภาษี ${state.policy.grainTax}%`}
      />

      {/* Village Head Grain Warning (B1) */}
      {showVillageHead && (
        <section class="card card-danger" role="alert">
          <div class="card-header">
            <strong style="color: var(--cinnabar)">
              <span class="zh-icon" aria-hidden="true" style="margin-right: 4px">里正</span>ผู้ใหญ่บ้านเตือนเรื่องข้าว
            </strong>
            <span class="card-sub">ขาด {Math.round(civShortageNow)}</span>
          </div>
          <div style="font-size: 14px">“{vhText}”</div>
        </section>
      )}

      {/* Spring Omen Card (B2, A-14) */}
      {state.season === 0 && (
        <section class="card">
          <div class="card-header">
            <strong style="font-size: 15px">ลางอากาศต้นปี (แม่น 70%)</strong>
            <span
              style={`font-size: 12px; font-weight: 700; color: ${
                state.crop.omen === 'good'
                  ? 'var(--jade)'
                  : state.crop.omen === 'bad'
                    ? 'var(--cinnabar)'
                    : 'var(--ink-muted)'
              }`}
            >
              {omenBadge}
            </span>
          </div>
          <div style="font-size: 14px">{omenText}</div>
        </section>
      )}

      {/* 1351 Old Dam Repair Card (A-05: central_plains Spring 1351 only) */}
      {state.dam1351Status === 'available' && state.year === 1351 && state.season === 0 && (
        <section class="card card-danger">
          <div class="card-header">
            <strong style="color: var(--cinnabar)">
              <span class="zh-icon" style="margin-right: 4px">渠</span>เขื่อนเก่าฮวงโหชำรุด (เฉพาะใบไม้ผลิ 1351)
            </strong>
            <span class="card-sub">ใช้ 1 คำสั่ง</span>
          </div>
          <div style="font-size: 13px">
            หากไม่ซ่อม น้ำท่วมใบไม้ร่วงปีนี้จะกดผลผลิตเหลือ ×0.80 · ซ่อมด้วยเงิน 25 + วัสดุ 35 จะช่วยลดผลกระทบเหลือ ×0.92
          </div>
          <button
            type="button"
            class="btn btn-primary"
            style="margin-top: 4px"
            disabled={state.commandsLeft < 1 || state.stock.silver < 25 || state.stock.materials < 35}
            onClick={() => onAction({ type: 'repair_dam_1351' })}
          >
            สั่งซ่อมเขื่อนเก่า (เงิน 25 · วัสดุ 35 · 1 คำสั่ง)
          </button>
        </section>
      )}

      {/* Quick Policy, Actions & Market Buttons */}
      <div class="btn-grid-2">
        <button type="button" class="btn btn-secondary" onClick={onOpenTax}>
          ภาษี {state.policy.grainTax}% · {reliefLabelMap[state.policy.relief]}
        </button>
        <button type="button" class="btn btn-secondary" onClick={onOpenActions}>
          ทหาร · เบิกนา · คำสั่ง
        </button>
      </div>
      <button type="button" class="btn btn-secondary" onClick={onOpenMarket}>
        <span class="zh-icon" style="margin-right: 4px">市</span>ตลาดสินค้า 9 ชนิด & คาราวาน
        {state.market.caravans.length > 0 ? ` (เดินทาง ${state.market.caravans.length})` : ''}
      </button>

      {/* Workforce & 5 Labor Sectors */}
      <section class="card">
        <div class="card-header">
          <button
            type="button"
            class="row-kv-btn"
            style="width: auto; padding: 0"
            onClick={() =>
              onInspect({
                title: `แรงงาน ${Math.round(W)} คน`,
                description: 'W = 55% ของ (พลเรือน + ทหาร) − ทหาร',
                items: forecast.workforceBreakdown,
              })
            }
          >
            <h2 class="card-title">แรงงาน {Math.round(W)} คน ⓘ</h2>
          </button>
          <span class="card-sub">ฤดู{SEASON_SHORT_TH[state.season]}</span>
        </div>

        <div class="preset-row" aria-label="พรีเซ็ตแรงงาน">
          {PRESETS.map((p) => {
            const isActive = p.arr.every((v, idx) => Math.abs(state.laborPct[idx]! - v) < 0.5);
            return (
              <button
                key={p.id}
                type="button"
                class={`preset-pill ${isActive ? 'active' : ''}`}
                onClick={() => onAction({ type: 'apply_preset', preset: p.id })}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {LABOR_META.map((sec) => (
          <div key={sec.idx} class="labor-row">
            <span class="labor-zh" aria-hidden="true">
              {sec.zh}
            </span>
            <div>
              <div class="labor-name">{sec.th}</div>
              <div class="card-sub">{Math.round(state.laborPct[sec.idx]!)}%</div>
            </div>
            <input
              type="range"
              class="labor-slider"
              min={0}
              max={100}
              step={5}
              value={Math.round(state.laborPct[sec.idx]!)}
              aria-label={`สัดส่วนแรงงาน${sec.th}`}
              onInput={(e) => {
                const val = Number((e.target as HTMLInputElement).value);
                onSliderTick();
                onAction({ type: 'set_labor', pct: adjustLabor(state.laborPct, sec.idx, val) });
              }}
            />
            <span class="labor-count">{workerCounts[sec.idx]} คน</span>
          </div>
        ))}

        {/* Mining mode (Materials vs Iron) */}
        <div style="border-top: 1px solid var(--border-soft); padding-top: 6px">
          <div class="card-header" style="margin-bottom: 4px">
            <span style="font-size: 13px; font-weight: 700">โหมดภาคไม้-แร่</span>
            <span class="card-sub">
              เหล็กในคลัง {Math.round(state.stock.iron)} (เกณฑ์ 2%: {Math.ceil(state.civilians * CONSTANTS.farming.tool_iron_ratio.v)})
            </span>
          </div>
          <div class="mode-row">
            {MINING_MODES.map((m) => {
              const active = state.miningMode[0] === m.mode[0] && state.miningMode[1] === m.mode[1];
              return (
                <button
                  key={m.label}
                  type="button"
                  class={`mode-btn ${active ? 'active' : ''}`}
                  aria-pressed={active}
                  onClick={() => onAction({ type: 'set_mining_mode', mode: m.mode })}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Craft mode (General silver / Forging weapons / Regional Specialty — Phase 3) */}
        <div style="border-top: 1px solid var(--border-soft); padding-top: 6px">
          <div class="card-header" style="margin-bottom: 4px">
            <span style="font-size: 13px; font-weight: 700">โหมดหัตถกรรม</span>
            <span class="card-sub">
              {state.craftMode === 'weapons'
                ? `ตีอาวุธคาดได้ +${Math.round(forecast.weaponsProduced)} (ใช้เหล็ก)`
                : state.craftMode === 'specialty'
                  ? `ผลิตสินค้าถิ่น: ${specialty.th}`
                  : `งานทั่วไปคาดได้ +${Math.round(forecast.craftSilver)} เงิน`}
            </span>
          </div>
          <div class="mode-row">
            <button
              type="button"
              class={`mode-btn ${state.craftMode === 'general' ? 'active' : ''}`}
              aria-pressed={state.craftMode === 'general'}
              onClick={() => onAction({ type: 'set_craft_mode', mode: 'general' })}
            >
              งานทั่วไป
            </button>
            <button
              type="button"
              class={`mode-btn ${state.craftMode === 'weapons' ? 'active' : ''}`}
              aria-pressed={state.craftMode === 'weapons'}
              onClick={() => onAction({ type: 'set_craft_mode', mode: 'weapons' })}
            >
              ตีอาวุธ
            </button>
            <button
              type="button"
              class={`mode-btn ${state.craftMode === 'specialty' ? 'active' : ''}`}
              disabled={(state.buildings.workshop ?? 0) < 1 || specialty.good === null}
              aria-pressed={state.craftMode === 'specialty'}
              title={
                specialty.good === null
                  ? 'ที่ราบภาคกลางไม่มีสินค้าถิ่น'
                  : (state.buildings.workshop ?? 0) < 1
                    ? 'ต้องสร้างโรงช่างระดับ 1'
                    : specialty.th
              }
              onClick={() => onAction({ type: 'set_craft_mode', mode: 'specialty' })}
            >
              สินค้าถิ่น
            </button>
          </div>
        </div>
        <div class="card-sub">
          ก่อสร้าง-เฝ้ายาม: แรงก่อสร้าง 1 หน่วย + ทหารบ้านในศึก 2 จังหวะ 0.15 คน
        </div>
      </section>

      {/* Crop Selection (cash_crop unlocks once market >= 1 per A-06) */}
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">ปีนี้ปลูกอะไร</h2>
          <span class="card-sub">
            {state.season === 0
              ? `หว่านได้ ${Math.round(Math.min((W * state.laborPct[0]) / 100, state.land))} / ${Math.round(state.land)} แปลง`
              : `หว่านไว้แล้ว ${Math.round(state.crop.sownArea)} แปลง`}
          </span>
        </div>
        <div class="crop-grid">
          <button
            type="button"
            class={`crop-btn ${state.crop.type === 'staple' ? 'active' : ''}`}
            disabled={state.season !== 0}
            aria-pressed={state.crop.type === 'staple'}
            onClick={() => onAction({ type: 'set_crop', crop: 'staple' })}
          >
            <span class="crop-zh" aria-hidden="true">稻</span>
            <span class="crop-title">ข้าวหลัก</span>
            <span class="crop-sub">{CONSTANTS.farming.crops.v.staple.yield} ต่อแปลง</span>
          </button>

          <button
            type="button"
            class={`crop-btn ${state.crop.type === 'hardy' ? 'active' : ''}`}
            disabled={state.season !== 0}
            aria-pressed={state.crop.type === 'hardy'}
            onClick={() => onAction({ type: 'set_crop', crop: 'hardy' })}
          >
            <span class="crop-zh" aria-hidden="true">粟</span>
            <span class="crop-title">ธัญพืชทน</span>
            <span class="crop-sub">{CONSTANTS.farming.crops.v.hardy.yield} ทนแล้ง</span>
          </button>

          <button
            type="button"
            class={`crop-btn ${state.crop.type === 'cash_crop' ? 'active' : ''}`}
            disabled={state.season !== 0 || (state.buildings.market ?? 0) < 1}
            aria-pressed={state.crop.type === 'cash_crop'}
            title={(state.buildings.market ?? 0) < 1 ? 'ต้องมีตลาดระดับ 1' : 'พืชเงินสด: ข้าว 6 + เงิน 4 ต่อแปลง'}
            onClick={() => onAction({ type: 'set_crop', crop: 'cash_crop' })}
          >
            <span
              class="crop-zh"
              aria-hidden="true"
              style={(state.buildings.market ?? 0) < 1 ? 'color: var(--ink-muted)' : ''}
            >
              桑
            </span>
            <span class="crop-title">พืชเงินสด</span>
            <span class="crop-sub">
              {(state.buildings.market ?? 0) < 1 ? 'ต้องมีตลาด' : 'ข้าว 6 · เงิน 4'}
            </span>
          </button>
        </div>
      </section>

      {/* End Season Primary Red CTA */}
      <button type="button" class="btn btn-primary" onClick={onPressEndSeason}>
        จบฤดู{SEASON_SHORT_TH[state.season]} ค.ศ. {state.year}
      </button>
    </div>
  );
}
