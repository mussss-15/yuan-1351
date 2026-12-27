import audioManifest from '../../data/audio_manifest.json';
import { triggerVibration } from '../platform/device';
import type { AudioSettings } from '../platform/storage';
import type { GameEvent, SeasonIndex } from '../engine/types';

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
      void this.startMusicCycle('mus_village');
      void this.switchAmbience(SEASON_AMB_ID[season]);
    }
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
        case 'build_started':
          this.playSfxById('eco_build_start');
          break;
        case 'build_demolished':
          this.playSfxById('eco_build_start');
          break;
        case 'land_cleared':
        case 'recruited':
          this.playSfxById('eco_silver');
          break;
        case 'goodwill_given':
          this.playSfxById('eco_grain_out');
          break;
        case 'emergency_levy_taken':
          this.playSfxById('eco_silver');
          break;
        default:
          break;
      }
    }
  }

  /**
   * AU§6.1 End-of-season sequence (total <= 3s, tap skips immediately):
   * 0.0s sea_end
   * 0.5s single highest-priority outcome: eco_famine > eco_grain_in > eco_build_done
   * 1.4s sea_<newSeason> + ambience crossfade
   */
  public playEndSeasonSequence(params: {
    newSeason: SeasonIndex;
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
        void this.switchAmbience(SEASON_AMB_ID[params.newSeason]);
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
      if (this.ctx && this.musicActive) {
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
      // Evict lowest-priority oldest voice on this channel (AU§2)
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
    // AU§5: multi-variant sounds get ±4% pitch randomization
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
   */
  private async startMusicCycle(trackId: string): Promise<void> {
    if (!this.ctx) return;
    const track = audioManifest.music.find((m) => m.id === trackId);
    if (!track) return;

    const url = `${this.baseUrl}audio/${track.layers[0]}.wav`;
    const buffer = await this.loadBuffer(url);
    if (!buffer || !this.ctx || !this.channelGains.music) return;

    const rule = audioManifest.music_loop_rule;
    const loopSec = track.loopSamples / track.sampleRate;
    const loopStart = rule.loop_start_sec;
    const loopEnd = loopStart + loopSec;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = track.loop;
    src.loopStart = loopStart;
    src.loopEnd = loopEnd;

    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(track.gain, now + 0.8);

    // Stop after 2 full loops using AudioContext clock (ARCHITECTURE §6)
    const playDur = loopSec * rule.loops_before_silence;
    gain.gain.setValueAtTime(track.gain, now + Math.max(0.9, playDur - 1.2));
    gain.gain.linearRampToValueAtTime(0.0001, now + playDur);

    src.connect(gain);
    gain.connect(this.channelGains.music);
    src.start(now, loopStart);
    src.stop(now + playDur + 0.05);

    this.musicSource = src;
    this.musicGainNode = gain;

    src.onended = () => {
      if (this.musicSource !== src) return;
      this.musicSource = null;
      this.musicGainNode = null;
      const [minRest, maxRest] = rule.silence_sec_range as [number, number];
      const restSec = minRest + Math.random() * (maxRest - minRest);
      this.musicRestTimer = window.setTimeout(() => {
        if (this.musicActive) void this.startMusicCycle(trackId);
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

    // Crossfade out old ambience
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
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
