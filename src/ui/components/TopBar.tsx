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

const STAGE_LABEL_TH: Record<number, string> = {
  1: 'หมู่บ้าน',
  2: 'ป้อม',
  3: 'เมืองอำเภอ',
  4: 'จังหวัด',
  5: 'แคว้น',
  6: 'ชิงแผ่นดิน',
};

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
  const maxCmd = CONSTANTS.commands.per_stage.v[String(state.stage) as '1' | '2' | '3'];

  const dRoyal = fmtSigned(forecast.royalGrainAfter - state.stock.royal_grain);
  const dSilver = fmtSigned(forecast.silverAfter - state.stock.silver);
  const dMat = fmtSigned(forecast.materialsAfter - state.stock.materials);
  const dWeapons = fmtSigned(forecast.weaponsAfter - state.stock.weapons);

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
        { key: 'sold', label: `เลี้ยงทหาร ${totalSoldiers(state)} คน (1.5/คน + ม้า)`, value: -Math.round(forecast.soldierGrainNeed), kind: 'add' },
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
        { key: 'craft', label: state.craftMode === 'general' ? 'งานช่างทั่วไป (0.5/คน)' : 'งานช่าง (กำลังตีอาวุธ)', value: Math.round(forecast.craftSilver), kind: 'add' },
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

  const inspectWeapons = () => {
    const minIronNeeded = Math.ceil(state.civilians * CONSTANTS.farming.tool_iron_ratio.v);
    onInspect({
      title: `อาวุธ ${Math.round(state.stock.weapons).toLocaleString()} · เหล็ก ${Math.round(state.stock.iron).toLocaleString()}`,
      description: 'อาวุธใช้เกณฑ์และอัปเกรดหน่วยทหาร (AUDIT b: ช่อง 兵 แสดงอาวุธในขั้น 1–3) ช่างตีอาวุธ 0.5 ชิ้นต่อคน ใช้เหล็ก 0.5',
      items: [
        { key: 'curW', label: 'อาวุธในคลังปัจจุบัน', value: Math.round(state.stock.weapons), kind: 'base' },
        { key: 'prodW', label: state.craftMode === 'weapons' ? 'คาดว่าตีอาวุธเพิ่มฤดูนี้' : 'โหมดช่างปัจจุบัน (งานทั่วไป)', value: Math.round(forecast.weaponsProduced), kind: 'add' },
        { key: 'afterW', label: 'อาวุธหลังจบฤดู', value: Math.round(forecast.weaponsAfter), kind: 'total' },
        { key: 'curI', label: 'เหล็กในคลังปัจจุบัน', value: Math.round(state.stock.iron), kind: 'base' },
        { key: 'minI', label: 'เกณฑ์เหล็ก 2% ของพลเรือน (เครื่องมือใบไม้ผลิ)', value: minIronNeeded, kind: 'base' },
        { key: 'afterI', label: 'เหล็กคาดว่าเหลือหลังจบฤดู', value: Math.round(forecast.ironAfter), kind: 'total' },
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
        <div class="top-stage">
          ขั้น {state.stage} {STAGE_LABEL_TH[state.stage] ?? ''}
          {state.politics.status === 'C'
            ? ' · กบฏ'
            : state.politics.courtRank === 'magistrate'
              ? ' · นายอำเภอ'
              : state.politics.courtRank === 'pass_captain'
                ? ' · นายกอง'
                : ''}
        </div>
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

        {/* AUDIT (b) & A-47: From Phase 2 (Stages 1-3), Slot 4 displays 兵 อาวุธ */}
        <button type="button" class="res-btn" onClick={inspectWeapons} aria-label="ดูที่มาอาวุธและเหล็ก">
          <div class="res-label">
            <span class="zh-icon" aria-hidden="true">兵</span>อาวุธ
          </div>
          <div class="res-val">
            {Math.round(state.stock.weapons).toLocaleString()}
            <span class={`res-delta ${dWeapons.cls}`}>{dWeapons.text}</span>
          </div>
        </button>
      </div>

      {/* Row 3: Civ grain seasons left + civilians + approval + loyalty + prestige (A-47 Phase 3) */}
      <div class="top-row3">
        <button type="button" class={civDanger ? 'civ-grain-warn' : ''} onClick={inspectCivGrain}>
          ข้าวชาวบ้าน {civSeasonsNow.toFixed(1)} ฤดู ⓘ
        </button>
        <button
          type="button"
          onClick={() =>
            onInspect({
              title: `พลเรือน ${state.civilians.toLocaleString()} · นิยม ${Math.round(state.approval)} · ภักดี ${Math.round(state.loyalty)} · บารมี ${Math.round(state.prestige)}`,
              description: `${TEXT_PHASE1.ui.V_POP} · ${TEXT_PHASE1.ui.V_POPULAR} · สถานะการเมือง ${state.politics.status} · ผลงาน ${Math.round(state.merit)}`,
              items: [
                ...forecast.approvalBreakdown,
                { key: 'loyalty', label: `ความภักดี (สถานะ ${state.politics.status})`, value: Math.round(state.loyalty), kind: 'base' },
                { key: 'prestige', label: 'บารมีปัจจุบัน (เป้าหมายขั้น 3: 20)', value: Math.round(state.prestige), kind: 'base' },
                { key: 'merit', label: 'ผลงานราชสำนักสะสม', value: Math.round(state.merit), kind: 'base' },
                { key: 'soldiers', label: `ทหารประจำการ/รวม (วินัย ${Math.round(state.discipline)})`, value: totalSoldiers(state), kind: 'base' },
              ],
              footnote: 'คาดการณ์ความนิยมหลังจบฤดู (ไม่รวมโจรปล้น)',
            })
          }
        >
          คน {state.civilians.toLocaleString()} · นิยม {Math.round(state.approval)} · ภักดี {Math.round(state.loyalty)} · บารมี {Math.round(state.prestige)} ⓘ
        </button>
      </div>
    </header>
  );
}
