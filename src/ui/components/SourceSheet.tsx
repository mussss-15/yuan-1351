import type { SourceInspectPayload } from './TopBar';

function formatBreakdownVal(value: number, kind?: 'add' | 'mul' | 'base' | 'total'): string {
  if (kind === 'mul') return `×${value.toFixed(2)}`;
  if (kind === 'add') {
    if (value > 0) return `+${value.toLocaleString()}`;
    if (value < 0) return `−${Math.abs(value).toLocaleString()}`;
    return '0';
  }
  return value.toLocaleString();
}

export function SourceSheet(props: { payload: SourceInspectPayload; onClose: () => void }) {
  const { payload, onClose } = props;
  return (
    <div class="sheet-backdrop" role="dialog" aria-modal="true" aria-label={payload.title} onClick={onClose}>
      <div class="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div class="sheet-header">
          <h2 class="sheet-title">{payload.title}</h2>
          <button type="button" class="sheet-close" onClick={onClose}>
            ปิด
          </button>
        </div>
        <div class="main-scroll">
          <p style="margin: 0; font-size: 14px; color: var(--ink-muted)">{payload.description}</p>
          <section class="card">
            {payload.items.map((item) => (
              <div
                key={item.key}
                class="row-kv"
                style={
                  item.kind === 'total'
                    ? 'border-top: 2px solid var(--ink); padding-top: 6px; margin-top: 2px; font-weight: 700;'
                    : 'border-bottom: 1px solid var(--border-soft); padding-bottom: 4px;'
                }
              >
                <div>
                  <div>{item.label}</div>
                  {item.detail && <div class="card-sub">{item.detail}</div>}
                </div>
                <span
                  class={
                    item.kind === 'add'
                      ? item.value > 0
                        ? 'val-pos'
                        : item.value < 0
                          ? 'val-neg'
                          : 'val-strong'
                      : 'val-strong'
                  }
                >
                  {formatBreakdownVal(item.value, item.kind)}
                </span>
              </div>
            ))}
          </section>
          {payload.footnote && <div class="card-sub">{payload.footnote}</div>}
          <div class="card-sub">จอแสดงจำนวนเต็ม ผลรวมอาจคลาดกัน 1 หน่วยจากการปัดเศษ</div>
        </div>
      </div>
    </div>
  );
}
