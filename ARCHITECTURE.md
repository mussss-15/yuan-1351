# ARCHITECTURE — เกมปลายหยวน

อ้างอิงต้นฉบับใน `docs/source/` ด้วยตัวย่อ: **BP** = yuan-blueprint, **GR** = yuan-graphic-blueprint, **NPC** = yuan-npc-blueprint, **AU** = yuan-audio-spec
รหัส `A-xx` อยู่ใน `AUDIT_DECISIONS.md` ทุกข้อในหมวด 1–2 และ 5–7 ที่ต้นฉบับไม่ได้ระบุถือเป็น [ASSUMED] ตาม A-01

## 1. Tech Stack

| ส่วน | เลือก | เหตุผล |
|---|---|---|
| ภาษา | TypeScript `strict` | ตาราง JSON เยอะ ต้องให้ type จับคีย์ผิด |
| Build | Vite | เว็บ static ไม่มี backend |
| UI | Preact + CSS ธรรมดา (custom properties จาก GR§2) | จอเป็นฟอร์มและแถบ ไม่ต้องใช้ game engine |
| ภาพ | SVG inline | ธง ฉาก และหน้าเป็นเวกเตอร์แบนอยู่แล้ว ห้าม Canvas/WebGL ในเฟส 1–3 |
| ออฟไลน์ | PWA (vite-plugin-pwa) precache แอป ฟอนต์ เสียงของเฟสนั้น | เปิดครั้งแรกแล้วเล่นไม่ต่อเน็ตได้ |
| ฟอนต์ | self-host Trirong, Sarabun, Noto Serif TC 900 (subset เฉพาะอักษรที่ใช้) | ห้ามดึงจาก CDN เพราะออฟไลน์จะพัง |
| เก็บข้อมูล | IndexedDB (เซฟ) / localStorage (ตั้งค่าเสียง) | AU§9 ข้อ 6: ค่าเสียงไม่ผูกกับเซฟ |
| เสียง | Web Audio API ตรง ๆ ไม่ใช้ไลบรารี | ต้องคุมจุดวน คิว และ duck เอง |
| เทสต์ | Vitest / Playwright ถ่ายจอ 390×844 | |
| ตรวจข้อมูล | JSON Schema + Ajv | |

ล็อกเวอร์ชันใน `package-lock.json` ห้ามเพิ่ม state manager, UI kit หรือ audio library

**จอ:** ออกแบบที่ 390×844 รองรับกว้าง 360–430 จอใหญ่กว่านั้นจัดกลาง กว้างสุด 430 ใช้ `100dvh` + `env(safe-area-inset-*)` แถบบนกับ 5 แท็บล่างติดจอ เนื้อหากลางเลื่อนได้ ปุ่มไม่ต่ำกว่า 44px

## 2. โครงโฟลเดอร์

```
docs/source/     ต้นฉบับ 4 ไฟล์ (อ่านอย่างเดียว)
docs/mockups/    ภาพร่างจอ 11 ภาพ + ui-src/ ต้นทาง SVG 15 จอ (ห้ามเอาเลขในภาพมาใช้แทนตาราง)
data/            JSON ล้วน + data/schema/ ไม่มีตรรกะ
scripts/         validate-data, gen-placeholder-audio
src/engine/      กติกา ฟังก์ชันบริสุทธิ์ ห้าม import DOM, audio, ui, Date, Math.random
src/audio/       ผู้เล่นเสียง รับ "รหัสเหตุการณ์" เท่านั้น
src/ui/          Preact ห้ามคำนวณกติกา ห้ามมีตัวเลขสมดุล
src/platform/    IndexedDB, ไฟล์ส่งออก/นำเข้า, vibration, visibility
tests/data/      ตรวจ data
tests/acceptance/phaseN/   ข้อสอบแยกตามเฟส
```

ทิศการ import: `ui → engine, audio, platform` / `engine → data` / `audio → data` ย้อนทางไม่ได้

**สัญญาของ engine**
- `applyAction(state, action) → { state, events }` สำหรับช่วง B
- `endSeason(state) → { state, report, events }` สำหรับช่วง C ลำดับตาม BP§3 ตายตัว
- `forecast(state) → report` เรียกโค้ดช่วง C ตัวเดียวกัน แต่อากาศปกติ ไม่มีโจร และ**ไม่ขยับ rng จริง**
- state เป็น JSON ล้วน ไม่แก้ของเดิม (immutable)
- `events` เป็นรหัสเหตุการณ์ (เช่น `season_ended`, `famine`, `raid_defended`) UI ใช้เขียนข้อความ audio ใช้หาเสียงจากตาราง engine ห้ามรู้จักรหัสเสียง
- ทุกตัวเลขใน `report` มี `breakdown: {key, value}[]` เพื่อให้แตะดูที่มาได้ (BP§23)

## 3. PRNG seed เดียว

1. อัลกอริทึม **mulberry32** สถานะคือ uint32 ตัวเดียว เก็บใน `state.rngState`
2. ทั้งเกมมีลำดับสุ่มเส้นเดียว ห้ามสร้าง rng ย่อย ห้าม `Math.random()` ใน `src/engine`
3. สุ่มเฉพาะตอน `applyAction` / `endSeason` ห้ามสุ่มตอน render หรือ forecast
4. ห้ามวนสุ่มจากลำดับ key ของ object ให้เรียงตามรหัสก่อนเสมอ
5. ผลที่ผู้เล่นเห็นก่อนตัดสินใจ (คนมาสมัคร ลางอากาศ ข่าวกรอง) ต้องสุ่มแล้วเก็บลง state ทันที โหลดใหม่จึงได้คนเดิม (NPC§10 ข้อ 7)
6. `randInt(a,b)` รวมปลายทั้งสอง = `a + floor(next() * (b-a+1))`
7. ของที่ไม่ใช่กติกา (สลับแบบเสียง ระดับเสียง ±4%, จอสร้างตัวละครก่อนมีเซฟ) ใช้ `Math.random()` แยก ห้ามแตะ `rngState`

เลขตรวจ: seed 1351 ห้าค่าแรก = `0.27692430187, 0.35469340626, 0.59181139478, 0.16021210630, 0.57736123982`

## 4. การปัดเศษ (BP§0 ข้อ 7)

| ของ | ตอนคำนวณ | ตอนแสดง |
|---|---|---|
| ข้าว เงิน วัสดุ ทรัพยากรทุกชนิด | เก็บทศนิยม ห้ามปัดระหว่างทาง | `Math.round` |
| แรงงาน W ชาวนา ที่นา | เก็บทศนิยม | ปัดแบบเศษมากสุดได้ก่อน ให้ 5 ภาครวมกันเท่ายอด |
| พลเรือน ทหาร | `floorSafe` **ครั้งเดียว** ท้ายขั้นที่เปลี่ยนค่า | จำนวนเต็ม |
| กำลังโจร | คูณให้ครบทุกตัวก่อน แล้ว `floorSafe` ครั้งเดียว | จำนวนเต็ม |
| ค่า 0–100 | เก็บทศนิยม ตัดขอบทุกครั้งที่เปลี่ยน | `Math.round` |
| อัตราส่วนรบ | เก็บทศนิยม | 2 ตำแหน่ง |

`floorSafe(x) = Math.floor(x + 1e-9)` กันเลขลอยตัวตกขอบ

- **ข้อสอบ 1:** ชาวนาต้องเป็น 147.7 ห้ามปัดเป็น 147 ภาษี 472.64 → 473, โควตา 94.53 → 95, ข้าวหลวง 378.11 → 378, ชาวบ้าน 1,890.56 → 1,891 เลขที่แสดงบวกกันเกินยอด 1 หน่วยได้ ห้าม "แก้" ให้ลงตัว
- **NPC ข้อ 5:** 33 × 1.36 = 44.88 → 44 และ 33 × 1.36 × 1.25 = 56.1 → 56 ถ้าปัดเป็น 44 ก่อนคูณจะได้ 55 ซึ่งผิด

## 5. Save / Load

```ts
interface SaveFile {
  format: 'yuan-save';
  version: number;        // เริ่ม 1 เพิ่มเมื่อโครง state เปลี่ยน
  dataHash: string;       // hash ของ data/ ตอนเซฟ ต่างกัน = เตือน ไม่บล็อก
  savedAt: string;
  checksum: string;       // ของ state
  state: GameState;
}
interface GameState {
  seed: number; rngState: number;
  year: number; season: 0|1|2|3; elapsed: number; stage: 1|2|3|4|5|6;
  player: { nameTh; nameZh; banner; gender; ethnicity; occupation; region; homeCity };
  civilians: number; soldiers: Record<UnitId, number>; discipline: number;
  stock: Record<ResourceId, number>;      // civ_grain กับ royal_grain แยกคีย์เสมอ
  land: number; crop: CropYear;           // พืช A ค่าดูแล อากาศ ลาง ส่วนที่เกี่ยวแล้ว
  laborPct: [number, number, number, number, number]; miningMode; craftMode;
  policy: { grainTax; tradeTax; relief; quota };
  buildings: Record<BuildingId, number>; silverSpent: Record<BuildingId, number>;
  buildQueue: BuildJob[]; commandsLeft: number; counters: Record<string, number>;
  approval: number; loyalty: number; prestige: number; merit: number;
  history: { tradeTaxLast4: number[]; grainTaxThisYear: number; defaultsInRow: number };
  chronicle: ChronicleEntry[]; lastReport: SeasonReport | null;
  outcome: null | { kind: string; cause: string };
}
```

- เฟสถัดไป**เพิ่มฟิลด์พร้อมเพิ่ม version** ห้ามใส่ฟิลด์เปล่าของระบบที่ยังไม่มี
- `migrations[n]` แปลง n → n+1 ต่อกันเป็นทอด version ใหม่กว่าโปรแกรม = ปฏิเสธพร้อมบอกเหตุผล ห้ามเดา
- เซฟอัตโนมัติท้ายทุกฤดู เก็บ 3 ช่องล่าสุด เขียนใน transaction เดียว ส่งออกเป็น `.json` ตอนนำเข้าตรวจ format → checksum → schema → migrate ผิดขั้นไหนเซฟเดิมต้องไม่หาย
- เรียก `navigator.storage.persist()` หลังเซฟแรก เบราว์เซอร์ลบ IndexedDB ได้ จึงต้องมีปุ่มส่งออกไฟล์ตั้งแต่เฟส 1
- เกณฑ์ผ่าน: เซฟ → โหลด → สั่งเหมือนเดิม ต้องได้ state เท่ากันทุกไบต์

## 6. เพลงวนไม่สะดุดบนมือถือ

**ปัญหา:** AAC เติมความเงียบหัวท้าย และแต่ละเบราว์เซอร์ตัดออกไม่เท่ากัน `<audio loop>` จึงสะดุด การวัดค่า delay ตายตัวก็ใช้ข้ามเบราว์เซอร์ไม่ได้

**วิธีที่ใช้: เผื่อขอบเป็นคลื่นเดียวกัน**
1. ลูปยาว L ให้ export WAV เป็น `[0.5 วิท้ายของลูป] + [ลูปเต็ม L] + [0.5 วิแรกของลูป]` แล้วค่อยเข้ารหัส AAC
2. เล่นผ่าน `decodeAudioData` → `AudioBufferSourceNode` ตั้ง `loop = true`, `loopStart = 0.25`, `loopEnd = 0.25 + L`
3. เนื้อเสียงรอบจุดวนเป็นคลื่นที่ซ้ำคาบ L ตัวถอดรหัสเลื่อนไปกี่มิลลิวินาทีก็ยังต่อสนิท ตราบใดที่เลื่อนไม่เกิน 0.25 วิ
4. L เก็บใน audio manifest เป็นจำนวน sample ห้ามคำนวณจาก `buffer.duration`

**กฎประกอบ**
- เล่น 2 รอบแล้วเงียบ 40–70 วิ (AU§3): ตั้งเวลาหยุดด้วยนาฬิกาของ AudioContext ห้ามใช้ `setTimeout` คุมจังหวะ
- เข้าศึกแล้วกลับเพลงเดิม: จำ offset ในลูปแล้ว `start(0, loopStart + offset)`
- หน่วยความจำ: เพลงสเตอริโอ 120 วิ ที่ 48 kHz กิน RAM ราว 46 MB ถอดด้วย OfflineAudioContext 32 kHz เหลือราว 31 MB และเก็บเพลงที่ถอดแล้วไม่เกิน 2 เพลง
- `mus_battle` สองชั้น: เริ่มสอง source ด้วย `start(t)` ค่าเดียวกัน แล้วคุมด้วย gain
- ปลดล็อกเสียงที่การแตะครั้งแรก / `visibilitychange` ซ่อน → `suspend()` กลับมา → `resume()` + จาง 0.5 วิ / สถานะ `interrupted` ของ iOS ให้รอแตะครั้งถัดไป
- โหมดเงียบ iOS: ตั้ง `navigator.audioSession.type = 'ambient'` ถ้ามี ห้ามใช้ทริก `<audio>` เงียบเพื่อหนีสวิตช์ เพราะผิด AU§9 ข้อ 4
- เว็บตรวจไม่ได้ว่าผู้เล่นเปิดเพลงของตัวเองอยู่ (AU§9 ข้อ 3) จึงข้าม / Safari บน iOS ไม่มี `navigator.vibrate` ให้ข้ามเงียบ ๆ
- โหลดหรือถอดไฟล์ไม่ได้ = เงียบ + `console.warn` ครั้งเดียว ห้าม throw ถึงเกม

**ยังไม่ได้ทดสอบบนเครื่องจริง** ต้องฟังรอยต่อบน iOS Safari และ Android Chrome ก่อนเคลมว่าใช้ได้

## 7. เสียงชั่วคราว
`scripts/gen-placeholder-audio` สังเคราะห์ WAV ตามรหัสจริง + เลขแบบ (`ui_tap_01.wav`) ความยาวตาม AU§5 แต่ละรายการใน manifest มี `source: "placeholder" | "final"` เปลี่ยนเป็นไฟล์จริงโดยวางไฟล์แล้วแก้ค่านี้ ห้ามแตะโค้ด
