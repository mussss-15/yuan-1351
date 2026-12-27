import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import audioManifest from '../../../data/audio_manifest.json';
import { YuanAudioEngine } from '../../../src/audio/audioEngine';

describe('Phase 1 Audio Assets & Fault Tolerance (AU§12, AU§14.7)', () => {
  it('has every Phase 1 placeholder WAV file on disk with real manifest IDs', () => {
    const audioDir = path.join(process.cwd(), 'public', 'audio');
    let checked = 0;

    for (const sfx of audioManifest.sfx) {
      if (sfx.phase !== 1) continue;
      for (let v = 1; v <= sfx.variants; v++) {
        const fname = `${sfx.id}_${String(v).padStart(2, '0')}.wav`;
        const full = path.join(audioDir, fname);
        expect(fs.existsSync(full), `Missing ${fname}`).toBe(true);
        expect(fs.statSync(full).size).toBeGreaterThan(44);
        checked++;
      }
    }
    for (const amb of audioManifest.ambience) {
      if (amb.phase !== 1) continue;
      const full = path.join(audioDir, `${amb.id}.wav`);
      expect(fs.existsSync(full), `Missing ${amb.id}.wav`).toBe(true);
      checked++;
    }
    for (const mus of audioManifest.music) {
      if (mus.phase !== 1) continue;
      for (const layer of mus.layers) {
        const full = path.join(audioDir, `${layer}.wav`);
        expect(fs.existsSync(full), `Missing ${layer}.wav`).toBe(true);
        checked++;
      }
    }
    expect(checked).toBe(41);
  });

  it('does not throw when an audio file is missing (AU§14.7)', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ ok: false, status: 404 } as Response);

    const engine = new YuanAudioEngine({ muteAll: false, music: true, sfx: true, vibration: false });
    const res1 = await engine.loadBuffer('/yuan-1351/audio/missing_file_01.wav');
    const res2 = await engine.loadBuffer('/yuan-1351/audio/missing_file_01.wav');

    expect(res1).toBeNull();
    expect(res2).toBeNull();
    // Should warn once per missing URL and cache null
    expect(warnSpy).toHaveBeenCalledTimes(1);

    fetchSpy.mockRestore();
    warnSpy.mockRestore();
  });
});
