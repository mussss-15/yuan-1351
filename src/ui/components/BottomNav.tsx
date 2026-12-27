export type TabId = 'economy' | 'develop' | 'map' | 'politics' | 'chronicle';

interface TabItem {
  id: TabId;
  zh: string;
  th: string;
  locked?: boolean;
}

const TABS: TabItem[] = [
  { id: 'economy', zh: '糧', th: 'เศรษฐกิจ' },
  { id: 'develop', zh: '工', th: 'พัฒนา' },
  { id: 'map', zh: '圖', th: 'แผนที่', locked: true },
  { id: 'politics', zh: '政', th: 'การเมือง', locked: true },
  { id: 'chronicle', zh: '史', th: 'พงศาวดาร' },
];

export function BottomNav(props: { active: TabId; onSelect: (tab: TabId) => void }) {
  return (
    <nav class="bottom-nav" aria-label="เมนูหลัก">
      {TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          class={`nav-btn ${props.active === t.id ? 'active' : ''} ${t.locked ? 'locked' : ''}`}
          aria-current={props.active === t.id ? 'page' : undefined}
          onClick={() => props.onSelect(t.id)}
        >
          <span class="zh-icon" aria-hidden="true">
            {t.zh}
          </span>
          <span>{t.th}</span>
        </button>
      ))}
    </nav>
  );
}
