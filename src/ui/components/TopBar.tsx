import { CONSTANTS, SEASON_TH, TEXT_PHASE1 } from '../../engine/data';
import { computeGranaryCap, totalSoldiers } from '../../engine/engine';
import type { BreakdownItem, GameState, SeasonReport } from '../../engine/types';

export interface SourceInspectPayload {
  title: string;
  subtitle?: string;
  description: string;
  items: BreakdownItem[];
  footnote?: string;
}

export function fmtSigned(n: number): { text: string; cls: 'pos' | 'neg' | 'zero' } {
  const r = Math.round(n);
  if (r > 0) return { text: `+${r.toLocaleString()}`, cls: 'pos' };
  if (r < 0) return { text: `−${Math.abs(r).toLocaleString()}`, cls: 'neg' };
  return { text: '0', cls: 'zero' };
}

export function TopBar(props: {
  state: GameState;
  forecast: SeasonReport;
  onInspect: (payload: SourceInspectPayload) => void;
}) {
  const { state, forecast, onInspect } = props;
  const maxCmd = CONSTANTS.commands.per_stage.v[String(state.stage) as '1'];

  const dRoyal = fmtSigned(forecast.royalGrainAfter - state.stock.royal_grain);
  const dSilver = fmtSigned(forecast.silverAfter - state.stock.silver);
  const dMat = fmtSigned(forecast.materialsAfter - state.stock.materials);
  const dIron = fmtSigned(forecast.ironAfter - state.stock.iron);

  const civNeedNow =
    state.civilians *
    (state.season === 3
      ? state.player.region === 'north' || state.player.region === 'northwest'
        ? CONSTANTS.food.civilian_winter_north.v
        : CONSTANTS.food.civilian_winter.v
      : CONSTANTS.food.civilian.v);
  const civSeasonsNow = civNeedNow > 0 ? state.stock.civ_grain / civNeedNow : 0;
  const civDanger = civSeasonsNow < 1;

  const inspectRoyal = () => {
    const cap = computeGranaryCap(state.civilians, state.buildings.granary);
    onInspect({
      title: `ข้าวหลวง ${Math.round(state.stock.royal_grain).toLocaleString()}`,
      description: TEXT_PHASE1.ui.V_ROYAL,
      items: [
        { key: 'cur', label: 'ข้าวหลวงปัจจุบัน', value: Math.round(state.stock.royal_grain), kind: 'base' },
        { key: 'tax', label: 'คาดว่าได้จากภาษีข้าวฤดูนี้', value: Math.round(forecast.grainTaxCollected), kind: 'add' },
        { key: 'quota', label: 'โควตาราชสำนัก (ใบไม้ร่วง)', value: -Math.round(forecast.quotaGrainPaid), kind: 'add' },
        { key: 'relief', label: 'แจกอุดส่วนขาด / เกินอิ่ม', value: -Math.round(forecast.royalReliefUsed + forecast.feastExtraUsed), kind: 'add' },
        { key: 'sold', label: `เลี้ยงทหาร ${totalSoldiers(state)} คน (1.5/คน)`, value: -Math.round(forecast.soldierGrainNeed), kind: 'add' },
        { key: 'over', label: `ล้นยุ้ง (ความจุ ${Math.round(cap)})`, value: -Math.round(forecast.overflowLoss), kind: 'add' },
        { key: 'spoil', label: 'เน่าเสียในยุ้ง', value: -Math.round(forecast.spoilLoss), kind: 'add' },
        { key: 'after', label: 'คาดว่าเหลือหลังจบฤดู (อากาศปกติ)', value: Math.round(forecast.royalGrainAfter), kind: 'total' },
      ],
      footnote: 'ตัวเลขคาดการณ์ใช้อากาศปกติและยังไม่รวมโจรปล้น',
    });
  };

  const inspectSilver = () => {
    onInspect({
      title: `เงิน ${Math.round(state.stock.silver).toLocaleString()} ตำลึง`,
      description: TEXT_PHASE1.ui.V_SILVER,
      items: [
        { key: 'cur', label: 'เงินในคลังปัจจุบัน', value: Math.round(state.stock.silver), kind: 'base' },
        { key: 'trade', label: `ภาษีการค้า (${state.policy.tradeTax}%)`, value: Math.round(forecast.tradeTaxSilver), kind: 'add' },
        { key: 'craft', label: 'งานช่างทั่วไป (0.5/คน)', value: Math.round(forecast.craftSilver), kind: 'add' },
        { key: 'upkeep', label: 'ค่าบำรุงอาคาร (2%)', value: -Math.round(forecast.buildingUpkeep), kind: 'add' },
        { key: 'sold', label: `เบี้ยทหาร ${totalSoldiers(state)} คน`, value: -Math.round(forecast.soldierSilverNeed), kind: 'add' },
        { key: 'quota', label: 'โควตาเงินการค้า (ใบไม้ร่วง)', value: -Math.round(forecast.quotaSilverPaid), kind: 'add' },
        { key: 'after', label: 'คาดว่าเหลือหลังจบฤดู', value: Math.round(forecast.silverAfter), kind: 'total' },
      ],
    });
  };

  const inspectMaterials = () => {
    onInspect({
      title: `วัสดุ ${Math.round(state.stock.materials).toLocaleString()}`,
      description: TEXT_PHASE1.ui.V_MATERIAL,
      items: [
        { key: 'cur', label: 'วัสดุในคลังปัจจุบัน', value: Math.round(state.stock.materials), kind: 'base' },
        { key: 'prod', label: `ผลิตจากภาคไม้-แร่ (โหมดวัสดุ ${state.miningMode[0]}%)`, value: Math.round(forecast.materialsProduced), kind: 'add' },
        { key: 'after', label: 'คาดว่าเหลือหลังจบฤดู', value: Math.round(forecast.materialsAfter), kind: 'total' },
      ],
    });
  };

  const inspectIron = () => {
    const minNeeded = Math.ceil(state.civilians * CONSTANTS.farming.tool_iron_ratio.v);
    onInspect({
      title: `เหล็ก ${Math.round(state.stock.iron).toLocaleString()}`,
      description: TEXT_PHASE1.ui.V_IRON,
      items: [
        { key: 'cur', label: 'เหล็กในคลังปัจจุบัน', value: Math.round(state.stock.iron), kind: 'base' },
        { key: 'min', label: 'เกณฑ์ 2% ของพลเรือนสำหรับเครื่องมือใบไม้ผลิ', value: minNeeded, kind: 'base' },
        { key: 'prod', label: `ผลิตจากภาคไม้-แร่ (โหมดเหล็ก ${state.miningMode[1]}%)`, value: Math.round(forecast.ironProduced), kind: 'add' },
        { key: 'after', label: 'คาดว่าเหลือหลังจบฤดู', value: Math.round(forecast.ironAfter), kind: 'total' },
      ],
    });
  };

  const inspectCivGrain = () => {
    onInspect({
      title: `ข้าวชาวบ้าน ${Math.round(state.stock.civ_grain).toLocaleString()}`,
      description: TEXT_PHASE1.ui.V_CIVIL,
      items: [
        { key: 'cur', label: 'ข้าวในยุ้งชาวบ้านตอนนี้', value: Math.round(state.stock.civ_grain), kind: 'base' },
        { key: 'harv', label: 'คาดว่าได้จากเก็บเกี่ยวฤดูนี้', value: Math.round(forecast.civGrainFromHarvest), kind: 'add' },
        { key: 'eat', label: 'ชาวบ้านกินฤดูนี้', value: -Math.round(forecast.civNeed), kind: 'add' },
        { key: 'after', label: 'คาดว่าเหลือหลังจบฤดู', value: Math.round(forecast.civGrainAfter), kind: 'total' },
      ],
    });
  };

  return (
    <header class="top-bar">
      <div class="top-row1">
        <div class="top-date">
          {SEASON_TH[state.season]} ค.ศ. {state.year}
        </div>
        <div class="top-stage">ขั้น {state.stage} หมู่บ้าน</div>
        <button
          type="button"
          class="cmd-badge"
          onClick={() =>
            onInspect({
              title: `คำสั่ง ${state.commandsLeft}/${maxCmd}`,
              description: TEXT_PHASE1.ui.V_COMMAND,
              items: [
                { key: 'rem', label: 'คำสั่งที่เหลือฤดูนี้', value: state.commandsLeft, kind: 'base' },
                { key: 'bonus', label: 'ความนิยมที่จะได้ถ้าไม่ใช้เพิ่ม', value: Math.min(2, state.commandsLeft), kind: 'add' },
              ],
            })
          }
        >
          คำสั่ง {state.commandsLeft}/{maxCmd}
        </button>
      </div>

      <div class="top-row2">
        <button type="button" class="res-btn" onClick={inspectRoyal} aria-label="ดูที่มาข้าวหลวง">
          <div class="res-label">
            <span class="zh-icon" aria-hidden="true">糧</span>ข้าวหลวง
          </div>
          <div class="res-val">
            {Math.round(state.stock.royal_grain).toLocaleString()}
            <span class={`res-delta ${dRoyal.cls}`}>{dRoyal.text}</span>
          </div>
        </button>

        <button type="button" class="res-btn" onClick={inspectSilver} aria-label="ดูที่มาเงิน">
          <div class="res-label">
            <span class="zh-icon" aria-hidden="true">銀</span>เงิน
          </div>
          <div class="res-val">
            {Math.round(state.stock.silver).toLocaleString()}
            <span class={`res-delta ${dSilver.cls}`}>{dSilver.text}</span>
          </div>
        </button>

        <button type="button" class="res-btn" onClick={inspectMaterials} aria-label="ดูที่มาวัสดุ">
          <div class="res-label">
            <span class="zh-icon" aria-hidden="true">木</span>วัสดุ
          </div>
          <div class="res-val">
            {Math.round(state.stock.materials).toLocaleString()}
            <span class={`res-delta ${dMat.cls}`}>{dMat.text}</span>
          </div>
        </button>

        {/* A-47: Slot 4 displays Iron (鐵 เหล็ก) in Phase 1 */}
        <button type="button" class="res-btn" onClick={inspectIron} aria-label="ดูที่มาเหล็ก">
          <div class="res-label">
            <span class="zh-icon" aria-hidden="true">鐵</span>เหล็ก
          </div>
          <div class="res-val">
            {Math.round(state.stock.iron).toLocaleString()}
            <span class={`res-delta ${dIron.cls}`}>{dIron.text}</span>
          </div>
        </button>
      </div>

      {/* Row 3: Civ grain seasons left + civilians + approval (A-47 hides loyalty/prestige/merit) */}
      <div class="top-row3">
        <button type="button" class={civDanger ? 'civ-grain-warn' : ''} onClick={inspectCivGrain}>
          ข้าวชาวบ้านพออีก {civSeasonsNow.toFixed(1)} ฤดู ⓘ
        </button>
        <button
          type="button"
          onClick={() =>
            onInspect({
              title: `พลเรือน ${state.civilians.toLocaleString()} · ความนิยม ${Math.round(state.approval)}`,
              description: `${TEXT_PHASE1.ui.V_POP} · ${TEXT_PHASE1.ui.V_POPULAR}`,
              items: forecast.approvalBreakdown,
              footnote: 'คาดการณ์ความนิยมหลังจบฤดู (ไม่รวมโจรปล้น)',
            })
          }
        >
          คน {state.civilians.toLocaleString()} · นิยม {Math.round(state.approval)} ⓘ
        </button>
      </div>
    </header>
  );
}
