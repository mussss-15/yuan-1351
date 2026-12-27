export function LockedTab(props: { kind: 'map' | 'politics' }) {
  const isMap = props.kind === 'map';
  return (
    <div class="main-scroll">
      <section class="card" style="text-align: center; padding: 24px 16px; gap: 10px">
        <div class="zh-icon" aria-hidden="true" style="font-size: 48px; color: var(--ink-muted)">
          {isMap ? '圖' : '政'}
        </div>
        <h2 class="card-title" style="font-size: 20px">
          {isMap ? 'แผนที่ท้องถิ่นและกองทัพ (ยังไม่ปลดล็อก)' : 'การเมืองและราชสำนัก (ยังไม่ปลดล็อก)'}
        </h2>
        <p style="margin: 0; font-size: 14px; color: var(--ink-muted)">
          {isMap
            ? 'เปิดใช้งานในเฟส 2 (แผนที่ท้องถิ่น 10 จุด และการรบ 2 จังหวะ) ในเฟส 1 นี้ดูแลเศรษฐกิจและป้องกันโจรปล้นหมู่บ้านเป็นหลัก'
            : 'เปิดใช้งานในเฟส 3 (สถานะขุนนาง/กบฏ เลือกโควตา อีเวนต์ และการทูต) ปัจจุบันโควตาภาษีหลวงฤดูใบไม้ร่วงล็อกที่ "ส่งครบ" และบันทึกภักดี/ผลงานไว้เบื้องหลัง'}
        </p>
      </section>
    </div>
  );
}
