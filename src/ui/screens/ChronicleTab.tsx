import { useRef } from 'preact/hooks';
import { SEASON_SHORT_TH, TEXT_PHASE1, getEthnicity, getOccupation, getRegion } from '../../engine/data';
import type { GameState } from '../../engine/types';
import type { AudioSettings, SaveSlotMeta } from '../../platform/storage';
import { FlagPlayer, FlagYuan, PlayerPortrait } from '../svg/SvgAssets';

export function ChronicleTab(props: {
  state: GameState;
  slots: SaveSlotMeta[];
  audioSettings: AudioSettings;
  onLoadSlot: (slot: SaveSlotMeta) => void;
  onExport: () => void;
  onImportFile: (file: File) => void;
  onRestart: () => void;
  onToggleAudio: (key: keyof AudioSettings) => void;
}) {
  const { state, slots, audioSettings, onLoadSlot, onExport, onImportFile, onRestart, onToggleAudio } = props;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const eth = getEthnicity(state.player.ethnicity);
  const occ = getOccupation(state.player.occupation);
  const reg = getRegion(state.player.region);

  const toggles: Array<{ key: keyof AudioSettings; label: string; desc: string }> = [
    { key: 'muteAll', label: 'ปิดเสียงทั้งหมด', desc: TEXT_PHASE1.ui.SND_ALL },
    { key: 'music', label: 'ดนตรี', desc: TEXT_PHASE1.ui.SND_MUSIC },
    { key: 'sfx', label: 'เสียงประกอบ', desc: TEXT_PHASE1.ui.SND_SFX },
    { key: 'vibration', label: 'สั่น', desc: TEXT_PHASE1.ui.SND_VIB },
  ];

  return (
    <div class="main-scroll">
      {/* Player identity card (Phase 1 premade: p_nan00 + 元 + 林 flags) */}
      <section class="card">
        <div style="display: flex; gap: 10px; align-items: center">
          <PlayerPortrait />
          <div style="flex: 1; min-width: 0">
            <div style="font-family: 'Trirong', serif; font-size: 18px; font-weight: 700">
              {state.player.nameTh}{' '}
              <span class="zh-icon" style="font-size: 16px; color: var(--cinnabar)">
                {state.player.nameZh}
              </span>
            </div>
            <div class="card-sub">
              {eth.th} · {occ.th} · {reg.th}
            </div>
            <div class="card-sub">อยู่ใต้ธงราชวงศ์หยวน (เฟส 1)</div>
          </div>
          <div style="display: flex; gap: 4px; align-items: center">
            <FlagYuan />
            <FlagPlayer />
          </div>
        </div>
      </section>

      {/* Chronicle Entries (A-48) */}
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">บันทึกพงศาวดาร</h2>
          <span class="card-sub">บันทึกอัตโนมัติ</span>
        </div>
        {state.chronicle.length === 0 ? (
          <div class="card-sub">ยังไม่มีเหตุการณ์ใหญ่ (จะจดเมื่อเกิดโจรปล้น, คนอดตาย หรือรอดอากาศหายนะ)</div>
        ) : (
          state.chronicle.slice(0, 20).map((entry, i) => (
            <div
              key={`${entry.year}-${entry.season}-${entry.code}-${i}`}
              style="display: flex; gap: 10px; border-bottom: 1px solid var(--border-soft); padding-bottom: 6px"
            >
              <span class="zh-icon" aria-hidden="true" style="font-size: 24px; color: var(--cinnabar)">
                {entry.iconZh}
              </span>
              <p style="margin: 0; font-size: 14px; line-height: 1.45">{entry.text}</p>
            </div>
          ))
        )}
      </section>

      {/* Save / Load / Export / Import */}
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">เซฟ</h2>
          <span class="card-sub">อัตโนมัติทุกฤดู เก็บ 3 ฤดู</span>
        </div>
        {slots.length === 0 ? (
          <div class="card-sub">ยังไม่มีเซฟอัตโนมัติ (เซฟครั้งแรกหลังจบฤดูแรก)</div>
        ) : (
          slots.map((slot) => (
            <div
              key={slot.slotId}
              style="display: flex; justify-content: space-between; align-items: center; gap: 8px; min-height: 46px; border-bottom: 1px solid var(--border-soft); padding-bottom: 4px"
            >
              <span style="font-size: 14px">
                <b>
                  {SEASON_SHORT_TH[slot.season]} ค.ศ. {slot.year}
                </b>
                <br />
                <span class="card-sub">
                  พลเรือน {slot.civilians.toLocaleString()} · ข้าวชาวบ้าน {slot.civGrain.toLocaleString()}
                </span>
              </span>
              <button type="button" class="btn btn-primary btn-compact" onClick={() => onLoadSlot(slot)}>
                โหลด
              </button>
            </div>
          ))
        )}

        <div class="btn-grid-2" style="margin-top: 4px">
          <button type="button" class="btn btn-compact" onClick={onExport}>
            ส่งออกไฟล์
          </button>
          <button type="button" class="btn btn-compact" onClick={() => fileInputRef.current?.click()}>
            นำเข้าไฟล์
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            style="display: none"
            onChange={(e) => {
              const f = (e.target as HTMLInputElement).files?.[0];
              if (f) onImportFile(f);
              (e.target as HTMLInputElement).value = '';
            }}
          />
        </div>
        <button type="button" class="btn btn-compact" onClick={onRestart}>
          เริ่มเกมใหม่ (ใบไม้ผลิ 1351)
        </button>
      </section>

      {/* Audio Settings (4 switches per AU§2) */}
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">เสียง</h2>
          <span class="card-sub">จำไว้กับเครื่อง ไม่ผูกกับเซฟ</span>
        </div>
        {toggles.map((t) => {
          const checked = audioSettings[t.key];
          return (
            <button
              key={t.key}
              type="button"
              role="switch"
              aria-checked={checked}
              class="switch-row"
              onClick={() => onToggleAudio(t.key)}
            >
              <div>
                <div>{t.label}</div>
                <div class="card-sub">{t.desc}</div>
              </div>
              <span class={`switch-pill ${checked ? 'on' : 'off'}`}>{checked ? 'เปิด' : 'ปิด'}</span>
            </button>
          );
        })}
      </section>
    </div>
  );
}
