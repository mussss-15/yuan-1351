import type { SaveSlotMeta } from '../../platform/storage';
import { TitleArt } from '../svg/SvgAssets';

export function TitleScreen(props: {
  latestSlot: SaveSlotMeta | null;
  onNewGame: () => void;
  onContinue: (slot: SaveSlotMeta) => void;
  onQuickStart: () => void;
}) {
  const { latestSlot, onNewGame, onContinue, onQuickStart } = props;

  return (
    <div class="title-screen">
      <div class="title-hero">
        <TitleArt />
      </div>

      <div class="title-actions">
        {latestSlot && (
          <button
            type="button"
            class="btn btn-primary"
            onClick={() => onContinue(latestSlot)}
          >
            เล่นต่อ · {latestSlot.save.state.player.nameTh} (ค.ศ. {latestSlot.year})
          </button>
        )}

        <button
          type="button"
          class={`btn ${latestSlot ? 'btn-secondary' : 'btn-primary'}`}
          onClick={onNewGame}
        >
          เริ่มเกมใหม่ (สร้างตัวละคร 3 ขั้น)
        </button>

        <button
          type="button"
          class="btn btn-secondary"
          onClick={onQuickStart}
        >
          เริ่มเร็ว · แนะนำมือใหม่ (หลินจื้อหย่วน · เจียงหนาน)
        </button>

        <div class="title-foot">
          ปลายหยวน ค.ศ. 1351–1370 · เฟส 3 (การเมือง · ตลาด · เหตุการณ์ · สร้างตัวละคร)
        </div>
      </div>
    </div>
  );
}
