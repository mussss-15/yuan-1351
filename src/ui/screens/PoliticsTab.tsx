import { TRAITS_DATA, getEthnicity } from '../../engine/data';
import { getBanknoteValueRate } from '../../engine/market';
import type { DecreeId, GameAction, GameState, QuotaChoice, TitleId } from '../../engine/types';
import { FlagPlayer, FlagYuan, PlayerPortrait } from '../svg/SvgAssets';

const STATUS_META: Record<GameState['politics']['status'], { label: string; zh: string; desc: string; color: string }> = {
  A: {
    label: 'สถานะ A · ขุนนางหยวน',
    zh: '官',
    desc: 'ส่งโควตาใบไม้ร่วงให้ราชสำนัก สามารถฎีกาเลื่อนยศได้ (ถึงนายอำเภอในเฟส 3)',
    color: 'var(--jade)',
  },
  B: {
    label: 'สถานะ B · แข็งข้อเงียบ',
    zh: '貳',
    desc: 'ราชสำนักเริ่มระแวง ฎีกาเลื่อนยศไม่ได้ และเสี่ยงถูกส่งกองทัพปราบปรามหากไม่ส่งโควตาต่อ',
    color: 'var(--gold)',
  },
  C: {
    label: 'สถานะ C · กบฏอิสระ',
    zh: '叛',
    desc: 'ไม่ต้องส่งโควตาราชสำนัก เกณฑ์ทหารหอกบ้าน/ผ้าแดงถูก −25% แต่ราชสำนักส่งทัพปราบเป็นระยะ',
    color: 'var(--cinnabar)',
  },
};

const QUOTA_OPTIONS: Array<{ id: QuotaChoice; label: string; sub: string }> = [
  { id: 'over', label: 'ส่งเกิน 1.5×', sub: 'ภักดี +8 · ผลงาน +10 · ธนบัตร +10' },
  { id: 'full', label: 'ส่งครบ 1.0×', sub: 'ภักดี +2 · ผลงาน +5' },
  { id: 'half', label: 'ส่งครึ่ง 0.5×', sub: 'ภักดี −10 · ความนิยม +3' },
  { id: 'none', label: 'ไม่ส่ง 0×', sub: 'ภักดี −25 · เสี่ยงสถานะ B/C' },
];

const DECREE_LIST: Array<{ id: DecreeId; label: string; desc: string }> = [
  { id: 'open_gates', label: 'เปิดประตูรับผู้อพยพ', desc: 'คนอพยพเข้า ×1.5 · บริโภคข้าวชาวบ้าน +5%' },
  { id: 'martial_law', label: 'กฎอัยการศึก', desc: 'ลดโอกาสโจร/จลาจล · ความนิยม −3/ฤดู' },
  { id: 'abolish_caste', label: 'เลิกระบบชนชั้น', desc: 'ความนิยมฮั่น +3/ฤดู · ภักดีราชสำนัก −2/ฤดู' },
  { id: 'mobilize', label: 'ระดมพลยามศึก', desc: 'ขวัญทหาร +3/ฤดู · ค่าเกณฑ์ทหาร −10%' },
  { id: 'promote_merchants', label: 'ส่งเสริมพ่อค้า', desc: 'ค่าเดินทางคาราวาน −15% · ภาษีการค้า +10%' },
];

export function PoliticsTab(props: {
  state: GameState;
  onAction: (action: GameAction) => void;
}) {
  const { state, onAction } = props;
  const pol = state.politics;
  const statusMeta = STATUS_META[pol.status];
  const eth = getEthnicity(state.player.ethnicity);
  const bnRate = getBanknoteValueRate(state.year);

  const rankPass = TRAITS_DATA.court_ranks.find((r) => r.id === 'pass_captain')!;
  const rankMag = TRAITS_DATA.court_ranks.find((r) => r.id === 'magistrate')!;
  const passMeritReq = Math.ceil(rankPass.merit * (eth.merit_cost_mul ?? 1.0));
  const magMeritReq = Math.ceil(rankMag.merit * (eth.merit_cost_mul ?? 1.0));
  const curRankLabel =
    pol.courtRank === 'magistrate'
      ? 'นายอำเภอ (ครองจุด 10)'
      : pol.courtRank === 'pass_captain'
        ? 'นายกองรักษาด่าน (ซื้ออาวุธ −20%)'
        : 'ยังไม่มียศราชสำนัก';

  return (
    <div class="main-scroll">
      {/* Player Identity & Political Status */}
      <section class="card">
        <div class="select-card-row">
          <PlayerPortrait
            ethnicity={state.player.ethnicity}
            gender={state.player.gender}
            variant={state.player.portraitIdx ?? 0}
            aged={state.year >= 1360}
            className="portrait-sm"
          />
          <div style="flex: 1">
            <div style="display: flex; justify-content: space-between; align-items: center">
              <strong style="font-size: 16px">{state.player.nameTh}</strong>
              <div style="display: flex; gap: 4px">
                {pol.status !== 'C' ? <FlagYuan /> : null}
                <FlagPlayer banner={state.player.banner} />
              </div>
            </div>
            <div style={`font-size: 13px; font-weight: 700; color: ${statusMeta.color}; margin-top: 2px`}>
              <span class="zh-icon" style="margin-right: 4px">{statusMeta.zh}</span>
              {statusMeta.label}
            </div>
            <div class="card-sub" style="margin-top: 2px">
              ยศ: <strong>{curRankLabel}</strong> · ผลงาน: <strong>{Math.round(state.merit)}</strong>
            </div>
          </div>
        </div>
        <div style="font-size: 13px; color: var(--ink-muted); margin-top: 4px">{statusMeta.desc}</div>

        {/* 3 Political Gauges */}
        <div class="gauge-grid">
          <div class="gauge-box">
            <div class="card-sub">ความนิยม</div>
            <strong>{Math.round(state.approval)}/100</strong>
          </div>
          <div class="gauge-box">
            <div class="card-sub">ความภักดี</div>
            <strong>{Math.round(state.loyalty)}/100</strong>
          </div>
          <div class="gauge-box">
            <div class="card-sub">บารมี</div>
            <strong>{Math.round(state.prestige)}/100</strong>
          </div>
        </div>
      </section>

      {/* Autumn Quota Selector (A-46) */}
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">นโยบายส่งโควตาใบไม้ร่วง</h2>
          <span class="card-sub">
            {pol.status === 'C' ? 'สถานะ C: งดส่ง' : `อัตรา ${state.year >= 1360 ? '50%' : state.year >= 1355 ? '45%' : '40%'}`}
          </span>
        </div>
        {pol.status === 'C' ? (
          <div class="card-sub">ท่านประกาศกบฏอิสระแล้ว ไม่ต้องส่งส่วยให้ราชสำนักหยวน</div>
        ) : (
          <div class="quota-grid">
            {QUOTA_OPTIONS.map((q) => {
              const active = state.policy.quota === q.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  class={`mode-btn ${active ? 'active' : ''}`}
                  style="text-align: left; padding: 8px"
                  aria-pressed={active}
                  onClick={() => onAction({ type: 'set_quota', choice: q.id })}
                >
                  <div style="font-weight: 700; font-size: 13px">{q.label}</div>
                  <div style="font-size: 11px; opacity: 0.85">{q.sub}</div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Yuan Banknotes (BP§7) */}
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">
            <span class="zh-icon" style="margin-right: 4px">鈔</span>ธนบัตรหยวน (จงถ่งเชา)
          </h2>
          <span class="card-sub">มูลค่าปี {state.year}: {Math.round(bnRate * 100)}%</span>
        </div>
        <div class="row-kv">
          <span>ธนบัตรในคลัง</span>
          <strong>{Math.round(state.stock.banknotes ?? 0)} ใบ (แลกได้ ~{Math.round((state.stock.banknotes ?? 0) * bnRate)} ตำลึง)</strong>
        </div>
        <button
          type="button"
          class="btn btn-secondary"
          disabled={(state.stock.banknotes ?? 0) <= 0 || bnRate <= 0}
          onClick={() => onAction({ type: 'exchange_banknotes' })}
        >
          {bnRate <= 0 ? 'ธนบัตรไร้ค่าแล้วตั้งแต่ ค.ศ. 1359' : 'แลกธนบัตรทั้งหมดเป็นเงินตำลึง'}
        </button>
      </section>

      {/* Court Rank Petitions & Emergency Tax Waiver & Rebellion */}
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">คำสั่งการเมือง (เหลือ {state.commandsLeft} คำสั่ง)</h2>
          <span class="card-sub">เฟส 3</span>
        </div>

        <div style="display: flex; flex-direction: column; gap: 8px">
          {pol.status === 'A' && pol.courtRank === null && (
            <button
              type="button"
              class="btn btn-secondary"
              disabled={state.commandsLeft < 1 || state.merit < passMeritReq}
              onClick={() => onAction({ type: 'petition_rank', rankId: 'pass_captain' })}
            >
              ฎีกาเลื่อนยศ: นายกองรักษาด่าน (ใช้ผลงาน {passMeritReq} · อาวุธ −20%)
            </button>
          )}

          {pol.status === 'A' && pol.courtRank === 'pass_captain' && (
            <button
              type="button"
              class="btn btn-secondary"
              disabled={state.commandsLeft < 1 || state.merit < magMeritReq}
              onClick={() => onAction({ type: 'petition_rank', rankId: 'magistrate' })}
            >
              ฎีกาเลื่อนยศ: นายอำเภอ (ใช้ผลงาน {magMeritReq} · ครองเมืองอำเภอจุด 10)
            </button>
          )}

          <button
            type="button"
            class="btn btn-secondary"
            disabled={state.commandsLeft < 1 || pol.taxWaivedThisYear}
            onClick={() => onAction({ type: 'waive_tax_emergency' })}
          >
            {pol.taxWaivedThisYear
              ? 'งดภาษีฉุกเฉินไปแล้วในปีนี้'
              : 'งดภาษีฉุกเฉินปีนี้ (ความนิยม +10 · ภาษี 0%)'}
          </button>

          {pol.status !== 'C' && (
            <button
              type="button"
              class="btn btn-danger"
              disabled={state.commandsLeft < 1}
              onClick={() => onAction({ type: 'declare_rebellion' })}
            >
              <span class="zh-icon" style="margin-right: 4px">叛</span>
              ประกาศกบฏอิสระ (เข้าสถานะ C · งดส่งโควตา · ทัพหยวนจะยกมาปราบ)
            </button>
          )}
        </div>
      </section>

      {/* Decrees (BP§14) */}
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">กฤษฎีกาประจำดินแดน (เลือกใช้ 1 ฉบับฟรี)</h2>
          <span class="card-sub">{pol.activeDecree ? 'ใช้งานอยู่' : 'ยังไม่ประกาศ'}</span>
        </div>
        <div style="display: flex; flex-direction: column; gap: 6px">
          {DECREE_LIST.map((d) => {
            const active = pol.activeDecree === d.id;
            return (
              <button
                key={d.id}
                type="button"
                class={`mode-btn ${active ? 'active' : ''}`}
                style="text-align: left; padding: 8px 10px"
                onClick={() => onAction({ type: 'set_decree', decree: active ? null : d.id })}
              >
                <div style="font-weight: 700; font-size: 13px">
                  {d.label} {active ? '✓' : ''}
                </div>
                <div style="font-size: 12px; opacity: 0.85">{d.desc}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Titles (BP§13, equip max 2) */}
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">ฉายา ({pol.equippedTitles.length}/2 ที่สวมใส่)</h2>
          <span class="card-sub">ปลดล็อกแล้ว {pol.titlesEarned.length}/{TRAITS_DATA.titles.length}</span>
        </div>
        {pol.titlesEarned.length === 0 ? (
          <div class="card-sub">ยังไม่มีฉายาที่ปลดล็อก — ทำผลงาน สงคราม การค้า หรือความนิยมเพื่อปลดล็อก</div>
        ) : (
          <div style="display: flex; flex-direction: column; gap: 6px">
            {pol.titlesEarned.map((tid) => {
              const tdef = TRAITS_DATA.titles.find((t) => t.id === tid);
              const eq = pol.equippedTitles.includes(tid as TitleId);
              return (
                <button
                  key={tid}
                  type="button"
                  class={`mode-btn ${eq ? 'active' : ''}`}
                  style="text-align: left; padding: 8px 10px"
                  onClick={() => onAction({ type: 'toggle_equip_title', titleId: tid as TitleId })}
                >
                  <div style="font-weight: 700; font-size: 13px">
                    {tdef?.th ?? tid} {eq ? '(สวมใส่อยู่)' : '(แตะเพื่อสวมใส่)'}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <div class="card-sub" style="text-align: center; padding: 4px 0 8px">
        การทูต 7 ก๊ก และยศข้าหลวงจังหวัดขึ้นไปจะปลดล็อกในเฟส 4–5
      </div>
    </div>
  );
}
