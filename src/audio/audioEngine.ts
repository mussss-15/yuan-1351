import audioManifest from '../../data/audio_manifest.json';
import { triggerVibration } from '../platform/device';
import type { AudioSettings } from '../platform/storage';
import type { GameEvent, SeasonIndex, TacticId } from '../engine/types';

export type UiAudioEvent = 'ui_tap' | 'ui_confirm' | 'ui_back' | 'ui_tab' | 'ui_denied' | 'ui_slider';

type ChannelId = 'music' | 'ambience' | 'world' | 'ui' | 'important';

interface ActiveVoice {
  channel: ChannelId;
  priority: number;
  startedAt: number;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

const SEASON_AMB_ID: Record<SeasonIndex, string> = {
  0: 'amb_spring',
  1: 'amb_summer',
  2: 'amb_autumn',
  3: 'amb_winter',
};

const SEASON_CUE_ID: Record<SeasonIndex, string> = {
  0: 'sea_spring',
  1: 'sea_summer',
  2: 'sea_autumn',
  3: 'sea_winter',
};

const TACTIC_SFX_ID: Record<TacticId, string> = {
  spear_wall: 'war_spear',
  cavalry_charge: 'war_horse',
  volley: 'war_volley',
};

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export class YuanAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private channelGains: Partial<Record<ChannelId, GainNode>> = {};
  private duckMusicGain: GainNode | null = null;
  private duckAmbGain: GainNode | null = null;

  private settings: AudioSettings;
  private bufferCache = new Map<string, AudioBuffer | null>();
  private loadingPromises = new Map<string, Promise<AudioBuffer | null>>();
  private warnedUrls = new Set<string>();

  private activeVoices: ActiveVoice[] = [];
  private lastPlayedAt = new Map<string, number>();
  private lastVariant = new Map<string, number>();

  // Important queue (AU§7: max 2 queued, drop excess)
  private importantQueue: string[] = [];
  private importantPlaying = false;

  // Music & Ambience state
  private currentSeason: SeasonIndex = 0;
  private musicSource: AudioBufferSourceNode | null = null;
  private musicGainNode: GainNode | null = null;
  private musicRestTimer: number | null = null;
  private musicActive = false;
  private musicTrackStartedAt = 0;
  private musicTrackLoopSec = 16;
  private savedVillageOffsetSec = 0;

  // Phase 2 synchronized 2-layer combat music (AU§3 & ARCHITECTURE §6)
  private inBattle = false;
  private battleBaseSource: AudioBufferSourceNode | null = null;
  private battleBaseGain: GainNode | null = null;
  private battlePipaSource: AudioBufferSourceNode | null = null;
  private battlePipaGain: GainNode | null = null;

  private ambSource: AudioBufferSourceNode | null = null;
  private ambGainNode: GainNode | null = null;
  private currentAmbId: string | null = null;

  // Scheduled sequence timers (cancelable on tap-to-skip per AU§6.1)
  private sequenceTimers: number[] = [];

  private baseUrl: string;

  constructor(initialSettings: AudioSettings, baseUrl = '/yuan-1351/') {
    this.settings = { ...initialSettings };
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  }

  public updateSettings(next: AudioSettings): void {
    this.settings = { ...next };
    this.applyChannelVolumes();
  }

  public unlockAndStart(season: SeasonIndex): void {
    this.currentSeason = season;
    if (typeof window === 'undefined') return;

    // Respect iOS hardware silent switch via AudioSession API if available (ARCHITECTURE §6 / AU§9.4)
    try {
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) {
        nav.audioSession.type = 'ambient';
      }
    } catch {
      // ignore
    }

    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.connect(this.ctx.destination);

      this.duckMusicGain = this.ctx.createGain();
      this.duckMusicGain.connect(this.masterGain);
      this.duckAmbGain = this.ctx.createGain();
      this.duckAmbGain.connect(this.masterGain);

      const channels = audioManifest.channels;
      for (const ch of ['music', 'ambience', 'world', 'ui', 'important'] as ChannelId[]) {
        const g = this.ctx.createGain();
        g.gain.value = channels[ch].defaultGain;
        if (ch === 'music') g.connect(this.duckMusicGain);
        else if (ch === 'ambience') g.connect(this.duckAmbGain);
        else g.connect(this.masterGain);
        this.channelGains[ch] = g;
      }
      this.applyChannelVolumes();
    }

    if (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.musicActive) {
      this.musicActive = true;
      if (!this.inBattle) {
        void this.startMusicCycle('mus_village');
        void this.switchAmbience(SEASON_AMB_ID[season]);
      }
    }
  }

  public unlockAndStartTitle(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      this.unlockAndStart(this.currentSeason);
    }
    this.setTitleMusic();
  }

  public setTitleMusic(): void {
    if (!this.ctx) return;
    this.inBattle = false;
    this.stopBattleMusicLayers();
    this.musicActive = true;
    void this.startMusicCycle('mus_title');
  }

  public setGameMusicContext(params: { season: SeasonIndex; stage: number; hasFamine: boolean }): void {
    this.currentSeason = params.season;
    if (!this.ctx || !this.musicActive || this.inBattle) return;
    const trackId = params.hasFamine ? 'mus_hunger' : params.stage >= 3 ? 'mus_town' : 'mus_village';
    void this.startMusicCycle(trackId);
    void this.switchAmbience(params.stage >= 3 ? 'amb_market' : SEASON_AMB_ID[params.season]);
  }

  public enterEventCardAudio(): void {
    this.playSfxById('pol_event');
    if (!this.ctx || !this.duckMusicGain) return;
    const duckCfg = audioManifest.ducking.event_card;
    const now = this.ctx.currentTime;
    this.duckMusicGain.gain.cancelScheduledValues(now);
    this.duckMusicGain.gain.linearRampToValueAtTime(dbToLinear(duckCfg.musicDb), now + duckCfg.attackSec);
  }

  public exitEventCardAudio(): void {
    if (!this.ctx || !this.duckMusicGain) return;
    const duckCfg = audioManifest.ducking.event_card;
    const now = this.ctx.currentTime;
    this.duckMusicGain.gain.cancelScheduledValues(now);
    this.duckMusicGain.gain.linearRampToValueAtTime(1.0, now + duckCfg.releaseSec);
  }

  public handleVisibility(visible: boolean): void {
    if (!this.ctx) return;
    if (!visible) {
      this.ctx.suspend().catch(() => {});
    } else if (this.ctx.state === 'suspended') {
      this.ctx
        .resume()
        .then(() => {
          if (this.ctx && this.masterGain) {
            const now = this.ctx.currentTime;
            this.masterGain.gain.cancelScheduledValues(now);
            this.masterGain.gain.setValueAtTime(0.001, now);
            this.masterGain.gain.linearRampToValueAtTime(this.settings.muteAll ? 0 : 1, now + 0.5);
          }
        })
        .catch(() => {});
    }
  }

  public skipSequence(): void {
    for (const id of this.sequenceTimers) {
      window.clearTimeout(id);
    }
    this.sequenceTimers = [];
  }

  public playUiEvent(event: UiAudioEvent): void {
    this.playSfxById(event);
  }

  public handleGameEvents(events: GameEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'action_denied':
          this.playSfxById('ui_denied');
          break;
        case 'grain_bought':
          this.playSfxById('eco_silver');
          this.playSfxById('eco_grain_in');
          break;
        case 'market_traded':
          this.playSfxById('eco_trade');
          break;
        case 'caravan_sent':
        case 'caravan_returned':
          this.playSfxById('eco_caravan');
          break;
        case 'build_started':
        case 'build_demolished':
          this.playSfxById('eco_build_start');
          break;
        case 'land_cleared':
        case 'recruited':
        case 'emergency_levy_taken':
          this.playSfxById('eco_silver');
          break;
        case 'goodwill_given':
          this.playSfxById('eco_grain_out');
          break;
        case 'trained':
          this.playSfxById('war_march');
          break;
        case 'battle_started':
          this.enterBattleAudio();
          break;
        case 'battle_beat1': {
          const p = ev.payload as { ourTactic?: TacticId; outcome?: 'win' | 'draw' | 'lose' } | undefined;
          this.playBattleBeat1Sequence(p?.ourTactic ?? 'spear_wall', p?.outcome === 'win');
          this.enterBattleBeat2Audio();
          break;
        }
        case 'battle_won':
          this.playBattleResultSequence('win');
          break;
        case 'battle_lost':
          this.playBattleResultSequence('lose');
          break;
        case 'battle_retreated':
          // AU§6.2: Retreat plays war_retreat ONLY, skipping war_lose
          this.playBattleResultSequence('retreat');
          break;
        case 'stage_promoted':
        case 'rank_promoted':
          this.playSfxById('pol_rankup');
          break;
        case 'rebellion_declared':
          this.playSfxById('pol_rebel');
          break;
        case 'event_triggered':
          this.playSfxById('pol_event');
          break;
        case 'decree_changed':
        case 'title_earned':
          this.playSfxById('pol_edict');
          break;
        default:
          break;
      }
    }
  }

  /**
   * AU§3 & ARCHITECTURE §6: Enter battle audio.
   * Cut mus_village (saving its loop offset), wait 0.4s silence, then start synchronized
   * mus_battle_base + mus_battle_pipa (pipa gain=0 until Beat 2) and switch ambience to amb_field.
   */
  public enterBattleAudio(): void {
    this.skipSequence();
    this.inBattle = true;
    this.playSfxById('war_start');

    if (!this.ctx) return;

    // Save current village music offset & stop village track
    if (this.musicRestTimer !== null) {
      window.clearTimeout(this.musicRestTimer);
      this.musicRestTimer = null;
    }
    if (this.musicSource) {
      const elapsed = Math.max(0, this.ctx.currentTime - this.musicTrackStartedAt);
      this.savedVillageOffsetSec =
        this.musicTrackLoopSec > 0 ? (this.savedVillageOffsetSec + elapsed) % this.musicTrackLoopSec : 0;
      try {
        this.musicSource.stop();
      } catch {
        // ignore
      }
      this.musicSource = null;
      this.musicGainNode = null;
    }

    void this.switchAmbience('amb_field');

    // AU§3: 0.4s silence before battle music starts
    this.sequenceTimers.push(
      window.setTimeout(() => {
        if (this.inBattle) {
          void this.startBattleMusicLayers();
        }
      }, 400),
    );
  }

  private async startBattleMusicLayers(): Promise<void> {
    if (!this.ctx || !this.channelGains.music || !this.inBattle) return;
    const track = audioManifest.music.find((m) => m.id === 'mus_battle');
    if (!track || track.layers.length < 2) return;

    const [baseBuf, pipaBuf] = await Promise.all([
      this.loadBuffer(`${this.baseUrl}audio/${track.layers[0]}.wav`),
      this.loadBuffer(`${this.baseUrl}audio/${track.layers[1]}.wav`),
    ]);
    if (!baseBuf || !pipaBuf || !this.ctx || !this.channelGains.music || !this.inBattle) return;

    this.stopBattleMusicLayers();

    const rule = audioManifest.music_loop_rule;
    const loopSec = track.loopSamples / track.sampleRate;
    const loopStart = rule.loop_start_sec;
    const loopEnd = loopStart + loopSec;
    const startTime = this.ctx.currentTime + 0.05;

    const baseSrc = this.ctx.createBufferSource();
    baseSrc.buffer = baseBuf;
    baseSrc.loop = true;
    baseSrc.loopStart = loopStart;
    baseSrc.loopEnd = loopEnd;
    const baseGain = this.ctx.createGain();
    baseGain.gain.setValueAtTime(0.001, startTime);
    baseGain.gain.linearRampToValueAtTime(track.gain, startTime + 0.3);
    baseSrc.connect(baseGain);
    baseGain.connect(this.channelGains.music);

    const pipaSrc = this.ctx.createBufferSource();
    pipaSrc.buffer = pipaBuf;
    pipaSrc.loop = true;
    pipaSrc.loopStart = loopStart;
    pipaSrc.loopEnd = loopEnd;
    const pipaGain = this.ctx.createGain();
    pipaGain.gain.setValueAtTime(0.0001, startTime); // Silent in Beat 1; fades in at Beat 2
    pipaSrc.connect(pipaGain);
    pipaGain.connect(this.channelGains.music);

    // ARCHITECTURE §6: Both layers MUST start at the exact same AudioContext timestamp
    baseSrc.start(startTime, loopStart);
    pipaSrc.start(startTime, loopStart);

    this.battleBaseSource = baseSrc;
    this.battleBaseGain = baseGain;
    this.battlePipaSource = pipaSrc;
    this.battlePipaGain = pipaGain;
  }

  /**
   * AU§3: Beat 2 fades in the synchronized mus_battle_pipa layer.
   */
  public enterBattleBeat2Audio(): void {
    if (!this.ctx || !this.battlePipaGain || !this.inBattle) return;
    const track = audioManifest.music.find((m) => m.id === 'mus_battle');
    const targetGain = track?.gain ?? 1.0;
    const now = this.ctx.currentTime;
    this.battlePipaGain.gain.cancelScheduledValues(now);
    this.battlePipaGain.gain.linearRampToValueAtTime(targetGain, now + 0.6);
  }

  /**
   * AU§3 & ARCHITECTURE §6: Exit battle, stop battle layers, resume mus_village from saved offset,
   * and restore seasonal ambience.
   */
  public exitBattleAudio(): void {
    if (!this.inBattle) return;
    this.inBattle = false;
    this.stopBattleMusicLayers();
    if (this.ctx && this.musicActive) {
      void this.startMusicCycle('mus_village', this.savedVillageOffsetSec);
      void this.switchAmbience(SEASON_AMB_ID[this.currentSeason]);
    }
  }

  private stopBattleMusicLayers(): void {
    try {
      this.battleBaseSource?.stop();
    } catch {
      // ignore
    }
    try {
      this.battlePipaSource?.stop();
    } catch {
      // ignore
    }
    this.battleBaseSource = null;
    this.battleBaseGain = null;
    this.battlePipaSource = null;
    this.battlePipaGain = null;
  }

  /**
   * AU§6.2 Beat 1 clash SFX sequence: tactic sound -> 0.25s war_clash -> (if counter win) 0.55s war_counter
   */
  public playBattleBeat1Sequence(ourTactic: TacticId, counterWon: boolean): void {
    this.skipSequence();
    this.playSfxById(TACTIC_SFX_ID[ourTactic]);
    if (typeof window === 'undefined' || !this.ctx) return;
    this.sequenceTimers.push(window.setTimeout(() => this.playSfxById('war_clash'), 250));
    if (counterWon) {
      this.sequenceTimers.push(window.setTimeout(() => this.playSfxById('war_counter'), 550));
    }
  }

  /**
   * AU§6.2 Beat 2 / Outcome sequence: 0.3s pause -> war_win / war_lose (or war_retreat without war_lose)
   */
  public playBattleResultSequence(outcome: 'win' | 'lose' | 'retreat', choice?: 'all_in' | 'gamble'): void {
    this.skipSequence();
    if (outcome === 'retreat') {
      this.playSfxById('war_retreat');
      return;
    }
    if (choice === 'all_in' || choice === 'gamble') {
      this.playSfxById('war_allin');
    }
    if (typeof window === 'undefined' || !this.ctx) return;
    this.sequenceTimers.push(
      window.setTimeout(() => this.playSfxById(outcome === 'win' ? 'war_win' : 'war_lose'), 300),
    );
  }

  /**
   * AU§6.1 End-of-season sequence (total <= 3s, tap skips immediately):
   * 0.0s sea_end
   * 0.5s single highest-priority outcome: eco_famine > eco_grain_in > eco_build_done
   * 1.4s sea_<newSeason> + ambience crossfade
   */
  public playEndSeasonSequence(params: {
    newSeason: SeasonIndex;
    stage?: number;
    hasFamine: boolean;
    hasHarvest: boolean;
    hasBuildDone: boolean;
  }): void {
    this.skipSequence();
    this.currentSeason = params.newSeason;
    this.playSfxById('sea_end');

    const outcomeId = params.hasFamine
      ? 'eco_famine'
      : params.hasHarvest
        ? 'eco_grain_in'
        : params.hasBuildDone
          ? 'eco_build_done'
          : null;

    if (outcomeId) {
      this.sequenceTimers.push(window.setTimeout(() => this.playSfxById(outcomeId), 500));
    }

    this.sequenceTimers.push(
      window.setTimeout(() => {
        this.playSfxById(SEASON_CUE_ID[params.newSeason]);
        if (!this.inBattle) {
          if (params.hasFamine) {
            void this.startMusicCycle('mus_hunger');
          } else if ((params.stage ?? 1) >= 3) {
            void this.startMusicCycle('mus_town');
          }
          void this.switchAmbience((params.stage ?? 1) >= 3 ? 'amb_market' : SEASON_AMB_ID[params.newSeason]);
        }
      }, 1400),
    );
  }

  /**
   * A-25 Raid sequence: war_raid at 0.0s / war_clash at 0.9s / war_win or war_lose at 1.7s
   */
  public playRaidSequence(defended: boolean): void {
    this.skipSequence();
    this.playSfxById('war_raid');
    this.sequenceTimers.push(window.setTimeout(() => this.playSfxById('war_clash'), 900));
    this.sequenceTimers.push(
      window.setTimeout(() => this.playSfxById(defended ? 'war_win' : 'war_lose'), 1700),
    );
  }

  public setSeasonContext(season: SeasonIndex): void {
    if (this.currentSeason !== season) {
      this.currentSeason = season;
      if (this.ctx && this.musicActive && !this.inBattle) {
        void this.switchAmbience(SEASON_AMB_ID[season]);
      }
    }
  }

  private applyChannelVolumes(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.settings.muteAll ? 0 : 1, now, 0.02);

    const ch = audioManifest.channels;
    this.channelGains.music?.gain.setTargetAtTime(this.settings.music ? ch.music.defaultGain : 0, now, 0.03);
    const sfxOn = this.settings.sfx ? 1 : 0;
    this.channelGains.ambience?.gain.setTargetAtTime(sfxOn * ch.ambience.defaultGain, now, 0.03);
    this.channelGains.world?.gain.setTargetAtTime(sfxOn * ch.world.defaultGain, now, 0.03);
    this.channelGains.ui?.gain.setTargetAtTime(sfxOn * ch.ui.defaultGain, now, 0.03);
    this.channelGains.important?.gain.setTargetAtTime(sfxOn * ch.important.defaultGain, now, 0.03);
  }

  private getCooldownSec(id: string): number {
    const cd = audioManifest.cooldowns as Record<string, number>;
    if (cd[id] !== undefined) return cd[id]!;
    for (const [prefix, val] of Object.entries(cd)) {
      if (prefix.endsWith('_') && id.startsWith(prefix)) return val;
    }
    return 0;
  }

  private maybeVibrate(id: string): void {
    const map = audioManifest.vibration_map as Record<string, 'light' | 'medium' | 'heavy'>;
    const level = map[id];
    if (!level) return;
    const ms = audioManifest.vibration_ms[level];
    triggerVibration(ms, this.settings.vibration);
  }

  public playSfxById(id: string): void {
    this.maybeVibrate(id);
    if (!this.ctx || this.settings.muteAll || !this.settings.sfx) return;

    const def = audioManifest.sfx.find((s) => s.id === id);
    if (!def) return;

    // Cooldown anti-clutter check (AU§7)
    const nowSec = performance.now() / 1000;
    const cooldown = this.getCooldownSec(id);
    const last = this.lastPlayedAt.get(id) ?? -999;
    if (cooldown > 0 && nowSec - last < cooldown) return;
    this.lastPlayedAt.set(id, nowSec);

    if (def.channel === 'important') {
      if (this.importantPlaying) {
        if (this.importantQueue.length < audioManifest.important_queue_max) {
          this.importantQueue.push(id);
        }
        return;
      }
      void this.playImportantNow(id);
      return;
    }

    void this.playVoiceNow(id, def.channel as ChannelId, def.variants, def.gain);
  }

  private async playImportantNow(id: string): Promise<void> {
    const def = audioManifest.sfx.find((s) => s.id === id);
    if (!def) return;
    this.importantPlaying = true;
    this.applyDuck('important', true);

    const played = await this.playVoiceNow(id, 'important', def.variants, def.gain, () => {
      this.applyDuck('important', false);
      const next = this.importantQueue.shift();
      if (next) {
        void this.playImportantNow(next);
      } else {
        this.importantPlaying = false;
      }
    });

    if (!played) {
      this.applyDuck('important', false);
      this.importantPlaying = false;
      const next = this.importantQueue.shift();
      if (next) void this.playImportantNow(next);
    }
  }

  private applyDuck(kind: 'important' | 'event_card', engage: boolean): void {
    if (!this.ctx || !this.duckMusicGain || !this.duckAmbGain) return;
    const cfg = audioManifest.ducking[kind];
    const now = this.ctx.currentTime;
    const dur = engage ? cfg.attackSec : cfg.releaseSec;
    this.duckMusicGain.gain.cancelScheduledValues(now);
    this.duckAmbGain.gain.cancelScheduledValues(now);
    this.duckMusicGain.gain.linearRampToValueAtTime(engage ? dbToLinear(cfg.musicDb) : 1.0, now + dur);
    this.duckAmbGain.gain.linearRampToValueAtTime(engage ? dbToLinear(cfg.ambienceDb) : 1.0, now + dur);
  }

  private pickVariant(id: string, variants: number): number {
    if (variants <= 1) return 1;
    const prev = this.lastVariant.get(id) ?? 0;
    let pick = 1 + Math.floor(Math.random() * variants);
    if (pick === prev) pick = (pick % variants) + 1;
    this.lastVariant.set(id, pick);
    return pick;
  }

  private async playVoiceNow(
    id: string,
    channel: ChannelId,
    variants: number,
    gainVal: number,
    onEnded?: () => void,
  ): Promise<boolean> {
    if (!this.ctx) return false;
    const v = this.pickVariant(id, variants);
    const url = `${this.baseUrl}audio/${id}_${String(v).padStart(2, '0')}.wav`;
    const buffer = await this.loadBuffer(url);
    if (!buffer || !this.ctx) return false;

    const chCfg = audioManifest.channels[channel];
    const sameChannel = this.activeVoices.filter((x) => x.channel === channel);
    if (sameChannel.length >= chCfg.maxPolyphony) {
      sameChannel.sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : a.startedAt - b.startedAt));
      const victim = sameChannel[0];
      if (victim) {
        try {
          victim.source.stop();
        } catch {
          // ignore
        }
        this.activeVoices = this.activeVoices.filter((x) => x !== victim);
      }
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    if (variants > 1) {
      src.playbackRate.value = 0.96 + Math.random() * 0.08;
    }
    const g = this.ctx.createGain();
    g.gain.value = gainVal;
    src.connect(g);
    const bus = this.channelGains[channel];
    if (!bus) return false;
    g.connect(bus);

    const voice: ActiveVoice = {
      channel,
      priority: chCfg.priority,
      startedAt: this.ctx.currentTime,
      source: src,
      gain: g,
    };
    this.activeVoices.push(voice);

    src.onended = () => {
      this.activeVoices = this.activeVoices.filter((x) => x !== voice);
      onEnded?.();
    };
    src.start(0);
    return true;
  }

  /**
   * Seamless edge-padded music loop + 2-loop then 40–70s silence cycle (AU§3 + ARCHITECTURE §6).
   * Supports resuming from a saved offset after exiting combat.
   */
  private async startMusicCycle(trackId: string, resumeOffsetSec = 0): Promise<void> {
    if (!this.ctx || this.inBattle) return;
    const track = audioManifest.music.find((m) => m.id === trackId);
    if (!track) return;

    const url = `${this.baseUrl}audio/${track.layers[0]}.wav`;
    const buffer = await this.loadBuffer(url);
    if (!buffer || !this.ctx || !this.channelGains.music || this.inBattle) return;

    const rule = audioManifest.music_loop_rule;
    const loopSec = track.loopSamples / track.sampleRate;
    const loopStart = rule.loop_start_sec;
    const loopEnd = loopStart + loopSec;
    const safeOffset = loopSec > 0 ? resumeOffsetSec % loopSec : 0;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = track.loop;
    src.loopStart = loopStart;
    src.loopEnd = loopEnd;

    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(track.gain, now + 0.8);

    const playDur = loopSec * rule.loops_before_silence;
    gain.gain.setValueAtTime(track.gain, now + Math.max(0.9, playDur - 1.2));
    gain.gain.linearRampToValueAtTime(0.0001, now + playDur);

    src.connect(gain);
    gain.connect(this.channelGains.music);
    src.start(now, loopStart + safeOffset);
    src.stop(now + playDur + 0.05);

    this.musicSource = src;
    this.musicGainNode = gain;
    this.musicTrackStartedAt = now;
    this.musicTrackLoopSec = loopSec;

    src.onended = () => {
      if (this.musicSource !== src) return;
      this.musicSource = null;
      this.musicGainNode = null;
      this.savedVillageOffsetSec = 0;
      if (this.inBattle) return;
      const [minRest, maxRest] = rule.silence_sec_range as [number, number];
      const restSec = minRest + Math.random() * (maxRest - minRest);
      this.musicRestTimer = window.setTimeout(() => {
        if (this.musicActive && !this.inBattle) void this.startMusicCycle(trackId);
      }, restSec * 1000);
    };
  }

  private async switchAmbience(ambId: string): Promise<void> {
    if (!this.ctx || !this.channelGains.ambience) return;
    if (this.currentAmbId === ambId && this.ambSource) return;

    const def = audioManifest.ambience.find((a) => a.id === ambId);
    if (!def) return;
    const url = `${this.baseUrl}audio/${def.id}.wav`;
    const buffer = await this.loadBuffer(url);
    if (!buffer || !this.ctx || !this.channelGains.ambience) return;

    const rule = audioManifest.music_loop_rule;
    const loopSec = def.loopSamples / def.sampleRate;
    const loopStart = rule.loop_start_sec;
    const loopEnd = loopStart + loopSec;
    const now = this.ctx.currentTime;

    if (this.ambSource && this.ambGainNode) {
      const oldSrc = this.ambSource;
      const oldGain = this.ambGainNode;
      oldGain.gain.cancelScheduledValues(now);
      oldGain.gain.linearRampToValueAtTime(0.0001, now + rule.crossfade_sec);
      try {
        oldSrc.stop(now + rule.crossfade_sec + 0.05);
      } catch {
        // ignore
      }
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = loopStart;
    src.loopEnd = loopEnd;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(def.gain, now + rule.crossfade_sec);

    src.connect(g);
    g.connect(this.channelGains.ambience);
    src.start(now, loopStart);

    this.ambSource = src;
    this.ambGainNode = g;
    this.currentAmbId = ambId;
  }

  /**
   * Fault-tolerant loader (AU§9.7 & ARCHITECTURE §6):
   * Missing or unreadable file warns ONCE and returns null; never throws to game.
   */
  public async loadBuffer(url: string): Promise<AudioBuffer | null> {
    if (this.bufferCache.has(url)) return this.bufferCache.get(url) ?? null;
    const existing = this.loadingPromises.get(url);
    if (existing) return existing;

    const promise = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const arr = await res.arrayBuffer();
        if (!this.ctx) return null;
        const decoded = await this.ctx.decodeAudioData(arr);
        this.bufferCache.set(url, decoded);
        return decoded;
      } catch (err) {
        if (!this.warnedUrls.has(url)) {
          this.warnedUrls.add(url);
          console.warn(`[YuanAudio] Failed to load audio asset (${url}); continuing silently.`, err);
        }
        this.bufferCache.set(url, null);
        return null;
      } finally {
        this.loadingPromises.delete(url);
      }
    })();

    this.loadingPromises.set(url, promise);
    return promise;
  }

  public dispose(): void {
    this.skipSequence();
    this.stopBattleMusicLayers();
    if (this.musicRestTimer !== null) {
      window.clearTimeout(this.musicRestTimer);
      this.musicRestTimer = null;
    }
    try {
      this.musicSource?.stop();
      this.ambSource?.stop();
    } catch {
      // ignore
    }
    this.musicActive = false;
    this.inBattle = false;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
