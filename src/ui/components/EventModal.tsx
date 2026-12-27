import type { ActiveEventModal, GameAction } from '../../engine/types';
import { TownsfolkPortrait } from '../svg/SvgAssets';

export function EventModal(props: {
  event: ActiveEventModal;
  onAction: (action: GameAction) => void;
}) {
  const { event, onAction } = props;

  return (
    <div class="sheet-backdrop">
      <div class="sheet-panel" role="dialog" aria-label={event.title}>
        <div class="card-header">
          <strong style="font-size: 17px; color: var(--ink)">
            <span class="zh-icon" style="margin-right: 6px; color: var(--cinnabar)">事</span>
            {event.title}
          </strong>
        </div>

        <div class="npc-blurb" style="margin: 6px 0">
          <TownsfolkPortrait role={event.speakerRole} label={event.speakerName} className="portrait-sm" />
          <div>
            <div style="font-size: 12px; font-weight: 700; color: var(--ink-muted)">
              {event.speakerName}
            </div>
            <div style="font-size: 14px; font-style: italic">“{event.speakerQuote}”</div>
          </div>
        </div>

        <p style="font-size: 14px; margin: 4px 0 10px">{event.narrative}</p>

        <div style="display: flex; flex-direction: column; gap: 8px">
          {event.choices.map((c, idx) => (
            <button
              key={c.id}
              type="button"
              disabled={c.disabled}
              class={`btn ${idx === 0 ? 'btn-primary' : 'btn-secondary'}`}
              style="flex-direction: column; align-items: flex-start; text-align: left; padding: 10px 12px; height: auto"
              onClick={() => onAction({ type: 'resolve_event_choice', choiceId: c.id })}
            >
              <span style="font-weight: 700; font-size: 14px">{c.label}</span>
              <span style="font-size: 12px; opacity: 0.85; font-weight: 400">{c.detail}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
