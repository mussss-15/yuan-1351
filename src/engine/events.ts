import eventsData from '../../data/events.json';
import { mulberry32Step } from './rng';
import type { ActiveEventModal, GameState, RegionId, TownsfolkRole } from './types';

export const TOWNSFOLK_QUOTES: Record<string, readonly string[]> = {
  refugee: [
    'คนมาอีกแล้วขอรับ ข้านับหัวได้ แต่นับข้าวให้พอไม่ได้',
    'พวกเขาถามว่าที่นี่รับคนไหม ข้าบอกว่าต้องถามท่าน',
    'มีทั้งคนแก่ เด็ก และคนที่ยังจับจอบไหว ท่านจะเลือกอย่างไร',
    'ปิดประตูก็ได้ขอรับ แต่คนหิวที่อยู่นอกประตูไม่ได้หายไปไหน',
  ],
  market_up: [
    'ข้าวขึ้นอีกแล้ว ซื้อวันนี้หรือบ่นพรุ่งนี้ก็เลือกเอา',
    'อย่ามองหน้าข้า ข้าก็ซื้อมาแพง',
    'ราคานี้ข้าให้ถึงสิ้นฤดู หลังจากนั้นใครจะรู้',
    'ของมีน้อยลง ปากคนไม่ได้น้อยลงตาม',
  ],
  caravan_arrived: [
    'ของถึงครบ ค่าเดินทางก็ครบ ตามที่ตกลง',
    'ข้ากลับมาพร้อมเงินของท่าน และชีวิตของข้า ซึ่งข้าพอใจทั้งสองอย่าง',
    'ได้มา {เงิน} ตำลึง นับต่อหน้าข้าได้เลย',
    'ทางรอบนี้เรียบดี อย่าเพิ่งคิดว่ารอบหน้าจะเรียบ',
  ],
  caravan_raided: [
    'ของหายไป {มูลค่า} ข้ายังอยู่ นั่นคือข่าวดีเดียวที่มี',
    'คนของท่านสู้แล้ว แต่พวกนั้นมีมากกว่า',
    'ข้าขอไม่เล่ารายละเอียด ตัวเลขอยู่ในบัญชีแล้ว',
    'ทางสายนั้นกินของเราไป {มูลค่า}',
  ],
  caravan_blocked: [
    'ด่านปิดแล้วท่าน ล่อของข้าบินไม่ได้',
    'สองฤดูไม่มีของเข้าออก เตรียมใจและเตรียมคลังไว้',
    'มีทางอ้อม แต่เป็นทางอ้อมที่ไม่มีใครกลับมาเล่า ข้าไม่ไป',
    'ภูเขาตัดสินใจแทนเราแล้ว',
  ],
  weapon_inspect: [
    'หอกพวกนี้คงไว้ไล่หมูป่า ข้าเชื่อท่าน แต่ความเชื่อมีราคา',
    'บัญชีของข้าเขียนอย่างหนึ่ง ยุ้งของท่านอาจเขียนอีกอย่าง',
    'ไม่ต้องรีบ ข้ามีเวลาเปิดดูทุกประตู',
    'คนซื่อไม่กลัวการตรวจ ท่านดูซีดนิดหน่อยนะ',
  ],
  corrupt: [
    'เงินไม่ได้หายขอรับ มันแค่ไปพักที่บ้านข้าน้อย',
    'ตัวเลขมันคลาดกันเอง ข้าน้อยก็ตกใจไม่แพ้ท่าน',
    'จะสอบก็ได้ขอรับ แต่ท่านว่างขนาดนั้นเชียวหรือ',
    'ใครเขาก็ทำกัน ข้าน้อยแค่ทำเรียบร้อยกว่า',
  ],
  plague: [
    'แยกคนป่วยออกก่อน แล้วค่อยสวด',
    'อาตมาเห็นแบบนี้มาสองหมู่บ้านแล้ว หมู่บ้านที่รอดปิดทางก่อน',
    'การกักคนทำให้เขาโกรธ การไม่กักทำให้เขาเงียบ',
    'ท่านต้องเลือกเอง อาตมาแค่ช่วยฝัง',
  ],
};

export function pickTownsfolkQuote(
  key: string,
  lastIdxMap: Record<string, number>,
  seedNum: number,
): { text: string; idx: number } {
  const arr = TOWNSFOLK_QUOTES[key] ?? ['...'];
  const prev = lastIdxMap[key] ?? -1;
  let idx = Math.abs(seedNum) % arr.length;
  if (idx === prev && arr.length > 1) {
    idx = (idx + 1) % arr.length;
  }
  return { text: arr[idx]!, idx };
}

export function buildEventModal(state: GameState, eventId: string): ActiveEventModal | null {
  const P = state.civilians;
  const seed = state.elapsed * 31 + state.seed;

  if (eventId === 'EV_WEAPON') {
    const q = pickTownsfolkQuote('weapon_inspect', state.events.lastQuoteIdx, seed);
    const bribeSilver = Math.round(P * 0.12);
    const watchBonus = (state.buildings.watchtower ?? 0) * 10;
    const hunterBonus = state.player.occupation === 'hunter' ? 15 : 0;
    const hidePct = Math.min(95, 45 + watchBonus + hunterBonus);
    return {
      id: 'EV_WEAPON',
      title: 'กองตรวจอาวุธ',
      narrative: 'ข้าหลวงมาพร้อมบัญชีและเกวียนเปล่า เขาได้ยินว่าหมู่บ้านนี้มีของคมมากกว่าจอบ',
      speakerRole: 'inspector' as TownsfolkRole,
      speakerName: 'ขุนนางตรวจอาวุธ 達魯花赤',
      speakerQuote: q.text,
      quoteKey: 'weapon_inspect',
      quoteIdx: q.idx,
      choices: [
        {
          id: 'bribe',
          label: `จ่ายเงิน ${bribeSilver} ตำลึง และมอบอาวุธ 25%`,
          detail: 'ปิดเรื่องเงียบ ภักดีไม่ลด',
          disabled: state.stock.silver + 1e-9 < bribeSilver,
        },
        {
          id: 'hide',
          label: `ซ่อนอาวุธ (โอกาสสำเร็จ ${hidePct}%)`,
          detail: 'พลาดเสียอาวุธ 50% และภักดี −15',
        },
        {
          id: 'kill',
          label: 'ฆ่าปิดปาก — ประกาศกบฏทันที!',
          detail: 'เปลี่ยนเป็นสถานะ C (กบฏอิสระ) ทัพปราบจะมาใน 2 ฤดู',
        },
      ],
    };
  }

  if (eventId === 'EV_BLACKLIST') {
    const q = pickTownsfolkQuote('weapon_inspect', state.events.lastQuoteIdx, seed);
    const backPay = Math.round(Math.max(40, P * 0.15));
    return {
      id: 'EV_BLACKLIST',
      title: 'ขึ้นบัญชีดำ',
      narrative: 'ภาษีหลวงค้างสองปีติด ชื่อของท่านถูกเขียนด้วยหมึกแดง พ่อค้าเริ่มไม่รับตราของท่าน',
      speakerRole: 'inspector' as TownsfolkRole,
      speakerName: 'ขุนนางตรวจอาวุธ 達魯花赤',
      speakerQuote: q.text,
      quoteKey: 'weapon_inspect',
      quoteIdx: q.idx,
      choices: [
        {
          id: 'pay_back',
          label: `จ่ายภาษีย้อนหลัง (${backPay} ตำลึง)`,
          detail: 'ปลดบัญชีดำ มูลค่าการค้ากลับปกติ ภักดี +10',
          disabled: state.stock.silver + 1e-9 < backPay,
        },
        {
          id: 'rebel',
          label: 'ไม่จ่าย — ประกาศกบฏทันที',
          detail: 'เปลี่ยนเป็นสถานะ C ปลดภาษีหลวงทั้งหมด',
        },
        {
          id: 'endure',
          label: 'ยอมติดบัญชีดำไปก่อน',
          detail: 'มูลค่าการค้า −30% จนกว่าจะจ่ายย้อนหลังหรือกบฏ',
        },
      ],
    };
  }

  if (eventId === 'EV_REFUGEE') {
    const q = pickTownsfolkQuote('refugee', state.events.lastQuoteIdx, seed);
    return {
      id: 'EV_REFUGEE',
      title: 'คลื่นผู้ลี้ภัย',
      narrative: 'คนหอบลูกจูงหลานมาออที่ประตู พวกเขาไม่มีข้าวติดมือมา',
      speakerRole: 'village_head' as TownsfolkRole,
      speakerName: 'ผู้ใหญ่บ้าน 里正',
      speakerQuote: q.text,
      quoteKey: 'refugee',
      quoteIdx: q.idx,
      choices: [
        { id: 'accept_all', label: `รับหมด (+${Math.round(P * 0.2)} คน)`, detail: 'ข้าวชาวบ้านไม่เพิ่ม · ภักดี −3' },
        { id: 'select_workers', label: `คัดเฉพาะวัยแรงงาน (+${Math.round(P * 0.08)} คน)`, detail: 'ความนิยม −3' },
        { id: 'close_gates', label: 'ปิดประตูไม่รับ', detail: 'กำลังโจรปล้น +50% นาน 2 ฤดู' },
      ],
    };
  }

  if (eventId === 'EV_RIOT') {
    const q = pickTownsfolkQuote('refugee', state.events.lastQuoteIdx, seed);
    const grainCost = Math.round(P * 0.3);
    return {
      id: 'EV_RIOT',
      title: 'จลาจลปล้นยุ้ง',
      narrative: 'ชาวบ้านถือคบมายืนหน้ายุ้งหลวง ไม่มีใครตะโกน นั่นแย่กว่าตะโกน',
      speakerRole: 'village_head' as TownsfolkRole,
      speakerName: 'ผู้ใหญ่บ้าน 里正',
      speakerQuote: q.text,
      quoteKey: 'refugee',
      quoteIdx: q.idx,
      choices: [
        {
          id: 'distribute',
          label: `เปิดยุ้งแจกข้าว (${grainCost} หน่วย) + งดภาษีปีนี้`,
          detail: 'ความนิยม +12 · ภาษีข้าวปีนี้เป็น 0%',
          disabled: state.stock.royal_grain + 1e-9 < grainCost,
        },
        {
          id: 'suppress',
          label: 'ส่งทหารเข้าปราบ',
          detail: `พลเรือน −4% (~${Math.round(P * 0.04)} คน) · ความนิยม −6 · สงบ 4 ฤดู`,
        },
      ],
    };
  }

  if (eventId === 'EV_CANAL') {
    const q = pickTownsfolkQuote('weapon_inspect', state.events.lastQuoteIdx, seed);
    const paySilver = Math.round(P * 0.08);
    return {
      id: 'EV_CANAL',
      title: 'แรงงานขุดคลอง',
      narrative: 'ทางการเกณฑ์คนไปขุดลำน้ำฮวงโห คนที่ไปแล้วเมื่อก่อนยังกลับมาไม่ครบ',
      speakerRole: 'inspector' as TownsfolkRole,
      speakerName: 'ขุนนางตรวจอาวุธ 達魯花赤',
      speakerQuote: q.text,
      quoteKey: 'weapon_inspect',
      quoteIdx: q.idx,
      choices: [
        { id: 'send_labor', label: 'ส่งแรงงาน 10% หนึ่งฤดู', detail: 'แรงงานลด 10% ฤดูนี้ · ภักดี +4' },
        {
          id: 'pay_silver',
          label: `จ่ายเงินแทน (${paySilver} ตำลึง)`,
          detail: 'ไม่เสียแรงงาน ภักดีคงเดิม',
          disabled: state.stock.silver + 1e-9 < paySilver,
        },
        { id: 'resist', label: 'ขัดขืนไม่ส่งคน', detail: 'ภักดี −12' },
      ],
    };
  }

  if (eventId === 'EV_PLAGUE') {
    const q = pickTownsfolkQuote('plague', state.events.lastQuoteIdx, seed);
    const qSilver = Math.round(P * 0.05);
    return {
      id: 'EV_PLAGUE',
      title: 'โรคระบาด',
      narrative: 'บ้านท้ายหมู่บ้านไม่เปิดประตูมาสามวัน วันนี้ข้างบ้านเขาก็เริ่มไอ',
      speakerRole: 'monk' as TownsfolkRole,
      speakerName: 'พระพเนจร 遊僧',
      speakerQuote: q.text,
      quoteKey: 'plague',
      quoteIdx: q.idx,
      choices: [
        {
          id: 'quarantine',
          label: `กักพื้นที่และเผาผ้า (จ่าย ${qSilver} ตำลึง)`,
          detail: 'พลเรือนลดเพียง 2%',
          disabled: state.stock.silver + 1e-9 < qSilver,
        },
        { id: 'ignore', label: 'ปล่อยตามยถากรรม', detail: 'พลเรือนลด 8%' },
      ],
    };
  }

  if (eventId === 'EV_CORRUPT') {
    const q = pickTownsfolkQuote('corrupt', state.events.lastQuoteIdx, seed);
    const gain = Math.round(state.stock.silver * 0.08);
    const lose = Math.round(state.stock.silver * 0.15);
    return {
      id: 'EV_CORRUPT',
      title: 'ขุนนางโกง',
      narrative: 'บัญชีคลังกับของในคลังไม่ตรงกัน เสมียนบอกว่าหนูกินเงินได้',
      speakerRole: 'clerk' as TownsfolkRole,
      speakerName: 'เสมียน 貪吏',
      speakerQuote: q.text,
      quoteKey: 'corrupt',
      quoteIdx: q.idx,
      choices: [
        {
          id: 'investigate',
          label: `สอบสวนด้วยตัวเอง (1 คำสั่ง · ได้คืน +${gain} ตำลึง)`,
          detail: 'ตาม A-51: คิด 8% ของเงินในคลังตอนนี้',
          disabled: state.commandsLeft < 1,
        },
        {
          id: 'ignore',
          label: `ปล่อยผ่าน (เสีย −${lose} ตำลึง)`,
          detail: 'ตาม A-51: เสีย 15% ของเงินในคลังตอนนี้',
        },
      ],
    };
  }

  return null;
}

/**
 * Evaluate eligible Phase 3 ready events at end of season (BP§21 priority queue, max 1 choice event).
 * AUDIT (e): NEVER enqueue status === 'missing' events (EV_DECREE, EV_STRONGMAN, EV_ENVOY, EV_SHARE).
 */
export function rollNextSeasonEvent(
  state: GameState,
  standingSoldiersCount: number,
  hadShortfallRatio: number,
): { eventId: string | null; nextRng: number } {
  let rng = state.rngState;
  const cd = state.events.cooldowns;
  const P = Math.max(1, state.civilians);

  // Ordered strictly by BP§21 priority_order:
  // (2) riot_famine -> (3) weapon_inspect_blacklist -> (6) refugees -> (7) other (canal, plague, corrupt)
  const candidates: Array<{ id: string; chance: number }> = [];

  if (state.approval < 20 || hadShortfallRatio > 0.15) {
    if ((cd.EV_RIOT ?? 0) <= 0) candidates.push({ id: 'EV_RIOT', chance: 0.4 });
  }

  if (state.politics.status !== 'C' && state.politics.missedQuotaStreak >= 2 && !state.politics.blacklisted) {
    candidates.push({ id: 'EV_BLACKLIST', chance: 1.0 });
  }

  if (
    (state.politics.status === 'A' || state.politics.status === 'B') &&
    (standingSoldiersCount > P * 0.05 || state.stock.weapons > P * 0.08) &&
    state.loyalty < 45 &&
    (cd.EV_WEAPON ?? 0) <= 0
  ) {
    let chance = 0.25;
    if (state.player.ethnicity === 'han_south') chance *= 1.3;
    if (state.politics.equippedTitles.includes('hidden_fang_wolf')) chance *= 1.3;
    candidates.push({ id: 'EV_WEAPON', chance: Math.min(0.85, chance) });
  }

  if (state.approval >= 45 && (state.market.regionalSurge > 0 || state.year >= 1352) && (cd.EV_REFUGEE ?? 0) <= 0) {
    candidates.push({ id: 'EV_REFUGEE', chance: 0.35 });
  }

  if (
    state.year < 1356 &&
    state.politics.status !== 'C' &&
    (['central_plains', 'north', 'jiangnan'] as RegionId[]).includes(state.player.region) &&
    (cd.EV_CANAL ?? 0) <= 0
  ) {
    candidates.push({ id: 'EV_CANAL', chance: 0.15 });
  }

  if (
    ((state.season === 1 && (state.player.region === 'mid_yangtze' || state.player.region === 'jiangnan')) ||
      state.events.epidemicBoostSeasons > 0) &&
    (cd.EV_PLAGUE ?? 0) <= 0
  ) {
    const chance = 0.12 + (state.events.epidemicBoostSeasons > 0 ? 0.25 : 0);
    candidates.push({ id: 'EV_PLAGUE', chance: Math.min(0.7, chance) });
  }

  if (state.stock.silver > P * 1.0 && (cd.EV_CORRUPT ?? 0) <= 0) {
    candidates.push({ id: 'EV_CORRUPT', chance: 0.15 });
  }

  for (const c of candidates) {
    // Double-check data/events.json status === 'ready'
    const def = eventsData.events.find((e) => e.id === c.id);
    if (!def || def.status !== 'ready') continue;
    const [u, nextR] = mulberry32Step(rng);
    rng = nextR;
    if (u < c.chance) {
      return { eventId: c.id, nextRng: rng };
    }
  }

  return { eventId: null, nextRng: rng };
}

export function getRegionalDisasterForRegion(region: RegionId, season: number): string | null {
  if (region === 'central_plains') return 'DS_FLOOD';
  if (region === 'southeast_coast') return 'DS_TYPHOON';
  if (region === 'north') return season === 3 ? 'DS_BLIZZARD' : 'DS_LOCUST';
  if (region === 'northwest') return 'DS_LOCUST';
  if (region === 'mid_yangtze' || region === 'jiangnan') return 'DS_EPIDEMIC';
  if (region === 'sichuan_yunnan') return 'DS_LANDSLIDE';
  return null;
}
