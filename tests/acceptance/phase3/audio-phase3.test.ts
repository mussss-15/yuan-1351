import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import audioManifest from '../../../data/audio_manifest.json';
import { YuanAudioEngine } from '../../../src/audio/audioEngine';

const AUDIO_DIR = path.join(process.cwd(), 'public', 'audio');

describe('Phase 3 Audio Manifest, WAV Assets, and Headless Engine Hooks (AU§12)', () => {
  it('generates all Phase 1–3 SFX, ambience, and music WAV files on disk', () => {
    for (const sfx of audioManifest.sfx) {
      if (sfx.phase > 3) continue;
      for (let v = 1; v <= sfx.variants; v++) {
        const fname = `${sfx.id}_${String(v).padStart(2, '0')}.wav`;
        const full = path.join(AUDIO_DIR, fname);
        expect(fs.existsSync(full), `Missing Phase 3 SFX file ${fname}`).toBe(true);
        expect(fs.statSync(full).size).toBeGreaterThan(44);
      }
    }

    for (const amb of audioManifest.ambience) {
      if (amb.phase > 3) continue;
      const full = path.join(AUDIO_DIR, `${amb.id}.wav`);
      expect(fs.existsSync(full), `Missing Phase 3 ambience ${amb.id}.wav`).toBe(true);
      expect(fs.statSync(full).size).toBeGreaterThan(44);
    }

    for (const mus of audioManifest.music) {
      if (mus.phase > 3) continue;
      for (const layer of mus.layers) {
        const full = path.join(AUDIO_DIR, `${layer}.wav`);
        expect(fs.existsSync(full), `Missing Phase 3 music layer ${layer}.wav`).toBe(true);
        expect(fs.statSync(full).size).toBeGreaterThan(44);
      }
    }
  });

  it('handles Phase 3 audio engine methods safely in headless environment', () => {
    const engine = new YuanAudioEngine({ muteAll: false, music: true, sfx: true, vibration: false });
    expect(() => engine.unlockAndStartTitle()).not.toThrow();
    expect(() => engine.setTitleMusic()).not.toThrow();
    expect(() => engine.setGameMusicContext({ season: 2, stage: 3, hasFamine: false })).not.toThrow();
    expect(() => engine.setGameMusicContext({ season: 3, stage: 1, hasFamine: true })).not.toThrow();
    expect(() => engine.enterEventCardAudio()).not.toThrow();
    expect(() => engine.exitEventCardAudio()).not.toThrow();
    expect(() =>
      engine.handleGameEvents([
        { type: 'market_traded' },
        { type: 'caravan_sent' },
        { type: 'rank_promoted' },
        { type: 'rebellion_declared' },
        { type: 'event_triggered' },
        { type: 'decree_changed' },
        { type: 'title_earned' },
      ]),
    ).not.toThrow();
    engine.dispose();
  });
});
