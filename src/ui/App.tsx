import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { applyAction, createInitialState, endSeason, forecast, getPreEndWarnings } from '../engine/engine';
import type { GameAction, GameState, PlayerProfile, SeasonReport } from '../engine/types';
import {
  exportSaveToFile,
  importSaveFromFile,
  listAutoSlots,
  loadAudioSettings,
  saveAudioSettings,
  saveAutoSlot,
  type AudioSettings,
  type SaveSlotMeta,
} from '../platform/storage';
import { onVisibilityChange } from '../platform/device';
import { YuanAudioEngine } from '../audio/audioEngine';
import { TopBar, type SourceInspectPayload } from './components/TopBar';
import { BottomNav, type TabId } from './components/BottomNav';
import { SourceSheet } from './components/SourceSheet';
import { SetTaxSheet } from './components/SetTaxSheet';
import { SetActionSheet } from './components/SetActionSheet';
import { MarketSheet } from './components/MarketSheet';
import { EventModal } from './components/EventModal';
import { TitleScreen } from './screens/TitleScreen';
import { CreateCharacterScreen } from './screens/CreateCharacterScreen';
import { EconomyTab } from './screens/EconomyTab';
import { DevelopTab } from './screens/DevelopTab';
import { LocalMapTab } from './screens/LocalMapTab';
import { PoliticsTab } from './screens/PoliticsTab';
import { BattleScreen } from './screens/BattleScreen';
import { ChronicleTab } from './screens/ChronicleTab';
import {
  ChiefCaptureModal,
  DefeatScreen,
  End12Screen,
  RaidPreBattleModal,
  RaidScreen,
  SummaryScreen,
  WarnScreen,
} from './screens/FlowScreens';

type ScreenMode = 'title' | 'create' | 'game';

type FlowModal =
  | null
  | { kind: 'warn' }
  | { kind: 'summary'; report: SeasonReport }
  | { kind: 'raid'; report: SeasonReport };

export function App() {
  const [screen, setScreen] = useState<ScreenMode>('title');
  const [state, setState] = useState<GameState>(() => createInitialState(1351));
  const [activeTab, setActiveTab] = useState<TabId>('economy');
  const [openSheet, setOpenSheet] = useState<null | 'tax' | 'actions' | 'market'>(null);
  const [inspectPayload, setInspectPayload] = useState<SourceInspectPayload | null>(null);
  const [flow, setFlow] = useState<FlowModal>(null);
  const [slots, setSlots] = useState<SaveSlotMeta[]>([]);
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() => loadAudioSettings());
  const [toast, setToast] = useState<string | null>(null);

  const audioRef = useRef<YuanAudioEngine | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    const audio = new YuanAudioEngine(audioSettings, import.meta.env.BASE_URL);
    audioRef.current = audio;

    const unlock = () => {
      if (screen === 'title' || screen === 'create') {
        audio.unlockAndStartTitle();
      } else {
        audio.unlockAndStart(state.season);
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    const unsubVis = onVisibilityChange((visible) => audio.handleVisibility(visible));

    listAutoSlots().then((loaded) => {
      setSlots(loaded);
    });

    return () => {
      window.removeEventListener('pointerdown', unlock);
      unsubVis();
      audio.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Duck music when an EventModal is visible (AU§6 event_card)
  const eventModalVisible =
    screen === 'game' &&
    !flow &&
    !state.pendingRaidChoice &&
    !state.pendingBattle &&
    !state.pendingChiefChoice &&
    Boolean(state.pendingEvent);

  useEffect(() => {
    if (eventModalVisible) {
      audioRef.current?.enterEventCardAudio();
    } else {
      audioRef.current?.exitEventCardAudio();
    }
  }, [eventModalVisible]);

  const fc = useMemo(() => forecast(state), [state]);
  const warnings = useMemo(() => getPreEndWarnings(state), [state]);
  const regionIsHorse =
    state.player.region === 'north' ||
    state.player.region === 'northwest' ||
    state.player.region === 'central_plains';

  const enterGameWithState = (nextState: GameState) => {
    setState(nextState);
    setFlow(null);
    setOpenSheet(null);
    setActiveTab('economy');
    setScreen('game');
    audioRef.current?.exitBattleAudio();
    audioRef.current?.setGameMusicContext({
      season: nextState.season,
      stage: nextState.stage,
      hasFamine: false,
    });
  };

  const handleStartCustomGame = (profile: PlayerProfile, seed: number) => {
    audioRef.current?.playUiEvent('ui_confirm');
    const fresh = createInitialState(seed, { player: profile });
    enterGameWithState(fresh);
    showToast(`เริ่มศักราช ค.ศ. 1351 · ${profile.nameTh}`);
  };

  const handleQuickStart = () => {
    audioRef.current?.playUiEvent('ui_confirm');
    const fresh = createInitialState(1351);
    enterGameWithState(fresh);
    showToast('เริ่มเกมเร็ว · หลินจื้อหย่วน (เจียงหนาน)');
  };

  const handleAction = (action: GameAction) => {
    const res = applyAction(state, action);
    if (res.error) {
      audioRef.current?.playUiEvent('ui_denied');
      showToast(res.error);
      return;
    }
    setState(res.state);

    if (action.type === 'battle_dismiss') {
      audioRef.current?.exitBattleAudio();
    }
    if (action.type === 'battle_beat2' && (action.choice === 'all_in' || action.choice === 'gamble')) {
      audioRef.current?.playSfxById('war_allin');
    }

    audioRef.current?.handleGameEvents(res.events);

    for (const ev of res.events) {
      if (ev.type === 'chief_resolved') {
        const p = ev.payload as { choice?: string; recruited?: boolean } | undefined;
        if (p?.choice === 'recruit') {
          showToast(p.recruited ? 'ชวนหัวหน้าโจรสำเร็จ! ได้ทหารหอกบ้าน +10 คน' : 'หัวหน้าโจรปฏิเสธและหลบหนีไป');
        } else if (p?.choice === 'execute') {
          showToast('ประหารหัวหน้าโจรแล้ว · บารมี +2');
        } else if (p?.choice === 'release') {
          showToast('ปล่อยหัวหน้าโจรแล้ว · ความน่าเชื่อถือ +4');
        }
      } else if (ev.type === 'stage_promoted') {
        const p = ev.payload as { stage?: number } | undefined;
        showToast(`ยกฐานะขึ้นเป็นขั้น ${p?.stage ?? 3}!`);
        audioRef.current?.setGameMusicContext({
          season: res.state.season,
          stage: res.state.stage,
          hasFamine: false,
        });
      } else if (ev.type === 'rank_promoted') {
        const p = ev.payload as { rankId?: string } | undefined;
        showToast(
          p?.rankId === 'magistrate'
            ? 'ได้รับแต่งตั้งเป็นนายอำเภอ! ครองเมืองอำเภอจุด 10 แล้ว'
            : 'ได้รับแต่งตั้งเป็นนายกองรักษาด่าน! ซื้ออาวุธถูก −20%',
        );
      } else if (ev.type === 'rebellion_declared') {
        showToast('ประกาศกบฏอิสระแล้ว! เข้าสู่สถานะ C (งดส่งโควตา)');
      } else if (ev.type === 'caravan_sent') {
        showToast('ส่งคาราวานออกเดินทางแล้ว');
      } else if (ev.type === 'market_traded') {
        const p = ev.payload as { banknotesExchanged?: number; silverGain?: number } | undefined;
        if (p?.banknotesExchanged) {
          showToast(`แลกธนบัตร ${p.banknotesExchanged} ใบ ได้เงิน +${Math.round(p.silverGain ?? 0)} ตำลึง`);
        }
      } else if (ev.type === 'raid_defended' && action.type === 'resolve_raid_option') {
        showToast('ใช้ทางเลือกจากหอลาดตระเวน หลีกเลี่ยงศึกโจรได้');
      }
    }

    if (
      action.type === 'apply_preset' ||
      action.type === 'set_crop' ||
      action.type === 'set_mining_mode' ||
      action.type === 'set_craft_mode' ||
      action.type === 'set_relief' ||
      action.type === 'set_tax' ||
      action.type === 'set_quota' ||
      action.type === 'set_decree' ||
      action.type === 'toggle_equip_title'
    ) {
      audioRef.current?.playUiEvent('ui_tap');
    } else if (
      action.type !== 'set_labor' &&
      action.type !== 'battle_beat1' &&
      action.type !== 'battle_beat2' &&
      action.type !== 'trade_market' &&
      action.type !== 'send_caravan' &&
      action.type !== 'declare_rebellion' &&
      action.type !== 'petition_rank'
    ) {
      audioRef.current?.playUiEvent('ui_confirm');
    }
  };

  const executeEndSeason = () => {
    const res = endSeason(state);
    setState(res.state);
    setOpenSheet(null);
    setFlow({ kind: 'summary', report: res.report });

    audioRef.current?.playEndSeasonSequence({
      newSeason: res.state.season,
      stage: res.state.stage,
      hasFamine: res.report.starveDeaths > 0,
      hasHarvest: res.report.harvestTotal > 0,
      hasBuildDone: res.report.completedBuildings.length > 0,
    });

    saveAutoSlot(res.state).then(setSlots);
  };

  const handlePressEndSeason = () => {
    audioRef.current?.playUiEvent('ui_confirm');
    if (warnings.length > 0) {
      setFlow({ kind: 'warn' });
    } else {
      executeEndSeason();
    }
  };

  const handleSummaryContinue = () => {
    audioRef.current?.skipSequence();
    audioRef.current?.playUiEvent('ui_confirm');
    if (flow?.kind === 'summary' && flow.report.raid) {
      const rep = flow.report;
      setFlow({ kind: 'raid', report: rep });
      audioRef.current?.playRaidSequence(rep.raid!.defended);
    } else {
      setFlow(null);
      if (state.pendingBattle) {
        audioRef.current?.enterBattleAudio();
      }
    }
  };

  const handleRaidContinue = () => {
    audioRef.current?.skipSequence();
    audioRef.current?.playUiEvent('ui_confirm');
    setFlow(null);
  };

  const handleTabSelect = (tab: TabId) => {
    audioRef.current?.playUiEvent('ui_tab');
    setActiveTab(tab);
  };

  const handleToggleAudio = (key: keyof AudioSettings) => {
    const next = { ...audioSettings, [key]: !audioSettings[key] };
    setAudioSettings(next);
    saveAudioSettings(next);
    audioRef.current?.updateSettings(next);
    audioRef.current?.playUiEvent('ui_tap');
  };

  const handleLoadSlot = (slot: SaveSlotMeta) => {
    enterGameWithState(slot.save.state);
    audioRef.current?.playUiEvent('ui_confirm');
    showToast(`โหลดเซฟเรียบร้อย (ค.ศ. ${slot.year})`);
  };

  const handleImportFile = async (file: File) => {
    const res = await importSaveFromFile(file);
    if (!res.ok) {
      audioRef.current?.playUiEvent('ui_denied');
      showToast(`นำเข้าไม่ได้: ${res.error}`);
      return;
    }
    enterGameWithState(res.state);
    audioRef.current?.playUiEvent('ui_confirm');
    showToast(
      res.dataHashMismatch
        ? 'นำเข้าเซฟสำเร็จ (คำเตือน: ข้อมูลเกมเปลี่ยนจากตอนที่เซฟ)'
        : 'นำเข้าเซฟสำเร็จ',
    );
  };

  const handleRestart = () => {
    audioRef.current?.exitBattleAudio();
    audioRef.current?.setTitleMusic();
    setFlow(null);
    setOpenSheet(null);
    setScreen('title');
    audioRef.current?.playUiEvent('ui_confirm');
  };

  if (screen === 'title') {
    return (
      <div class="app-shell">
        <TitleScreen
          latestSlot={slots[0] ?? null}
          onNewGame={() => {
            audioRef.current?.playUiEvent('ui_confirm');
            setScreen('create');
          }}
          onContinue={handleLoadSlot}
          onQuickStart={handleQuickStart}
        />
      </div>
    );
  }

  if (screen === 'create') {
    return (
      <div class="app-shell">
        <CreateCharacterScreen
          onBackToTitle={() => setScreen('title')}
          onStartGame={handleStartCustomGame}
          onDiceSound={() => audioRef.current?.playSfxById('ui_dice_name')}
          onTapSound={() => audioRef.current?.playUiEvent('ui_tap')}
        />
      </div>
    );
  }

  return (
    <div class="app-shell">
      <TopBar
        state={state}
        forecast={fc}
        onInspect={(p) => {
          audioRef.current?.playUiEvent('ui_tap');
          setInspectPayload(p);
        }}
      />

      {activeTab === 'economy' && (
        <EconomyTab
          state={state}
          forecast={fc}
          onAction={handleAction}
          onOpenTax={() => {
            audioRef.current?.playUiEvent('ui_tap');
            setOpenSheet('tax');
          }}
          onOpenActions={() => {
            audioRef.current?.playUiEvent('ui_tap');
            setOpenSheet('actions');
          }}
          onOpenMarket={() => {
            audioRef.current?.playUiEvent('ui_tap');
            setOpenSheet('market');
          }}
          onPressEndSeason={handlePressEndSeason}
          onInspect={(p) => {
            audioRef.current?.playUiEvent('ui_tap');
            setInspectPayload(p);
          }}
          onSliderTick={() => audioRef.current?.playUiEvent('ui_slider')}
        />
      )}

      {activeTab === 'develop' && <DevelopTab state={state} onAction={handleAction} />}

      {activeTab === 'map' && <LocalMapTab state={state} onAction={handleAction} />}

      {activeTab === 'politics' && <PoliticsTab state={state} onAction={handleAction} />}

      {activeTab === 'chronicle' && (
        <ChronicleTab
          state={state}
          slots={slots}
          audioSettings={audioSettings}
          onLoadSlot={handleLoadSlot}
          onExport={() => {
            audioRef.current?.playUiEvent('ui_confirm');
            exportSaveToFile(state);
            showToast('ส่งออกไฟล์เซฟแล้ว');
          }}
          onImportFile={handleImportFile}
          onRestart={handleRestart}
          onToggleAudio={handleToggleAudio}
        />
      )}

      <BottomNav active={activeTab} onSelect={handleTabSelect} />

      {/* Sheets */}
      {openSheet === 'tax' && (
        <SetTaxSheet
          state={state}
          onAction={handleAction}
          onClose={() => {
            audioRef.current?.playUiEvent('ui_back');
            setOpenSheet(null);
          }}
        />
      )}

      {openSheet === 'actions' && (
        <SetActionSheet
          state={state}
          onAction={handleAction}
          onInspect={(p) => {
            audioRef.current?.playUiEvent('ui_tap');
            setInspectPayload(p);
          }}
          onClose={() => {
            audioRef.current?.playUiEvent('ui_back');
            setOpenSheet(null);
          }}
        />
      )}

      {openSheet === 'market' && (
        <MarketSheet
          state={state}
          onAction={handleAction}
          onClose={() => {
            audioRef.current?.playUiEvent('ui_back');
            setOpenSheet(null);
          }}
        />
      )}

      {/* Flow screens: Warn -> Summary -> Raid -> Watchtower Raid Choice -> Battle -> Chief Capture -> Event -> Defeat / End12 */}
      {flow?.kind === 'warn' && (
        <WarnScreen
          warnings={warnings}
          onConfirmEnd={executeEndSeason}
          onCancel={() => {
            audioRef.current?.playUiEvent('ui_back');
            setFlow(null);
          }}
          onJump={(target) => {
            audioRef.current?.playUiEvent('ui_back');
            setFlow(null);
            if (target === 'actions') {
              setActiveTab('economy');
              setOpenSheet('actions');
            } else {
              setActiveTab(target);
            }
          }}
        />
      )}

      {flow?.kind === 'summary' && (
        <SummaryScreen
          report={flow.report}
          nextSeason={state.season}
          onContinue={handleSummaryContinue}
          onInspect={(p) => {
            audioRef.current?.playUiEvent('ui_tap');
            setInspectPayload(p);
          }}
        />
      )}

      {flow?.kind === 'raid' && flow.report.raid && (
        <RaidScreen
          raid={flow.report.raid}
          year={flow.report.year}
          season={flow.report.season}
          onContinue={handleRaidContinue}
          onInspect={(p) => {
            audioRef.current?.playUiEvent('ui_tap');
            setInspectPayload(p);
          }}
        />
      )}

      {/* Phase 2 Watchtower pre-battle raid option (NPC§5.2) */}
      {!flow && state.pendingRaidChoice && (
        <RaidPreBattleModal
          raid={state.pendingRaidChoice}
          regionIsHorse={regionIsHorse}
          onAction={handleAction}
        />
      )}

      {/* Phase 2 2-Beat Battle Screen (BP§18) */}
      {!flow && !state.pendingRaidChoice && state.pendingBattle && (
        <BattleScreen
          battle={state.pendingBattle}
          regionIsHorse={regionIsHorse}
          onAction={handleAction}
          onInspect={(p) => {
            audioRef.current?.playUiEvent('ui_tap');
            setInspectPayload(p);
          }}
        />
      )}

      {/* Phase 2 Bandit Chief Capture Modal (NPC§5.3) */}
      {!flow && !state.pendingRaidChoice && !state.pendingBattle && state.pendingChiefChoice && (
        <ChiefCaptureModal
          capture={state.pendingChiefChoice}
          regionIsHorse={regionIsHorse}
          onAction={handleAction}
        />
      )}

      {/* Phase 3 Choice Event Modal (BP§21) */}
      {eventModalVisible && state.pendingEvent && (
        <EventModal event={state.pendingEvent} onAction={handleAction} />
      )}

      {/* Outcome screens */}
      {!flow && !state.pendingBattle && !state.pendingChiefChoice && !state.pendingEvent && state.outcome?.kind === 'defeat' && (
        <DefeatScreen
          state={state}
          hasPreviousSave={slots.length > 0}
          onLoadLatestSave={() => {
            const latest = slots[0];
            if (latest) handleLoadSlot(latest);
          }}
          onRestart={handleRestart}
        />
      )}

      {!flow && !state.pendingBattle && !state.pendingChiefChoice && !state.pendingEvent && state.outcome?.kind === 'end12' && (
        <End12Screen
          state={state}
          onContinuePlaying={() => handleAction({ type: 'dismiss_end12' })}
          onRestart={handleRestart}
        />
      )}

      {inspectPayload && (
        <SourceSheet
          payload={inspectPayload}
          onClose={() => {
            audioRef.current?.playUiEvent('ui_back');
            setInspectPayload(null);
          }}
        />
      )}

      {toast && (
        <div class="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
