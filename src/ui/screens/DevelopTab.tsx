import { BUILDINGS_DATA, CONSTANTS, TEXT_PHASE1 } from '../../engine/data';
import { computeGranaryCap, computeWorkforce, getBuildingCost, totalSoldiers } from '../../engine/engine';
import type { BuildingId, GameAction, GameState } from '../../engine/types';

const STAGE1_IDS: readonly BuildingId[] = ['granary', 'irrigation', 'wall', 'barracks'];
const STAGE2_IDS: readonly BuildingId[] = [...STAGE1_IDS, 'market', 'watchtower', 'workshop'];
const STAGE3_IDS: readonly BuildingId[] = [...STAGE2_IDS, 'mine_smelter', 'armory', 'stable'];

export function DevelopTab(props: { state: GameState; onAction: (action: GameAction) => void }) {
  const { state, onAction } = props;
  const W = computeWorkforce(state.civilians, totalSoldiers(state), state.policy.relief);
  const buildWorkers = Math.round((W * state.laborPct[4]) / 100);

  const unlockedIds: readonly BuildingId[] =
    state.stage >= 3 ? STAGE3_IDS : state.stage >= 2 ? STAGE2_IDS : STAGE1_IDS;

  const descFor = (id: BuildingId): string => {
    switch (id) {
      case 'granary': {
        const curCap = Math.round(computeGranaryCap(state.civilians, state.buildings.granary));
        const nextCap = Math.round(computeGranaryCap(state.civilians, state.buildings.granary + 1));
        return `ความจุยุ้งหลวง ${curCap.toLocaleString()} → ${nextCap.toLocaleString()} · เน่าเสีย −0.5%`;
      }
      case 'irrigation':
        return TEXT_PHASE1.ui.B_IRRIG;
      case 'wall':
        return TEXT_PHASE1.ui.B_WALL;
      case 'barracks':
        return 'ปลดหน่วยขั้น 2 (พลหอก-โล่, หน้าไม้) · วินัยเริ่ม +5 ต่อระดับ · เงื่อนไขขึ้นขั้น 2';
      case 'market':
        return 'ปลดพืชเงินสด · รายได้การค้า +15% ต่อระดับ · เพดานตลาด D สูงขึ้น';
      case 'watchtower':
        return 'ระดับ 1 ปลดทางเลือกก่อนรบโจรและเห็นกลยุทธ์เด่นศัตรู · ระดับ 3 เห็นครบ 3 ตัวเลข';
      case 'workshop':
        return 'ผลผลิตหัตถกรรม (เงินและตีอาวุธ) +20% ต่อระดับ';
      case 'mine_smelter':
        return 'ผลผลิตไม้-แร่และเหล็ก +25% ต่อระดับ';
      case 'armory':
        return 'คุณภาพทัพ (Q) +0.05 ต่อระดับ (ใช้ในศึก 2 จังหวะ)';
      case 'stable':
        return 'ปลดล็อกทหารม้า (ม้าลาดตระเวน / ม้าหอก) · ผลิตม้าศึก +5 ตัว/ฤดู ต่อระดับ';
    }
  };

  const stage2PopOk = state.civilians >= 1500;
  const stage2WallOk = state.buildings.wall >= 1;
  const stage2BarracksOk = state.buildings.barracks >= 1;

  const stage3Node10Ok = state.localMap.ownedNodes.includes(10);
  const stage3CountOk = state.localMap.ownedNodes.length >= 6;
  const stage3PrestigeOk = state.prestige >= 20;

  return (
    <div class="main-scroll">
      {/* Construction Queue */}
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">คิวก่อสร้าง</h2>
          <span class="card-sub">แรงก่อสร้าง {buildWorkers} คน/ฤดู</span>
        </div>
        {state.buildQueue.length === 0 ? (
          <div class="card-sub">ยังไม่มีงานก่อสร้างในคิว</div>
        ) : (
          state.buildQueue.map((job) => {
            const def = BUILDINGS_DATA.buildings.find((b) => b.id === job.buildingId)!;
            const pct = job.laborRequired > 0 ? Math.min(100, Math.round((job.laborDone / job.laborRequired) * 100)) : 100;
            return (
              <div key={`${job.buildingId}-${job.targetLevel}`} style="display: flex; flex-direction: column; gap: 4px">
                <div class="row-kv">
                  <span>
                    {def.th} ระดับ {job.targetLevel} · แรง {Math.round(job.laborDone)}/{Math.round(job.laborRequired)}
                  </span>
                  <span class="val-strong">เหลือ {job.seasonsLeft} ฤดู</span>
                </div>
                <div class="bar-track">
                  <div class="bar-fill-gold" style={`width: ${pct}%`} />
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Stage Promotion Checklist */}
      {state.stage === 1 && (
        <section class="card">
          <div class="card-header">
            <h2 class="card-title">ขึ้นขั้น 2 ป้อม</h2>
            <span class="card-sub">
              {state.stage2UpgradeSeasonsLeft > 0
                ? `กำลังยกฐานะ! เหลือ ${state.stage2UpgradeSeasonsLeft} ฤดู`
                : 'ใช้ 2 ฤดูหลังครบ · ปลดตลาด/หอลาดตระเวน/โรงช่าง'}
            </span>
          </div>
          <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; font-size: 13px; text-align: center">
            <div>
              {stage2PopOk ? '☑' : '☐'} ประชากร
              <br />
              <b class={stage2PopOk ? 'val-pos' : 'val-neg'}>{state.civilians.toLocaleString()}/1,500</b>
            </div>
            <div>
              {stage2WallOk ? '☑' : '☐'} กำแพง
              <br />
              <b class={stage2WallOk ? 'val-pos' : 'val-neg'}>{state.buildings.wall}/1</b>
            </div>
            <div>
              {stage2BarracksOk ? '☑' : '☐'} ค่ายทหาร
              <br />
              <b class={stage2BarracksOk ? 'val-pos' : 'val-neg'}>{state.buildings.barracks}/1</b>
            </div>
          </div>
        </section>
      )}

      {state.stage === 2 && (
        <section class="card">
          <div class="card-header">
            <h2 class="card-title">ขึ้นขั้น 3 เมืองอำเภอ</h2>
            <span class="card-sub">มีผลทันทีเมื่อครบ · ปลดโรงหลอม/คลังอาวุธ/คอกม้า</span>
          </div>
          <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; font-size: 13px; text-align: center">
            <div>
              {stage3Node10Ok ? '☑' : '☐'} ที่ว่าการอำเภอ
              <br />
              <b class={stage3Node10Ok ? 'val-pos' : 'val-neg'}>{stage3Node10Ok ? 'ครองแล้ว' : 'ยังไม่ครอง'}</b>
            </div>
            <div>
              {stage3CountOk ? '☑' : '☐'} จุดท้องถิ่น
              <br />
              <b class={stage3CountOk ? 'val-pos' : 'val-neg'}>{state.localMap.ownedNodes.length}/6 จุด</b>
            </div>
            <div>
              {stage3PrestigeOk ? '☑' : '☐'} บารมี
              <br />
              <b class={stage3PrestigeOk ? 'val-pos' : 'val-neg'}>{Math.round(state.prestige)}/20</b>
            </div>
          </div>
        </section>
      )}

      {state.stage >= 3 && (
        <section class="card">
          <div class="card-header">
            <h2 class="card-title">ขั้น 3 เมืองอำเภอ (สูงสุดในเฟส 2)</h2>
            <span class="card-sub">การตีเมืองแม่ขึ้นขั้น 4 เปิดในเฟส 4</span>
          </div>
          <div class="card-sub">
            ครองจุดท้องถิ่นแล้ว {state.localMap.ownedNodes.length}/10 จุด · บารมี {Math.round(state.prestige)} · โจรปล้นจะสู้แบบรบ 2 จังหวะ
          </div>
        </section>
      )}

      {/* Unlocked Buildings for Current Stage (A-02, A-04) */}
      {unlockedIds.map((id) => {
        const def = BUILDINGS_DATA.buildings.find((b) => b.id === id)!;
        const lv = state.buildings[id] ?? 0;
        const inQueue = state.buildQueue.some((j) => j.buildingId === id);
        const cost = getBuildingCost(state, id);
        const atMax = lv >= cost.maxLevel;
        const silverShort = Math.max(0, Math.ceil(cost.silver - state.stock.silver));
        const matShort = Math.max(0, Math.ceil(cost.materials - state.stock.materials));
        const canBuild = !inQueue && !atMax && state.commandsLeft >= 1 && silverShort === 0 && matShort === 0;
        const upkeep = Math.round((state.silverSpent[id] ?? 0) * CONSTANTS.building_rules.upkeep_of_silver_spent.v);

        return (
          <section key={id} class="card">
            <div style="display: flex; gap: 10px; align-items: flex-start">
              <span class="zh-icon" aria-hidden="true" style="font-size: 28px; color: var(--cinnabar); padding-top: 2px">
                {def.zh}
              </span>
              <div style="flex: 1; min-width: 0">
                <div class="card-header">
                  <strong style="font-size: 16px">{def.th}</strong>
                  <span class="card-sub">
                    {inQueue
                      ? 'กำลังสร้าง'
                      : lv > 0
                        ? `ระดับ ${lv}/${cost.maxLevel}`
                        : 'ยังไม่มี'}
                  </span>
                </div>
                <div style="font-size: 13px; line-height: 1.4; margin: 2px 0">{descFor(id)}</div>
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 4px">
                  <div style="font-size: 13px; line-height: 1.35">
                    {!atMax && !inQueue && (
                      <div>
                        <b>
                          เงิน {Math.round(cost.silver)} · วัสดุ {Math.round(cost.materials)} · {cost.seasons} ฤดู
                        </b>
                      </div>
                    )}
                    {lv > 0 && <div class="card-sub">ค่าบำรุง ~{upkeep} เงิน/ฤดู</div>}
                    {!atMax && !inQueue && (silverShort > 0 || matShort > 0) && (
                      <div style="color: var(--cinnabar)">
                        {silverShort > 0 ? `เงินขาด ${silverShort} ` : ''}
                        {matShort > 0 ? `วัสดุขาด ${matShort}` : ''}
                      </div>
                    )}
                    {!atMax && !inQueue && silverShort === 0 && matShort === 0 && state.commandsLeft < 1 && (
                      <div style="color: var(--cinnabar)">คำสั่งหมดแล้ว</div>
                    )}
                  </div>

                  <div style="display: flex; gap: 6px; flex: none">
                    {lv > 0 && (
                      <button
                        type="button"
                        class="btn btn-compact"
                        onClick={() => onAction({ type: 'demolish_building', buildingId: id })}
                      >
                        รื้อ
                      </button>
                    )}
                    <button
                      type="button"
                      class={`btn btn-compact ${canBuild ? 'btn-primary' : ''}`}
                      disabled={!canBuild}
                      onClick={() => onAction({ type: 'start_build', buildingId: id })}
                    >
                      {inQueue ? 'อยู่ในคิว' : atMax ? `เต็มขั้น ${state.stage}` : lv > 0 ? 'อัปเกรด · 1 คำสั่ง' : 'สร้าง · 1 คำสั่ง'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
