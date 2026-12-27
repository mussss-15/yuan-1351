import { CONSTANTS, TEXT_PHASE1 } from '../../engine/data';
import { canEditTax } from '../../engine/engine';
import type { GameAction, GameState, GrainTaxRate, ReliefPolicy, TradeTaxRate } from '../../engine/types';

const GRAIN_TAX_OPTIONS: Array<{ rate: GrainTaxRate; sub: string }> = [
  { rate: 0, sub: 'นิยม +2' },
  { rate: 10, sub: 'นิยม +1' },
  { rate: 20, sub: 'นิยม 0' },
  { rate: 30, sub: 'นิยม −1.5' },
  { rate: 45, sub: 'นิยม −4' },
];

const TRADE_TAX_OPTIONS: Array<{ rate: TradeTaxRate; sub: string }> = [
  { rate: 5, sub: 'ค้า ×1.2' },
  { rate: 10, sub: 'ค้า ×1.0' },
  { rate: 20, sub: 'ค้า ×0.75' },
  { rate: 35, sub: 'ค้า ×0.45' },
];

export function SetTaxSheet(props: {
  state: GameState;
  onAction: (action: GameAction) => void;
  onClose: () => void;
}) {
  const { state, onAction, onClose } = props;
  const editable = canEditTax(state);
  const feastExtra = Math.round(state.civilians * CONSTANTS.food.relief_policies.v.feast.royal_grain_x_civilians);

  const reliefOptions: Array<{ id: ReliefPolicy; title: string; desc: string }> = [
    { id: 'none', title: 'ไม่แจก', desc: `${TEXT_PHASE1.ui.R_NONE} · ถ้าอดทั้งที่ข้าวหลวงเหลือ นิยม −3 เพิ่ม` },
    { id: 'fill', title: 'อุดส่วนขาด', desc: TEXT_PHASE1.ui.R_FILL },
    { id: 'feast', title: 'แจกเกินอิ่ม', desc: `จ่ายเพิ่ม ${feastExtra} ข้าวหลวง · นิยม +3 · ย้ายเข้า ×1.3` },
    { id: 'ration75', title: 'ปันส่วน 75%', desc: TEXT_PHASE1.ui.R_RATION },
  ];

  return (
    <div class="sheet-backdrop" role="dialog" aria-modal="true" aria-label="ภาษีและข้าว" onClick={onClose}>
      <div class="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div class="sheet-header">
          <h2 class="sheet-title">ภาษีและข้าว</h2>
          <button type="button" class="sheet-close" onClick={onClose}>
            ปิด
          </button>
        </div>

        <div class="main-scroll">
          <section class="card">
            <div class="card-header">
              <h3 class="card-title">ภาษีข้าว</h3>
              <span class="card-sub">
                {editable ? (state.elapsed === 0 ? 'เลือกปีแรกได้ตอนนี้' : 'ตั้งได้ในฤดูหนาว') : 'ตั้งได้เฉพาะฤดูหนาว'}
              </span>
            </div>
            <div class="choice-grid-5">
              {GRAIN_TAX_OPTIONS.map((opt) => (
                <button
                  key={opt.rate}
                  type="button"
                  class={`choice-pill ${state.policy.grainTax === opt.rate ? 'active' : ''}`}
                  disabled={!editable}
                  aria-pressed={state.policy.grainTax === opt.rate}
                  onClick={() => onAction({ type: 'set_tax', grainTax: opt.rate })}
                >
                  <b style="font-size: 15px">{opt.rate}%</b>
                  <span style="font-size: 11px">{opt.sub}</span>
                </button>
              ))}
            </div>
            <div class="card-sub">{TEXT_PHASE1.ui.T_GRAIN}</div>
          </section>

          <section class="card">
            <div class="card-header">
              <h3 class="card-title">ภาษีการค้า</h3>
              <span class="card-sub">{editable ? 'ปรับได้ตอนนี้' : 'ตั้งได้เฉพาะฤดูหนาว'}</span>
            </div>
            <div class="choice-grid-4">
              {TRADE_TAX_OPTIONS.map((opt) => (
                <button
                  key={opt.rate}
                  type="button"
                  class={`choice-pill ${state.policy.tradeTax === opt.rate ? 'active' : ''}`}
                  disabled={!editable}
                  aria-pressed={state.policy.tradeTax === opt.rate}
                  onClick={() => onAction({ type: 'set_tax', tradeTax: opt.rate })}
                >
                  <b style="font-size: 15px">{opt.rate}%</b>
                  <span style="font-size: 11px">{opt.sub}</span>
                </button>
              ))}
            </div>
            <div class="card-sub">5%: ราคาซื้อถูกลง 5% · 35%: ความนิยม −1 ต่อฤดู</div>
          </section>

          <section class="card">
            <div class="card-header">
              <h3 class="card-title">นโยบายแจกข้าวหลวง</h3>
              <span class="card-sub">เปลี่ยนได้ทุกฤดู (ฟรี)</span>
            </div>
            {reliefOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                class={`radio-card ${state.policy.relief === opt.id ? 'active' : ''}`}
                aria-pressed={state.policy.relief === opt.id}
                onClick={() => onAction({ type: 'set_relief', policy: opt.id })}
              >
                <b style="display: block; font-size: 15px">
                  {state.policy.relief === opt.id ? '● ' : '○ '}
                  {opt.title}
                </b>
                <span class="card-sub">{opt.desc}</span>
              </button>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
