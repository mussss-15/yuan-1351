import { CONSTANTS } from '../../engine/data';
import { getAllowedTactics } from '../../engine/battle';
import type { ActiveBattleState, Beat2Choice, GameAction, TacticId, TerrainId } from '../../engine/types';
import { BanditPortrait, FlagPlayer, FlagYuan, MookSprite, PlayerPortrait, type MookKind } from '../svg/SvgAssets';
import type { SourceInspectPayload } from '../components/TopBar';

const TERRAIN_TH: Record<TerrainId, string> = {
  plain: 'ที่ราบ',
  hill: 'เนินเขา',
  mountain: 'ภูเขา',
  river_basin: 'ลุ่มน้ำ',
  coast: 'ชายฝั่ง',
};

const TACTIC_META: Record<TacticId, { zh: string; th: string; beats: string }> = {
  spear_wall: { zh: '槍', th: 'ตั้งค่ายหอก', beats: 'ชนะม้าทะลวง' },
  cavalry_charge: { zh: '騎', th: 'ม้าทะลวง', beats: 'ชนะระดมยิง' },
  volley: { zh: '弩', th: 'ระดมยิง', beats: 'ชนะค่ายหอก' },
};

function mookVisualCount(troops: number): number {
  if (troops <= 0) return 0;
  if (troops < 50) return 4;
  if (troops < 200) return 8;
  if (troops < 1000) return 12;
  if (troops < 5000) return 16;
  return 20;
}

function buildMookRow(
  troops: number,
  comp: [number, number, number],
  infantryKind: MookKind,
): MookKind[] {
  const n = mookVisualCount(troops);
  if (n === 0) return [];
  const cavN = Math.round(n * comp[2]);
  const ranN = Math.round(n * comp[1]);
  const infN = Math.max(0, n - cavN - ranN);
  const out: MookKind[] = [];
  for (let i = 0; i < infN; i++) out.push(infantryKind);
  for (let i = 0; i < ranN; i++) out.push('archer');
  for (let i = 0; i < cavN; i++) out.push('cavalry');
  return out;
}

function estimateAdvanceWinPct(r2: number, ourMorale: number, enemyMorale: number): number {
  const vBase = r2 * ((ourMorale + 20) / (enemyMorale + 20));
  // Uniform(0.85, 1.15) >= 1/vBase => P(V >= 1)
  const threshold = 1 / Math.max(0.01, vBase);
  const p = (1.15 - threshold) / 0.3;
  return Math.round(Math.max(0, Math.min(1, p)) * 100);
}

function topTacticLabel(weights: [number, number, number]): string {
  const [c, w, v] = weights;
  if (c >= w && c >= v) return 'ม้าทะลวง (บุก)';
  if (w >= c && w >= v) return 'ตั้งค่ายหอก (ตั้ง)';
  return 'ระดมยิง (ยิง)';
}

export function BattleScreen(props: {
  battle: ActiveBattleState;
  regionIsHorse: boolean;
  onAction: (action: GameAction) => void;
  onInspect: (payload: SourceInspectPayload) => void;
}) {
  const { battle, regionIsHorse, onAction, onInspect } = props;
  const allowed = getAllowedTactics(battle.ourSide.comp);
  const canAuto = battle.phase === 'beat1' && battle.r >= CONSTANTS.battle.auto_resolve_r.v;

  // Reduce displayed mook sprites after Beat 1 / Resolved losses (NPC§6)
  const ourLossFactor =
    battle.phase === 'resolved' && battle.result
      ? 1 - battle.result.ourTotalLossRate
      : battle.beat1
        ? 1 - battle.beat1.ourLossRate
        : 1;
  const enemyLossFactor =
    battle.phase === 'resolved' && battle.result
      ? 1 - battle.result.enemyTotalLossRate
      : battle.beat1
        ? 1 - battle.beat1.enemyLossRate
        : 1;

  const ourLiveTroops = Math.max(0, Math.round(battle.ourSide.troops * ourLossFactor));
  const enemyLiveTroops = Math.max(0, Math.round(battle.enemySide.troops * enemyLossFactor));

  const enemyMooks = buildMookRow(enemyLiveTroops, battle.enemySide.comp, battle.enemySide.mookKind);
  const ourMooks = buildMookRow(
    ourLiveTroops + (battle.ourSide.militia ?? 0),
    battle.ourSide.comp,
    battle.ourSide.quality >= 1.15 ? 'garrison' : 'militia',
  );

  const beat1 = battle.beat1;
  const advanceWinPct = beat1
    ? estimateAdvanceWinPct(beat1.r2, beat1.ourMoraleAfter, beat1.enemyMoraleAfter)
    : 50;

  return (
    <div class="overlay-screen" role="dialog" aria-modal="true" aria-label={`สมรภูมิ${battle.locationTh}`}>
      {/* Dark Battle Header: Enemy (left) vs Player (right) */}
      <header class="battle-header">
        <div class="battle-side-box">
          <div class="battle-portrait-mini">
            {battle.enemySide.banditId ? (
              <BanditPortrait
                banditId={battle.enemySide.banditId}
                isHorseRegion={regionIsHorse}
                label={battle.enemySide.nameTh}
              />
            ) : (
              <FlagYuan />
            )}
          </div>
          <div class="battle-side-text">
            <div class="battle-side-name">{battle.enemySide.nameTh}</div>
            <div>
              <b style="font-size: 18px">{enemyLiveTroops.toLocaleString()}</b> นาย
            </div>
            <div class="battle-side-sub">
              Q {battle.enemySide.quality.toFixed(2)} · ขวัญ {Math.round(battle.enemySide.morale)}
            </div>
          </div>
        </div>

        <div class="battle-side-box" style="justify-content: flex-end; text-align: right">
          <div class="battle-side-text">
            <div class="battle-side-name">{battle.ourSide.nameTh}</div>
            <div>
              <b style="font-size: 18px">{ourLiveTroops.toLocaleString()}</b>
              {battle.ourSide.militia ? `+${battle.ourSide.militia}` : ''} นาย
            </div>
            <div class="battle-side-sub">
              Q {battle.ourSide.quality.toFixed(2)} · ขวัญ {Math.round(battle.ourSide.morale)}
            </div>
          </div>
          <div class="battle-portrait-mini">
            <PlayerPortrait />
          </div>
        </div>
      </header>

      {/* Battlefield Strip: Enemy Top / Player Bottom */}
      <div class="battlefield-stage">
        <div class="battlefield-meta">
          <span>
            {battle.locationTh} · {TERRAIN_TH[battle.terrain]}
            {battle.wallLevel > 0 ? ` · กำแพง ${battle.wallLevel}` : ''}
          </span>
          <span>{battle.isPlayerDefender ? 'ฝ่ายป้องกัน' : 'ฝ่ายบุก'}</span>
        </div>

        <div class="battlefield-half battlefield-enemy">
          <div class="battlefield-flag-mini">
            <FlagYuan />
          </div>
          <div class="mook-grid">
            {enemyMooks.map((kind, i) => (
              <MookSprite key={`e-${i}`} kind={kind} flip />
            ))}
          </div>
        </div>

        <div class="battlefield-divider" />

        <div class="battlefield-half battlefield-player">
          <div class="mook-grid">
            {ourMooks.map((kind, i) => (
              <MookSprite key={`p-${i}`} kind={kind} />
            ))}
          </div>
          <div class="battlefield-flag-mini">
            <FlagPlayer />
          </div>
        </div>
      </div>

      {/* Main Battle Controls */}
      <div class="main-scroll">
        {/* R Ratio & Watchtower Intel Card */}
        <section class="card">
          <div class="card-header">
            <div>
              <strong style="font-size: 17px; color: var(--cinnabar)">{battle.rLabel}</strong>
              <span class="card-sub" style="margin-left: 6px">
                (R = {battle.r.toFixed(2)})
              </span>
            </div>
            <button
              type="button"
              class="btn btn-compact"
              style="min-height: 32px; padding: 2px 8px; font-size: 13px"
              onClick={() =>
                onInspect({
                  title: `อัตราส่วนกำลังรบ R = ${battle.r.toFixed(2)} (${battle.rLabel})`,
                  description: 'กำลังรบฝ่ายเราเทียบศัตรู รวมคุณภาพทัพ ชนะทางหน่วย ภูมิประเทศ และกำแพง (BP§18)',
                  items: battle.rBreakdown,
                })
              }
            >
              ดูที่มา ⓘ
            </button>
          </div>

          {/* Watchtower Intel */}
          <div class="battle-intel-box">
            {battle.intelLevel >= 3 ? (
              <span>
                <b>หอลาดตระเวนระดับ {battle.intelLevel}:</b> นิสัยศัตรู — บุก {battle.enemySide.tacticWeights[0]}% · ตั้ง{' '}
                {battle.enemySide.tacticWeights[1]}% · ยิง {battle.enemySide.tacticWeights[2]}%
              </span>
            ) : battle.intelLevel >= 1 ? (
              <span>
                <b>หอลาดตระเวนระดับ {battle.intelLevel}:</b> กลยุทธ์ที่ศัตรูใช้บ่อยสุดคือ{' '}
                <b>{topTacticLabel(battle.enemySide.tacticWeights)}</b>
              </span>
            ) : (
              <span>
                <b>ข่าวสนาม (ไม่มีหอลาดตระเวน):</b> หน่วยศัตรูเน้น{' '}
                {battle.enemySide.comp[2] >= 0.4
                  ? 'ทหารม้าเร็ว'
                  : battle.enemySide.comp[1] >= 0.4
                    ? 'พลธนูระยะไกล'
                    : 'ทหารราบประชิด'}
              </span>
            )}
          </div>
        </section>

        {/* BEAT 1: Pick Tactic */}
        {battle.phase === 'beat1' && (
          <section class="card">
            <div class="card-header">
              <h2 class="card-title">จังหวะที่ 1: เลือกกลยุทธ์ปะทะ</h2>
              <span class="card-sub">ต้องมีหน่วยชนิดนั้น ≥ 15%</span>
            </div>

            <div class="tactic-grid">
              {(['spear_wall', 'cavalry_charge', 'volley'] as const).map((tid) => {
                const meta = TACTIC_META[tid];
                const ok = allowed[tid];
                return (
                  <button
                    key={tid}
                    type="button"
                    class={`tactic-btn ${ok ? '' : 'disabled'}`}
                    disabled={!ok}
                    onClick={() => onAction({ type: 'battle_beat1', tactic: tid })}
                  >
                    <span class="zh-icon" style="font-size: 26px; color: var(--cinnabar)">
                      {meta.zh}
                    </span>
                    <strong style="font-size: 14px">{meta.th}</strong>
                    <span class="card-sub">{ok ? meta.beats : 'หน่วยไม่ถึง 15%'}</span>
                  </button>
                );
              })}
            </div>

            {battle.shieldVolleyProtected && (
              <div class="card-sub" style="color: var(--jade)">
                ทัพเรามีพลหอก-โล่ ≥ 40%: ถ้าแพ้ทางระดมยิง เสียเปรียบลดลง (×0.85 แทน ×0.75)
              </div>
            )}

            {canAuto && (
              <button
                type="button"
                class="btn btn-secondary"
                onClick={() => onAction({ type: 'battle_auto_resolve' })}
              >
                ตัดสินอัตโนมัติ (ได้เปรียบขาดลอย R ≥ 1.50)
              </button>
            )}
          </section>
        )}

        {/* BEAT 2: Clash result + 4 Decisions */}
        {battle.phase === 'beat2' && beat1 && (
          <>
            <section class="card">
              <div class="card-header">
                <h2 class="card-title">
                  ผลจังหวะที่ 1:{' '}
                  <span
                    class={
                      beat1.outcome === 'win' ? 'val-pos' : beat1.outcome === 'lose' ? 'val-neg' : 'val-strong'
                    }
                  >
                    {beat1.outcome === 'win'
                      ? 'ชนะทาง!'
                      : beat1.outcome === 'lose'
                        ? 'แพ้ทาง'
                        : 'เสมอทาง'}
                  </span>
                </h2>
                <span class="card-sub">×{beat1.tacticMul.toFixed(2)}</span>
              </div>
              <div class="row-kv">
                <span>
                  เรา: <b>{TACTIC_META[beat1.ourTactic].th}</b> vs ศัตรู:{' '}
                  <b>{TACTIC_META[beat1.enemyTactic].th}</b>
                </span>
              </div>
              <div class="row-kv">
                <span>สูญเสียจังหวะแรก</span>
                <span>
                  เรา <b class="val-neg">−{(beat1.ourLossRate * 100).toFixed(1)}%</b> · ศัตรู{' '}
                  <b class="val-pos">−{(beat1.enemyLossRate * 100).toFixed(1)}%</b>
                </span>
              </div>
              <div class="row-kv">
                <span>ขวัญหลังปะทะ · R จังหวะที่ 2</span>
                <b>
                  {beat1.ourMoraleAfter.toFixed(0)} ต่อ {beat1.enemyMoraleAfter.toFixed(0)} · R₂{' '}
                  {beat1.r2.toFixed(2)}
                </b>
              </div>
            </section>

            <section class="card">
              <div class="card-header">
                <h2 class="card-title">จังหวะที่ 2: ตัดสินใจรุกหรือถอย</h2>
                <span class="card-sub">โอกาสรุกคืบรัดกุม ~{advanceWinPct}%</span>
              </div>
              <div class="btn-grid-2">
                {(
                  [
                    { id: 'advance', label: `รุกคืบรัดกุม (~${advanceWinPct}%)`, primary: true },
                    { id: 'all_in', label: 'ทุ่มขยี้ (ศัตรูแตกหนัก)', primary: false },
                    { id: 'gamble', label: 'เดิมพันวัดใจ (ลุ้นพลิก)', primary: false },
                    { id: 'retreat', label: 'ถอยเป็นระเบียบ (−10%)', primary: false },
                  ] as Array<{ id: Beat2Choice; label: string; primary: boolean }>
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    class={`btn btn-compact ${c.primary ? 'btn-primary' : ''}`}
                    onClick={() => onAction({ type: 'battle_beat2', choice: c.id })}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </section>
          </>
        )}

        {/* RESOLVED: Outcome & Rewards */}
        {battle.phase === 'resolved' && battle.result && (
          <section class={`card ${battle.result.won ? '' : 'card-danger'}`}>
            <div class="card-header">
              <h2
                class="card-title"
                style={`color: ${battle.result.won ? 'var(--jade)' : 'var(--cinnabar)'}`}
              >
                {battle.result.won
                  ? 'ชนะศึก!'
                  : battle.result.choice === 'retreat'
                    ? 'ถอยทัพเป็นระเบียบ'
                    : 'พ่ายศึก'}
              </h2>
              <span class="zh-icon" style="font-size: 24px; color: var(--cinnabar)">
                {battle.result.won ? '勝' : battle.result.choice === 'retreat' ? '退' : '敗'}
              </span>
            </div>
            <div style="font-size: 15px; font-weight: 600">{battle.result.summaryText}</div>
            {battle.result.rewardsText && (
              <div
                style={`font-size: 14px; font-weight: 700; color: ${
                  battle.result.won ? 'var(--jade)' : 'var(--cinnabar)'
                }`}
              >
                {battle.result.rewardsText}
              </div>
            )}
            <button
              type="button"
              class="btn btn-primary"
              style="margin-top: 6px"
              onClick={() => onAction({ type: 'battle_dismiss' })}
            >
              ดำเนินการต่อ
            </button>
          </section>
        )}
      </div>
    </div>
  );
}
