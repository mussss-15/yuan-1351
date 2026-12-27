import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { applyAction, createInitialState, endSeason, forecast, getPreEndWarnings } from '../engine/engine';
import type { GameAction, GameState, SeasonReport } from '../engine/types';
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
import { EconomyTab } from './screens/EconomyTab';
import { DevelopTab } from './screens/DevelopTab';
import { LockedTab } from './screens/LockedTab';
import { ChronicleTab } from './screens/ChronicleTab';
import { DefeatScreen, End12Screen, RaidScreen, SummaryScreen, WarnScreen } from './screens/FlowScreens';

type FlowModal =
  | null
  | { kind: 'warn' }
  | { kind: 'summary'; report: SeasonReport }
  | { kind: 'raid'; report: SeasonReport };

export function App() {
  const [state, setState] = useState<GameState>(() => createInitialState(1351));
  const [activeTab, setActiveTab] = useState<TabId>('economy');
  const [openSheet, setOpenSheet] = useState<null | 'tax' | 'actions'>(null);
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
      audio.unlockAndStart(state.season);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    const unsubVis = onVisibilityChange((visible) => audio.handleVisibility(visible));

    // Load most recent autosave if present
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

  const fc = useMemo(() => forecast(state), [state]);
  const warnings = useMemo(() => getPreEndWarnings(state), [state]);

  const handleAction = (action: GameAction) => {
    const res = applyAction(state, action);
    if (res.error) {
      audioRef.current?.playUiEvent('ui_denied');
      showToast(res.error);
      return;
    }
    setState(res.state);
    audioRef.current?.handleGameEvents(res.events);
    if (
      action.type === 'apply_preset' ||
      action.type === 'set_crop' ||
      action.type === 'set_mining_mode' ||
      action.type === 'set_relief' ||
      action.type === 'set_tax'
    ) {
      audioRef.current?.playUiEvent('ui_tap');
    } else if (action.type !== 'set_labor') {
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
      hasFamine: res.report.starveDeaths > 0,
      hasHarvest: res.report.harvestTotal > 0,
      hasBuildDone: res.report.completedBuildings.length > 0,
    });

    // Auto-save at end of every season (ARCHITECTURE §5)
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
    setState(slot.save.state);
    setFlow(null);
    setOpenSheet(null);
    setActiveTab('economy');
    audioRef.current?.setSeasonContext(slot.save.state.season);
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
    setState(res.state);
    setFlow(null);
    setActiveTab('economy');
    audioRef.current?.setSeasonContext(res.state.season);
    audioRef.current?.playUiEvent('ui_confirm');
    showToast(
      res.dataHashMismatch
        ? 'นำเข้าเซฟสำเร็จ (คำเตือน: ข้อมูลเกมเปลี่ยนจากตอนที่เซฟ)'
        : 'นำเข้าเซฟสำเร็จ',
    );
  };

  const handleRestart = () => {
    const freshSeed = 1351 + Math.floor(Math.random() * 10000);
    const fresh = createInitialState(freshSeed);
    setState(fresh);
    setFlow(null);
    setOpenSheet(null);
    setActiveTab('economy');
    audioRef.current?.setSeasonContext(fresh.season);
    audioRef.current?.playUiEvent('ui_confirm');
    showToast('เริ่มเกมใหม่ ใบไม้ผลิ ค.ศ. 1351');
  };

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
          onPressEndSeason={handlePressEndSeason}
          onInspect={(p) => {
            audioRef.current?.playUiEvent('ui_tap');
            setInspectPayload(p);
          }}
          onSliderTick={() => audioRef.current?.playUiEvent('ui_slider')}
        />
      )}

      {activeTab === 'develop' && <DevelopTab state={state} onAction={handleAction} />}

      {activeTab === 'map' && <LockedTab kind="map" />}

      {activeTab === 'politics' && <LockedTab kind="politics" />}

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

      {/* Flow screens: Warn -> Summary -> Raid -> Defeat / End12 */}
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

      {/* Outcome screens shown after summary & raid overlays finish */}
      {!flow && state.outcome?.kind === 'defeat' && (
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

      {!flow && state.outcome?.kind === 'end12' && (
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
