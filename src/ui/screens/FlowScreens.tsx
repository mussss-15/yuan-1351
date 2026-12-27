import { BUILDINGS_DATA, SEASON_SHORT_TH, SEASON_TH, SEASON_ZH, TEXT_PHASE1 } from '../../engine/data';
import { formatTemplate } from '../../engine/bandits';
import type {
  GameAction,
  GameState,
  PendingChiefCapture,
  PendingRaidPreBattle,
  RaidReport,
  SeasonReport,
  WarningItem,
} from '../../engine/types';
import { BanditPortrait, RaidSceneArt } from '../svg/SvgAssets';
import type { SourceInspectPayload } from '../components/TopBar';

export function WarnScreen(props: {
  warnings: WarningItem[];
  onConfirmEnd: () => void;
  onCancel: () => void;
  onJump: (tab: 'economy' | 'develop' | 'actions') => void;
}) {
  const { warnings, onConfirmEnd, onCancel, onJump } = props;
  return (
    <div class="overlay-screen" role="dialog" aria-modal="true" aria-label="คำเตือนก่อนจบฤดู">
      <header class="screen-header">
        <div>
          <h1>จบฤดูตอนนี้จะเจอ {warnings.length} เรื่อง</h1>
        </div>
        <span class="zh-icon" aria-hidden="true" style="font-size: 30px; color: var(--gold-bright)">
          警
        </span>
      </header>

      <div class="main-scroll">
        {warnings.map((w, i) => (
          <section key={`${w.code}-${i}`} class={`card ${w.severity === 'danger' ? 'card-danger' : ''}`}>
            <strong style={`font-size: 16px; color: ${w.severity === 'info' ? 'var(--ink)' : 'var(--cinnabar)'}`}>
              {w.title}
            </strong>
            <div style="font-size: 14px">{w.body}</div>
            {w.actionLabel && w.targetTab && (
              <button type="button" class="btn btn-compact" onClick={() => onJump(w.targetTab!)}>
                {w.actionLabel}
              </button>
            )}
          </section>
        ))}

        <div style="margin-top: auto; display: flex; flex-direction: column; gap: 8px; padding-top: 8px">
          <button type="button" class="btn btn-primary" onClick={onConfirmEnd}>
            จบฤดูทั้งอย่างนี้
          </button>
          <button type="button" class="btn" onClick={onCancel}>
            ยังไม่จบ
          </button>
        </div>
      </div>
    </div>
  );
}

export function SummaryScreen(props: {
  report: SeasonReport;
  nextSeason: 0 | 1 | 2 | 3;
  onContinue: () => void;
  onInspect: (payload: SourceInspectPayload) => void;
}) {
  const { report, nextSeason, onContinue, onInspect } = props;
  const weatherLabel: Record<string, string> = {
    good: 'อากาศดี',
    normal: 'อากาศปกติ',
    bad: 'อากาศแย่',
    disaster: 'อากาศหายนะ',
  };
  const quotaLabel: Record<string, string> = {
    full: 'ส่งโควตาหลวงครบ',
    half: 'ส่งโควตาหลวงครึ่งหนึ่ง (คลังไม่พอส่งครบ)',
    none: 'ค้างส่งโควตาหลวง (คลังไม่พอ)',
  };

  const popDelta = report.civiliansAfter - report.civiliansBefore;

  return (
    <div class="overlay-screen" role="dialog" aria-modal="true" aria-label="สรุปฤดู">
      <header class="screen-header">
        <div>
          <h1>
            สรุปฤดู{SEASON_SHORT_TH[report.season]} {report.year}
          </h1>
          <div style="font-size: 13px; color: var(--ink-sub)">
            ข้าวชาวบ้านพออีก {report.civGrainSeasonsLeft.toFixed(1)} ฤดู
          </div>
        </div>
        <span class="zh-icon" aria-hidden="true" style="font-size: 30px; color: var(--gold-bright)">
          {SEASON_ZH[report.season]}
        </span>
      </header>

      <div class="main-scroll">
        {/* Stage Promotion Banner (BP§10) */}
        {report.promotedToStage && (
          <section class="card" style="border-color: var(--gold); background: #fff9e6">
            <div style="display: flex; gap: 10px; align-items: center">
              <span class="zh-icon" aria-hidden="true" style="font-size: 28px; color: var(--cinnabar)">
                升
              </span>
              <div>
                <strong style="color: var(--cinnabar); font-size: 16px">
                  เลื่อนขึ้นเป็นขั้น {report.promotedToStage}{' '}
                  {report.promotedToStage === 2 ? 'ป้อม' : 'เมืองอำเภอ'}!
                </strong>
                <div style="font-size: 13px">
                  {report.promotedToStage === 2
                    ? 'ปลดล็อกคำสั่ง 4/ฤดู · อาคารตลาด หอลาดตระเวน โรงช่าง · ทหารรับจ้าง'
                    : 'ปลดล็อกโรงหลอม คลังอาวุธ คอกม้า · อาคารสร้างได้ถึงระดับ 3'}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Completed buildings */}
        {report.completedBuildings.length > 0 && (
          <section class="card">
            <div style="display: flex; gap: 10px; align-items: center">
              <span class="zh-icon" aria-hidden="true" style="font-size: 24px; color: var(--jade)">
                築
              </span>
              <div>
                <strong>ก่อสร้างเสร็จแล้ว (เริ่มมีผลฤดูนี้)</strong>
                <div style="font-size: 14px">
                  {report.completedBuildings
                    .map((id) => BUILDINGS_DATA.buildings.find((b) => b.id === id)?.th ?? id)
                    .join(', ')}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Harvest card */}
        {report.harvestTotal > 0 && (
          <section class="card">
            <div style="display: flex; gap: 10px">
              <span class="zh-icon" aria-hidden="true" style="font-size: 24px; color: var(--cinnabar)">
                穫
              </span>
              <div style="flex: 1">
                <strong>
                  เก็บเกี่ยว{report.weather ? ` (${weatherLabel[report.weather]})` : ' (ภาคใต้รอบต้น)'}
                </strong>
                <button
                  type="button"
                  class="row-kv-btn"
                  onClick={() =>
                    onInspect({
                      title: `ที่มาของผลผลิต ${Math.round(report.harvestTotal).toLocaleString()}`,
                      description: 'ผลผลิต = พื้นที่หว่าน × พืช × ความอุดม × ชลประทาน × ดูแล × เก็บเกี่ยว × อากาศ × ตัวละคร',
                      items: report.harvestBreakdown,
                    })
                  }
                >
                  <span>ผลผลิต ⓘ</span>
                  <span class="val-strong">{Math.round(report.harvestTotal).toLocaleString()}</span>
                </button>
                <div class="row-kv">
                  <span>เข้าข้าวชาวบ้าน</span>
                  <span class="val-pos">+{Math.round(report.civGrainFromHarvest).toLocaleString()}</span>
                </div>
                <div class="row-kv">
                  <span>เข้าข้าวหลวง (จากภาษี)</span>
                  <span class="val-pos">+{Math.round(report.grainTaxCollected).toLocaleString()}</span>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Autumn Quota card (A-46) */}
        {report.quotaApplied && (
          <section class="card">
            <div style="display: flex; gap: 10px">
              <span class="zh-icon" aria-hidden="true" style="font-size: 24px; color: var(--cinnabar)">
                貢
              </span>
              <div style="flex: 1">
                <strong>{quotaLabel[report.quotaApplied] ?? 'โควตาหลวง'}</strong>
                <div class="row-kv">
                  <span>ส่งข้าวหลวง · เงินการค้า</span>
                  <span class="val-neg">
                    −{Math.round(report.quotaGrainPaid)} ข้าว · −{Math.round(report.quotaSilverPaid)} เงิน
                  </span>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Food & Economy */}
        <section class="card">
          <div style="display: flex; gap: 10px">
            <span class="zh-icon" aria-hidden="true" style="font-size: 24px; color: var(--cinnabar)">
              食
            </span>
            <div style="flex: 1">
              <strong>กินและจ่าย</strong>
              <div class="row-kv">
                <span>ชาวบ้านกิน</span>
                <span class="val-strong">−{Math.round(report.civNeed)}</span>
              </div>
              {report.royalReliefUsed > 0 && (
                <div class="row-kv">
                  <span>เบิกข้าวหลวงอุดส่วนขาด</span>
                  <span class="val-strong">−{Math.round(report.royalReliefUsed)}</span>
                </div>
              )}
              {report.shortfall > 0.5 && (
                <div class="row-kv">
                  <span style="color: var(--cinnabar); font-weight: 700">ข้าวขาด!</span>
                  <span class="val-neg">ขาด {Math.round(report.shortfall)} ({Math.round(report.shortfallRatio * 100)}%)</span>
                </div>
              )}
              <div class="row-kv">
                <span>ทหารกิน · เบี้ย</span>
                <span class="val-strong">
                  −{Math.round(report.soldierGrainNeed)} ข้าว · −{Math.round(report.soldierSilverNeed)} เงิน
                </span>
              </div>
              {report.soldiersDeserted > 0 && (
                <div class="row-kv">
                  <span style="color: var(--cinnabar)">ขาดเสบียง/เบี้ย ทหารหนี</span>
                  <span class="val-neg">−{report.soldiersDeserted} คน</span>
                </div>
              )}
              <div class="row-kv">
                <span>ค้าขาย + งานช่าง</span>
                <span class="val-pos">+{Math.round(report.tradeTaxSilver + report.craftSilver)} เงิน</span>
              </div>
              <div class="row-kv">
                <span>ไม้-แร่ผลิตได้</span>
                <span class="val-pos">
                  +{Math.round(report.materialsProduced)} วัสดุ · +{Math.round(report.ironProduced)} เหล็ก
                </span>
              </div>
              {report.buildingUpkeep > 0 && (
                <div class="row-kv">
                  <span>ค่าบำรุงอาคาร</span>
                  <span class="val-strong">−{Math.round(report.buildingUpkeep)} เงิน</span>
                </div>
              )}
              {report.overflowLoss > 0.5 && (
                <div class="row-kv">
                  <span>ข้าวหลวงล้นยุ้งเสียครึ่ง</span>
                  <span class="val-neg">−{Math.round(report.overflowLoss)}</span>
                </div>
              )}
              {report.spoilLoss > 0.5 && (
                <div class="row-kv">
                  <span>ข้าวหลวงเน่าเสีย</span>
                  <span class="val-neg">−{Math.round(report.spoilLoss)}</span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* People & Approval */}
        <section class="card">
          <div style="display: flex; gap: 10px">
            <span class="zh-icon" aria-hidden="true" style="font-size: 24px; color: var(--cinnabar)">
              民
            </span>
            <div style="flex: 1">
              <strong>ราษฎร</strong>
              <button
                type="button"
                class="row-kv-btn"
                onClick={() =>
                  onInspect({
                    title: `ความนิยม ${Math.round(report.approvalBefore)} → ${Math.round(report.approvalAfter)}`,
                    description: TEXT_PHASE1.ui.V_POPULAR,
                    items: report.approvalBreakdown,
                  })
                }
              >
                <span>ความนิยม ⓘ</span>
                <span class="val-strong">
                  {Math.round(report.approvalBefore)} → {Math.round(report.approvalAfter)}
                </span>
              </button>
              {report.births + report.migration > 0 && (
                <div class="row-kv">
                  <span>เกิด · ย้ายเข้า</span>
                  <span class="val-pos">
                    +{report.births} · +{report.migration}
                  </span>
                </div>
              )}
              {report.starveDeaths + report.famineFlee + report.lowApprovalFlee > 0 && (
                <div class="row-kv">
                  <span>อดตาย · หนี</span>
                  <span class="val-neg">
                    −{report.starveDeaths} · −{report.famineFlee + report.lowApprovalFlee}
                  </span>
                </div>
              )}
              <div class="row-kv">
                <span>พลเรือน</span>
                <span class={popDelta >= 0 ? 'val-pos' : 'val-neg'}>
                  {report.civiliansBefore.toLocaleString()} → {report.civiliansAfter.toLocaleString()} (
                  {popDelta >= 0 ? `+${popDelta}` : `−${Math.abs(popDelta)}`})
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Treasury snapshot */}
        <section class="card">
          <div style="display: flex; gap: 10px">
            <span class="zh-icon" aria-hidden="true" style="font-size: 24px; color: var(--cinnabar)">
              倉
            </span>
            <div style="flex: 1">
              <strong>คลังหลังจบฤดู</strong>
              <div class="row-kv">
                <span>ข้าวชาวบ้าน</span>
                <span class="val-strong">{Math.round(report.civGrainAfter).toLocaleString()}</span>
              </div>
              <div class="row-kv">
                <span>ข้าวหลวง · เงิน · วัสดุ · เหล็ก</span>
                <span class="val-strong">
                  {Math.round(report.royalGrainAfter)} · {Math.round(report.silverAfter)} · {Math.round(report.materialsAfter)} · {Math.round(report.ironAfter)}
                </span>
              </div>
            </div>
          </div>
        </section>

        <div style="margin-top: auto; padding-top: 6px">
          <button type="button" class="btn btn-primary" style="width: 100%" onClick={onContinue}>
            {report.raid ? 'ดูเหตุโจรปล้น' : `เข้า${SEASON_TH[nextSeason]}`}
          </button>
        </div>
      </div>
    </div>
  );
}

export function RaidScreen(props: {
  raid: RaidReport;
  year: number;
  season: 0 | 1 | 2 | 3;
  onContinue: () => void;
  onInspect: (payload: SourceInspectPayload) => void;
}) {
  const { raid, year, season, onContinue, onInspect } = props;
  const maxForce = Math.max(1, raid.ourForce, raid.banditForce);
  const ourPct = Math.round((raid.ourForce / maxForce) * 100);
  const foePct = Math.round((raid.banditForce / maxForce) * 100);

  return (
    <div class="overlay-screen" role="dialog" aria-modal="true" aria-label="เหตุโจรปล้น">
      <header class={`screen-header ${raid.defended ? '' : 'screen-header-danger'}`}>
        <div>
          <h1>{raid.defended ? `กัน${raid.banditTh}ไว้ได้` : `ถูก${raid.banditTh}ปล้น`}</h1>
          <div style="font-size: 13px; color: var(--ink-sub)">
            {SEASON_TH[season]} ค.ศ. {year}
          </div>
        </div>
        <span class="zh-icon" aria-hidden="true" style="font-size: 26px; color: var(--gold-bright)">
          {raid.banditZh}
        </span>
      </header>

      <RaidSceneArt defended={raid.defended} />

      <div class="main-scroll">
        <section class="card">
          <div class="card-header">
            <h2 class="card-title">{raid.defended ? 'ฝ่ายเราป้องกันสำเร็จ' : 'แนวรับแตก'}</h2>
            <button
              type="button"
              class="btn btn-compact"
              style="min-height: 34px; padding: 2px 8px; font-size: 13px"
              onClick={() =>
                onInspect({
                  title: `กำลังรบ: เรา ${raid.ourForce} vs โจร ${raid.banditForce}`,
                  description: 'สูตรลัดโจรปล้นขั้น 1–2 (BP§11 ★ + NPC§5.1 ★)',
                  items: raid.breakdown,
                })
              }
            >
              ดูที่มา ⓘ
            </button>
          </div>

          <div style="display: flex; flex-direction: column; gap: 6px">
            <div style="display: grid; grid-template-columns: 44px 1fr 44px; align-items: center; gap: 8px">
              <strong style="font-size: 14px">เรา</strong>
              <div class="bar-track">
                <div class="bar-fill-jade" style={`width: ${ourPct}%`} />
              </div>
              <strong style="text-align: right">{raid.ourForce}</strong>
            </div>
            <div style="display: grid; grid-template-columns: 44px 1fr 44px; align-items: center; gap: 8px">
              <strong style="font-size: 14px">โจร</strong>
              <div class="bar-track">
                <div class="bar-fill-cinnabar" style={`width: ${foePct}%`} />
              </div>
              <strong style="text-align: right">{raid.banditForce}</strong>
            </div>
          </div>

          <p style="margin: 4px 0 0; font-size: 15px">{raid.text}</p>
        </section>

        <section class="card">
          <h3 class="card-title">ผลที่เกิดขึ้น</h3>
          {raid.defended ? (
            <>
              <div class="row-kv">
                <span>ความนิยม</span>
                <span class="val-pos">+{raid.approvalDelta}</span>
              </div>
              <div class="row-kv">
                <span>ทหารเสียชีวิต</span>
                <span class="val-neg">−{raid.soldiersLost} คน</span>
              </div>
            </>
          ) : (
            <>
              <div class="row-kv">
                <span>เสียข้าวหลวง</span>
                <span class="val-neg">−{Math.round(raid.grainLost)}</span>
              </div>
              <div class="row-kv">
                <span>เสียเงิน</span>
                <span class="val-neg">−{Math.round(raid.silverLost)}</span>
              </div>
              <div class="row-kv">
                <span>พลเรือนเสียชีวิต · ความนิยม</span>
                <span class="val-neg">
                  −{raid.civiliansLost} คน · −{Math.abs(raid.approvalDelta)}
                </span>
              </div>
            </>
          )}
        </section>

        <div style="margin-top: auto; padding-top: 8px">
          <button type="button" class="btn btn-primary" style="width: 100%" onClick={onContinue}>
            ดำเนินการต่อ
          </button>
        </div>
      </div>
    </div>
  );
}

export function DefeatScreen(props: {
  state: GameState;
  hasPreviousSave: boolean;
  onLoadLatestSave: () => void;
  onRestart: () => void;
}) {
  const { state, hasPreviousSave, onLoadLatestSave, onRestart } = props;
  const causeKey = state.outcome?.cause ?? 'LOSE_POP';
  const headline = causeKey === 'LOSE_RIOT' ? 'ชาวบ้านลุกฮือ' : 'หมู่บ้านร้าง';
  const causeText =
    causeKey === 'LOSE_RIOT'
      ? TEXT_PHASE1.defeat.LOSE_RIOT
      : formatTemplate(TEXT_PHASE1.defeat.LOSE_POP, { P: state.civilians });

  // Find biggest population loss cause
  const popCauses: Array<{ key: keyof typeof TEXT_PHASE1.defeat; n: number }> = [
    { key: 'WHY_STARVE', n: state.ledger.starveDeaths },
    { key: 'WHY_FLEE', n: state.ledger.famineFlee },
    { key: 'WHY_LOWPOP', n: state.ledger.lowApprovalFlee },
    { key: 'WHY_RAID', n: state.ledger.raidDeaths },
  ];
  popCauses.sort((a, b) => b.n - a.n);
  const topPop = popCauses[0]!;

  // Find biggest approval loss cause
  const appEntries = Object.entries(state.ledger.approvalLossByCause).sort((a, b) => b[1] - a[1]);
  const topApp = appEntries[0];

  return (
    <div class="overlay-screen" role="dialog" aria-modal="true" aria-label="แพ้">
      <div style="background: var(--ink); color: var(--ink-light); padding: 22px 20px 18px; text-align: center; border-bottom: 4px solid var(--cinnabar); flex: none">
        <div class="zh-icon" aria-hidden="true" style="font-size: 68px; color: var(--cinnabar)">
          亡
        </div>
        <h1 style="margin: 4px 0 0; font-family: 'Trirong', serif; font-size: 26px">{headline}</h1>
        <div style="font-size: 14px; color: var(--ink-sub)">
          {SEASON_TH[state.season]} ค.ศ. {state.year}
        </div>
      </div>

      <div class="main-scroll">
        <section class="card card-danger">
          <strong style="font-size: 16px; color: var(--cinnabar)">{causeText}</strong>
          {topPop.n > 0 && (
            <div style="font-size: 14px">
              {formatTemplate(TEXT_PHASE1.defeat[topPop.key], { n: Math.round(topPop.n) })}
            </div>
          )}
          {topApp && topApp[1] > 0 && (
            <div style="font-size: 14px">
              {formatTemplate(TEXT_PHASE1.defeat[topApp[0] as keyof typeof TEXT_PHASE1.defeat], {
                n: Math.round(topApp[1]),
              })}
            </div>
          )}
        </section>

        <section class="card">
          <div class="card-header">
            <h2 class="card-title">คนหายไปไหน</h2>
            <span class="card-sub">ตั้งแต่เริ่มเกม</span>
          </div>
          <div class="row-kv">
            <span>เริ่มต้น</span>
            <span class="val-strong">{state.ledger.startPop}</span>
          </div>
          <div class="row-kv">
            <span>เกิดและย้ายเข้า</span>
            <span class="val-pos">+{state.ledger.birthsAndMigration}</span>
          </div>
          <div class="row-kv">
            <span>อดตาย</span>
            <span class="val-neg">−{state.ledger.starveDeaths}</span>
          </div>
          <div class="row-kv">
            <span>หนีเพราะอดข้าว</span>
            <span class="val-neg">−{state.ledger.famineFlee}</span>
          </div>
          <div class="row-kv">
            <span>หนีเพราะความนิยมต่ำกว่า 25</span>
            <span class="val-neg">−{state.ledger.lowApprovalFlee}</span>
          </div>
          <div class="row-kv">
            <span>ตายเพราะโจร / จลาจล</span>
            <span class="val-neg">−{state.ledger.raidDeaths + state.ledger.riotDeaths}</span>
          </div>
          <div class="row-kv" style="border-top: 2px solid var(--ink); padding-top: 4px; font-weight: 700">
            <span>เหลือ</span>
            <span>{state.civilians}</span>
          </div>
        </section>

        {state.history.shortageLog.length > 0 && (
          <section class="card">
            <h2 class="card-title">ฤดูที่ข้าวขาด</h2>
            {state.history.shortageLog.slice(-4).map((s, idx) => (
              <div key={idx} class="row-kv">
                <span>
                  {SEASON_SHORT_TH[s.season]} {s.year}
                </span>
                <span class="val-neg">ขาด {Math.round(s.ratio * 100)}%</span>
              </div>
            ))}
          </section>
        )}

        <div style="margin-top: auto; display: flex; flex-direction: column; gap: 8px; padding-top: 8px">
          {hasPreviousSave && (
            <button type="button" class="btn btn-primary" onClick={onLoadLatestSave}>
              โหลดเซฟก่อนหน้า
            </button>
          )}
          <button type="button" class="btn" onClick={onRestart}>
            เริ่มใหม่
          </button>
        </div>
      </div>
    </div>
  );
}

export function End12Screen(props: {
  state: GameState;
  onContinuePlaying: () => void;
  onRestart: () => void;
}) {
  const { state, onContinuePlaying, onRestart } = props;
  const pts = state.history.popBySeason.slice(0, 13);
  const minP = Math.min(...pts, 300);
  const maxP = Math.max(...pts, 500);
  const span = Math.max(1, maxP - minP);

  const coords = pts.map((p, idx) => {
    const x = 18 + (idx / Math.max(1, pts.length - 1)) * 330;
    const y = 104 - ((p - minP) / span) * 84;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), p };
  });
  const polyline = coords.map((c) => `${c.x},${c.y}`).join(' ');

  const builtSummary = (['granary', 'irrigation', 'wall', 'barracks'] as const)
    .filter((id) => state.buildings[id] > 0)
    .map((id) => `${BUILDINGS_DATA.buildings.find((b) => b.id === id)!.th} ${state.buildings[id]}`)
    .join(' · ');

  return (
    <div class="overlay-screen" role="dialog" aria-modal="true" aria-label="ครบ 12 ฤดู">
      <div style="background: var(--cobalt); color: #fff; padding: 20px; text-align: center; border-bottom: 4px solid var(--gold-bright); flex: none">
        <div class="zh-icon" aria-hidden="true" style="font-size: 56px; color: var(--gold-bright)">
          存
        </div>
        <h1 style="margin: 2px 0 0; font-family: 'Trirong', serif; font-size: 24px">ครบ 12 ฤดู หมู่บ้านยังอยู่</h1>
        <div style="font-size: 14px">ใบไม้ผลิ 1351 ถึงหนาว 1353</div>
      </div>

      <div class="main-scroll">
        <section class="card">
          <h2 class="card-title">เส้นเวลาพลเรือน</h2>
          <svg
            role="img"
            aria-label={`พลเรือนจาก ${pts[0]} เป็น ${pts[pts.length - 1]} ใน 12 ฤดู`}
            viewBox="0 0 366 132"
            style="width: 100%; display: block"
          >
            <path d="M10 112H356" stroke="#1c1612" stroke-width="2" />
            <polyline points={polyline} fill="none" stroke="#a8231c" stroke-width="3.5" stroke-linejoin="round" />
            {coords.map((c, i) => (
              <circle key={i} cx={c.x} cy={c.y} r="3.5" fill="#1c1612" />
            ))}
            <g style="font-family: Sarabun; font-size: 12px; font-weight: 700" fill="#1c1612">
              <text x="12" y={Math.max(14, (coords[0]?.y ?? 92) - 10)}>
                {pts[0]}
              </text>
              <text x="352" y={Math.max(14, (coords[coords.length - 1]?.y ?? 24) - 10)} text-anchor="end">
                {pts[pts.length - 1]}
              </text>
              <text x="10" y="128">
                ใบไม้ผลิ 1351
              </text>
              <text x="356" y="128" text-anchor="end">
                หนาว 1353
              </text>
            </g>
          </svg>
        </section>

        <section class="card">
          <div class="row-kv">
            <span>ความนิยม</span>
            <span class="val-strong">{Math.round(state.approval)}</span>
          </div>
          <div class="row-kv">
            <span>โจรมา · กันได้</span>
            <span class="val-strong">
              {state.counters.raidsTotal} · {state.counters.raidsDefended}
            </span>
          </div>
          <div class="row-kv">
            <span>อาคารที่สร้างแล้ว</span>
            <span class="val-strong">{builtSummary || 'ยังไม่มี'}</span>
          </div>
        </section>

        {state.chronicle.length > 0 && (
          <section class="card">
            <h2 class="card-title">จากพงศาวดาร</h2>
            {state.chronicle.slice(0, 3).map((c, i) => (
              <p key={i} style="margin: 0; font-size: 14px">
                {c.text}
              </p>
            ))}
          </section>
        )}

        <div style="margin-top: auto; display: flex; flex-direction: column; gap: 8px; padding-top: 8px">
          <button type="button" class="btn btn-primary" onClick={onContinuePlaying}>
            เล่นฤดูต่อไป
          </button>
          <button type="button" class="btn" onClick={onRestart}>
            เริ่มใหม่
          </button>
        </div>
      </div>
    </div>
  );
}

export function RaidPreBattleModal(props: {
  raid: PendingRaidPreBattle;
  regionIsHorse: boolean;
  onAction: (action: GameAction) => void;
}) {
  const { raid, regionIsHorse, onAction } = props;
  return (
    <div class="overlay-screen" role="dialog" aria-modal="true" aria-label="หอลาดตระเวนแจ้งข่าวโจร">
      <header class="screen-header screen-header-danger">
        <div>
          <h1>หอลาดตระเวนพบ{raid.banditTh}</h1>
          <div style="font-size: 13px; color: var(--ink-sub)">
            กำลังโจรราว {raid.banditForce} · มีทางเลือกก่อนปะทะ (NPC§5.2)
          </div>
        </div>
        <span class="zh-icon" aria-hidden="true" style="font-size: 26px; color: var(--gold-bright)">
          {raid.banditZh}
        </span>
      </header>

      <div class="main-scroll">
        <section class="card">
          <div style="display: flex; gap: 12px; align-items: center">
            <div style="width: 78px; flex: none">
              <BanditPortrait banditId={raid.banditId} isHorseRegion={regionIsHorse} label={raid.banditTh} />
            </div>
            <div style="flex: 1; display: flex; flex-direction: column; gap: 4px">
              <strong style="font-size: 16px">{raid.banditTh}</strong>
              <div style="font-size: 14px">
                หอลาดตระเวนเห็นกองโจรแต่ไกล ท่านจะใช้ทางเลือกพิเศษหรือจะยกกำลังเข้าปะทะโดยตรง?
              </div>
              <div class="card-sub">
                ทางเลือกพิเศษ: <b>{raid.optionLabel}</b>
                {raid.optionDetail ? ` (${raid.optionDetail})` : ''}
              </div>
            </div>
          </div>
        </section>

        <div style="margin-top: auto; display: flex; flex-direction: column; gap: 8px; padding-top: 8px">
          <button
            type="button"
            class="btn btn-primary"
            disabled={!raid.canUseOption}
            onClick={() => onAction({ type: 'resolve_raid_option', useOption: true })}
          >
            {raid.canUseOption ? raid.optionLabel : `${raid.optionLabel} (ทรัพยากรไม่พอ)`}
          </button>
          <button
            type="button"
            class="btn"
            onClick={() => onAction({ type: 'resolve_raid_option', useOption: false })}
          >
            ไม่เจรจา — ออกรับศึกโดยตรง
          </button>
        </div>
      </div>
    </div>
  );
}

export function ChiefCaptureModal(props: {
  capture: PendingChiefCapture;
  regionIsHorse: boolean;
  onAction: (action: GameAction) => void;
}) {
  const { capture, regionIsHorse, onAction } = props;
  const { chief, recruitChancePct } = capture;
  return (
    <div class="overlay-screen" role="dialog" aria-modal="true" aria-label="จับหัวหน้าโจรได้">
      <header class="screen-header">
        <div>
          <h1>จับหัวหน้าโจรได้แล้ว!</h1>
          <div style="font-size: 13px; color: var(--ink-sub)">
            ฉายา “{chief.alias}” · เผยชื่อจริง {chief.realNameTh} ({chief.realNameZh})
          </div>
        </div>
        <span class="zh-icon" aria-hidden="true" style="font-size: 28px; color: var(--gold-bright)">
          賊
        </span>
      </header>

      <div class="main-scroll">
        <section class="card">
          <div style="display: flex; gap: 12px; align-items: center">
            <div style="width: 86px; flex: none">
              <BanditPortrait banditId={chief.banditId} isHorseRegion={regionIsHorse} label={chief.alias} />
            </div>
            <div style="flex: 1; display: flex; flex-direction: column; gap: 4px">
              <strong style="font-size: 17px; font-family: 'Trirong', serif">
                “{chief.alias}” — {chief.realNameTh}{' '}
                <span class="zh-icon" style="color: var(--cinnabar)">
                  {chief.realNameZh}
                </span>
              </strong>
              <div style="font-size: 14px">
                หลังตีรังโจรแตก ทหารจับตัวหัวหน้าโจรมาคุกเข่าต่อหน้าท่าน จงตัดสินชะตาเขา:
              </div>
              <div class="card-sub">
                สูตรชวนเข้ากอง (NPC§5.3 / A-28): 20% + บารมี×2 (เพดาน 80%) · พลาดจะหลบหนี
              </div>
            </div>
          </div>
        </section>

        <div style="margin-top: auto; display: flex; flex-direction: column; gap: 8px; padding-top: 8px">
          <button
            type="button"
            class="btn btn-primary"
            onClick={() => onAction({ type: 'resolve_chief_choice', choice: 'recruit' })}
          >
            <span class="zh-icon">招</span> ชวนเข้ากอง (โอกาส {recruitChancePct}% · สำเร็จได้ทหาร +10 คน)
          </button>
          <button
            type="button"
            class="btn"
            onClick={() => onAction({ type: 'resolve_chief_choice', choice: 'execute' })}
          >
            <span class="zh-icon">斬</span> ประหาร (บารมี +2)
          </button>
          <button
            type="button"
            class="btn"
            onClick={() => onAction({ type: 'resolve_chief_choice', choice: 'release' })}
          >
            <span class="zh-icon">釋</span> ปล่อยตัว (ความน่าเชื่อถือ +4)
          </button>
        </div>
      </div>
    </div>
  );
}

