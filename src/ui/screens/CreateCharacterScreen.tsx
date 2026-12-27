import { useState } from 'preact/hooks';
import { CITIES_DATA, TRAITS_DATA } from '../../engine/data';
import {
  generateName,
  generateRandomPlayer,
  getHomeCityForRegion,
  getPlayerBannerChoices,
  isBannerForbidden,
  isNameBlocked,
  type EthnicityId,
  type GenderId,
  type OccupationId,
} from '../../engine/names';
import type { PlayerProfile, RegionId } from '../../engine/types';
import { FlagPlayer, PlayerPortrait } from '../svg/SvgAssets';

const DIFF_TH: Record<string, string> = {
  easy: 'ง่าย',
  medium: 'กลาง',
  hard: 'ยาก',
  very_hard: 'ยากมาก',
};

const ETH_SUMMARY: Record<EthnicityId, { pros: string; cons: string }> = {
  han_south: {
    pros: 'เพาะปลูก +15%, พัฒนาเมือง −15%',
    cons: 'ขอเลื่อนยศราชสำนักใช้ผลงาน ×2.0, ช่วงต้นถูกกดภาษี',
  },
  han_north: {
    pros: 'ตีอาวุธถูก −15%, เกณฑ์ทหาร −10%, ทนหนาว',
    cons: 'ขอเลื่อนยศราชสำนักใช้ผลงาน ×1.5, ที่นาอุดมน้อยกว่าทางใต้',
  },
  semu: {
    pros: 'ความนิยมเริ่มต้น +5, ภาษีการค้า +20%, ขอเลื่อนยศ ×1.2',
    cons: 'ขวัญทหารฮั่นเริ่มต้นต่ำกว่าเล็กน้อย, ต้องรักษาสมดุลการค้า',
  },
  mongol: {
    pros: 'ขวัญทหารม้า +15, ขอเลื่อนยศราชสำนัก ×1.0, ยศเริ่มง่าย',
    cons: 'ความนิยมชาวฮั่นเริ่มต้น −15, เสี่ยงต่อต้านหากเก็บภาษีหนัก',
  },
};

const OCC_SUMMARY: Record<OccupationId, string> = {
  fallen_scholar: 'ผลงาน +10 · ความนิยม +10 · ฎีกาขอเลื่อนยศได้ผลงาน ×1.3',
  ex_officer: 'ทหารหอกบ้าน +15 · อาวุธ +15 · กำลังรบฐาน +10%',
  poor_merchant: 'เงิน +80 · ข้าว +20 · ส่วนต่างตลาดเหลือ 4% (ซื้อถูก/ขายแพงขึ้น)',
  hunter: 'ธนูและล่าสัตว์คล่องแคล่ว · โบนัสพลธนูและลาดตระเวนในถิ่นทุรกันดาร',
};

export function CreateCharacterScreen(props: {
  onBackToTitle: () => void;
  onStartGame: (profile: PlayerProfile, seed: number) => void;
  onDiceSound: () => void;
  onTapSound: () => void;
}) {
  const { onBackToTitle, onStartGame, onDiceSound, onTapSound } = props;

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [rngState, setRngState] = useState<number>(() => (Date.now() >>> 0) || 1351);

  const [ethnicity, setEthnicity] = useState<EthnicityId>('han_south');
  const [gender, setGender] = useState<GenderId>('male');
  const [portraitIdx, setPortraitIdx] = useState<0 | 1>(0);
  const [occupation, setOccupation] = useState<OccupationId>('fallen_scholar');
  const [region, setRegion] = useState<RegionId>('jiangnan');

  const [nameTh, setNameTh] = useState<string>('หลินจื้อหย่วน');
  const [nameZh, setNameZh] = useState<string>('林志遠');
  const [sublineTh, setSublineTh] = useState<string | undefined>(undefined);
  const [banner, setBanner] = useState<string>('林');
  const [customMode, setCustomMode] = useState<boolean>(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const safeBanners = getPlayerBannerChoices();

  const rollFor = (eth: EthnicityId, g: GenderId) => {
    const res = generateName({
      ethnicity: eth,
      gender: g,
      role: 'player',
      rngState,
      prevFullNameTh: nameTh,
    });
    setRngState(res.nextRng);
    setNameTh(res.nameTh);
    setNameZh(res.nameZh);
    setSublineTh(res.sublineTh);
    setBanner(res.banner);
    setCustomMode(false);
    setNameError(null);
  };

  const handleSelectEthnicity = (eth: EthnicityId) => {
    onTapSound();
    setEthnicity(eth);
    rollFor(eth, gender);
  };

  const handleSelectGender = (g: GenderId) => {
    onTapSound();
    setGender(g);
    rollFor(ethnicity, g);
  };

  const handleRollName = () => {
    onDiceSound();
    rollFor(ethnicity, gender);
  };

  const handleRandomAll = () => {
    onDiceSound();
    const { profile, nextRng } = generateRandomPlayer(rngState, nameTh);
    setRngState(nextRng);
    setEthnicity(profile.ethnicity);
    setGender(profile.gender);
    setPortraitIdx(profile.portraitIdx ?? 0);
    setOccupation(profile.occupation);
    setRegion(profile.region);
    setNameTh(profile.nameTh);
    setNameZh(profile.nameZh);
    setSublineTh(profile.sublineTh);
    setBanner(profile.banner);
    setCustomMode(false);
    setNameError(null);
  };

  const handleNameChange = (val: string) => {
    setNameTh(val);
    setCustomMode(true);
    if (!val.trim()) {
      setNameError('กรุณาใส่ชื่อตัวละคร');
    } else if (isNameBlocked(val, '')) {
      setNameError('ชื่อนี้ซ้ำกับบุคคลประวัติศาสตร์ (NPC§3) กรุณาเลือกชื่ออื่น');
    } else {
      setNameError(null);
    }
  };

  const handleFinish = () => {
    const cleanName = nameTh.trim();
    if (!cleanName) {
      setNameError('กรุณาใส่ชื่อตัวละคร');
      setStep(2);
      return;
    }
    if (isNameBlocked(cleanName, customMode ? '' : nameZh)) {
      setNameError('ชื่อนี้ซ้ำกับบุคคลประวัติศาสตร์ กรุณาเปลี่ยนชื่อ');
      setStep(2);
      return;
    }
    const finalBanner = isBannerForbidden(banner) ? (safeBanners[0]?.banner ?? '林') : banner;
    const profile: PlayerProfile = {
      nameTh: cleanName,
      nameZh: customMode ? finalBanner : nameZh,
      banner: finalBanner,
      sublineTh,
      ethnicity,
      gender,
      portraitIdx,
      occupation,
      region,
      homeCity: getHomeCityForRegion(region),
    };
    onStartGame(profile, (rngState ^ 0x51a7) >>> 0);
  };

  const ethObj = TRAITS_DATA.ethnicities.find((e) => e.id === ethnicity)!;
  const occObj = TRAITS_DATA.occupations.find((o) => o.id === occupation)!;
  const regObj = CITIES_DATA.regions.find((r) => r.id === region)!;

  return (
    <div class="create-screen">
      <header class="create-header">
        <button
          type="button"
          class="btn btn-secondary"
          style="width: auto; min-height: 36px; padding: 4px 10px; font-size: 13px"
          onClick={() => {
            onTapSound();
            if (step === 1) onBackToTitle();
            else setStep((step - 1) as 1 | 2);
          }}
        >
          ← {step === 1 ? 'หน้าปก' : 'ย้อนกลับ'}
        </button>
        <div class="create-title">สร้างตัวละคร · ขั้น {step}/3</div>
        <button
          type="button"
          class="btn btn-secondary"
          style="width: auto; min-height: 36px; padding: 4px 10px; font-size: 13px"
          onClick={handleRandomAll}
        >
          สุ่มทั้งหมด
        </button>
      </header>

      <div class="step-dots" aria-hidden="true">
        <span class={`step-dot ${step >= 1 ? 'active' : ''}`}>1. ชาติพันธุ์</span>
        <span class={`step-dot ${step >= 2 ? 'active' : ''}`}>2. ชื่อ · หน้า · อาชีพ</span>
        <span class={`step-dot ${step >= 3 ? 'active' : ''}`}>3. ภูมิภาค</span>
      </div>

      <div class="main-scroll">
        {/* STEP 1: Ethnicity */}
        {step === 1 && (
          <>
            <section class="card">
              <h2 class="card-title">เลือกชาติพันธุ์ (4 ชนชั้นในราชวงศ์หยวน)</h2>
              <p class="card-sub" style="margin-top: 2px">
                แต่ละชาติพันธุ์มีทั้งข้อดีและข้อเสียต่อเศรษฐกิจ การทหาร และการเลื่อนยศ
              </p>
            </section>

            {TRAITS_DATA.ethnicities.map((e) => {
              const id = e.id as EthnicityId;
              const active = ethnicity === id;
              const sum = ETH_SUMMARY[id];
              return (
                <button
                  key={id}
                  type="button"
                  class={`select-card ${active ? 'active' : ''}`}
                  onClick={() => handleSelectEthnicity(id)}
                >
                  <div class="select-card-row">
                    <PlayerPortrait
                      ethnicity={id}
                      gender={gender}
                      variant={portraitIdx}
                      className="portrait-sm"
                    />
                    <div style="flex: 1; text-align: left">
                      <div style="display: flex; justify-content: space-between; align-items: baseline">
                        <strong style="font-size: 16px">{e.th}</strong>
                        <span class="zh-icon" style="font-size: 14px; color: var(--ink-muted)">
                          {id === 'han_south' ? '南人' : id === 'han_north' ? '漢人' : id === 'semu' ? '色目' : '蒙古'}
                        </span>
                      </div>
                      <div style="font-size: 13px; color: var(--jade); margin-top: 4px">
                        ข้อดี: {sum.pros}
                      </div>
                      <div style="font-size: 13px; color: var(--cinnabar); margin-top: 2px">
                        ข้อเสีย: {sum.cons}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}

            <button
              type="button"
              class="btn btn-primary"
              onClick={() => {
                onTapSound();
                setStep(2);
              }}
            >
              ถัดไป: เลือกชื่อ ภาพตัวละคร และอาชีพ →
            </button>
          </>
        )}

        {/* STEP 2: Gender, Portrait, Name, Banner, Occupation */}
        {step === 2 && (
          <>
            <section class="card">
              <div class="card-header">
                <h2 class="card-title">เพศ และภาพตัวละคร ({ethObj.th})</h2>
                <div class="mode-row" style="width: auto">
                  {(['male', 'female'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      class={`mode-btn ${gender === g ? 'active' : ''}`}
                      style="padding: 4px 12px"
                      onClick={() => handleSelectGender(g)}
                    >
                      {g === 'male' ? 'ชาย' : 'หญิง'}
                    </button>
                  ))}
                </div>
              </div>

              <div class="portrait-picker">
                {([0, 1] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    class={`portrait-choice ${portraitIdx === v ? 'active' : ''}`}
                    onClick={() => {
                      onTapSound();
                      setPortraitIdx(v);
                    }}
                  >
                    <PlayerPortrait
                      ethnicity={ethnicity}
                      gender={gender}
                      variant={v}
                      className="portrait-md"
                    />
                    <span style="font-size: 12px; font-weight: 700">แบบที่ {v + 1}</span>
                  </button>
                ))}
              </div>
              {gender === 'female' && (
                <div class="card-sub" style="margin-top: 4px">
                  ตัวละครหญิงมีค่าสถิติเท่าตัวละครชายทุกประการ พร้อมบันทึกพงศาวดารเปิดเรื่องเฉพาะ
                </div>
              )}
            </section>

            <section class="card">
              <div class="card-header">
                <h2 class="card-title">ชื่อ และธงประจำตัว</h2>
                <button
                  type="button"
                  class="btn btn-secondary"
                  style="width: auto; min-height: 36px; padding: 4px 10px; font-size: 13px"
                  onClick={handleRollName}
                >
                  สุ่มชื่อ
                </button>
              </div>

              <div class="name-row">
                <FlagPlayer banner={banner} />
                <div style="flex: 1">
                  <input
                    type="text"
                    class="text-input"
                    value={nameTh}
                    maxLength={32}
                    aria-label="ชื่อตัวละคร"
                    onInput={(e) => handleNameChange((e.target as HTMLInputElement).value)}
                  />
                  <div class="card-sub" style="margin-top: 2px">
                    <span class="zh-icon">{nameZh}</span>
                    {sublineTh ? ` · ${sublineTh}` : ''}
                  </div>
                </div>
              </div>
              {nameError && <div style="font-size: 13px; color: var(--cinnabar); font-weight: 700">{nameError}</div>}

              <div style="margin-top: 6px">
                <div class="card-sub" style="margin-bottom: 4px">
                  เลือกอักษรธงประจำตระกูล (ไม่ซ้ำธง 7 ก๊กหลัก):
                </div>
                <div class="banner-grid">
                  {safeBanners.map((b) => (
                    <button
                      key={b.banner}
                      type="button"
                      class={`banner-chip ${banner === b.banner ? 'active' : ''}`}
                      title={`${b.surnameTh} (${b.surnameZh})`}
                      onClick={() => {
                        onTapSound();
                        setBanner(b.banner);
                      }}
                    >
                      <span class="zh-icon">{b.banner}</span>
                    </button>
                  ))}
                </div>
              </div>
            </section>

            <section class="card">
              <h2 class="card-title">อาชีพเดิม (โบนัสเริ่มต้น)</h2>
              <div style="display: flex; flex-direction: column; gap: 6px">
                {TRAITS_DATA.occupations.map((o) => {
                  const id = o.id as OccupationId;
                  const active = occupation === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      class={`select-card ${active ? 'active' : ''}`}
                      style="padding: 8px 10px"
                      onClick={() => {
                        onTapSound();
                        setOccupation(id);
                      }}
                    >
                      <div style="text-align: left">
                        <strong>{o.th}</strong>
                        <div style="font-size: 12px; color: var(--ink-muted); margin-top: 2px">
                          {OCC_SUMMARY[id]}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <button
              type="button"
              class="btn btn-primary"
              disabled={Boolean(nameError)}
              onClick={() => {
                onTapSound();
                setStep(3);
              }}
            >
              ถัดไป: เลือกภูมิภาคเริ่มต้น →
            </button>
          </>
        )}

        {/* STEP 3: Region & Summary */}
        {step === 3 && (
          <>
            <section class="card">
              <h2 class="card-title">เลือกภูมิภาคเริ่มต้น (7 ภูมิภาค)</h2>
              <p class="card-sub">ความอุดมสมบูรณ์ สินค้าถิ่น ภัยพิบัติ และความยากต่างกันในแต่ละภาค</p>
            </section>

            {CITIES_DATA.regions.map((r) => {
              const id = r.id as RegionId;
              const active = region === id;
              return (
                <button
                  key={id}
                  type="button"
                  class={`select-card ${active ? 'active' : ''}`}
                  style="padding: 9px 10px"
                  onClick={() => {
                    onTapSound();
                    setRegion(id);
                  }}
                >
                  <div style="display: flex; justify-content: space-between; align-items: baseline; width: 100%">
                    <strong style="font-size: 15px">{r.th}</strong>
                    <span style="font-size: 12px; color: var(--ink-muted)">
                      อุดม ×{r.fertility} · หมู่บ้าน: {DIFF_TH[r.difficulty_village] ?? r.difficulty_village} · ขยาย: {DIFF_TH[r.difficulty_expand] ?? r.difficulty_expand}
                    </span>
                  </div>
                  {id === 'central_plains' && (
                    <div style="font-size: 12px; color: var(--cinnabar); text-align: left; margin-top: 2px">
                      ปี 1351 มีภารกิจซ่อมเขื่อนเก่าฮวงโหในใบไม้ผลิ!
                    </div>
                  )}
                </button>
              );
            })}

            <section class="card" style="background: var(--paper-deep)">
              <div class="card-header">
                <h2 class="card-title">สรุปตัวละครก่อนเริ่มศักราช 1351</h2>
                <FlagPlayer banner={banner} />
              </div>
              <div class="select-card-row">
                <PlayerPortrait
                  ethnicity={ethnicity}
                  gender={gender}
                  variant={portraitIdx}
                  className="portrait-sm"
                />
                <div style="font-size: 13px; line-height: 1.5">
                  <div>
                    <strong>{nameTh}</strong> <span class="zh-icon">({nameZh})</span>
                  </div>
                  <div>
                    {ethObj.th} · {gender === 'male' ? 'ชาย' : 'หญิง'} · {occObj.th}
                  </div>
                  <div>ภูมิภาค: {regObj.th} (ความอุดม ×{regObj.fertility})</div>
                </div>
              </div>
            </section>

            <button type="button" class="btn btn-primary" onClick={handleFinish}>
              เริ่มศักราช ค.ศ. 1351
            </button>
          </>
        )}
      </div>
    </div>
  );
}
