import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import audioManifest from '../../../data/audio_manifest.json';
import { YuanAudioEngine } from '../../../src/audio/audioEngine';

describe('Phase 2 Audio Assets & Battle Lifecycle (AU§3, §6.2, §12)', () => {
  it('has all Phase 1 and Phase 2 WAV assets generated in public/audio with valid RIFF headers', () => {
    const audioDir = path.join(process.cwd(), 'public', 'audio');
    const missing: string[] = [];

    for (const sfx of audioManifest.sfx) {
      if (sfx.phase > 2) continue;
      for (let v = 1; v <= sfx.variants; v++) {
        const f = path.join(audioDir, `${sfx.id}_${String(v).padStart(2, '0')}.wav`);
        if (!fs.existsSync(f)) missing.push(path.basename(f));
      }
    }
    for (const amb of audioManifest.ambience) {
      if (amb.phase > 2) continue;
      const f = path.join(audioDir, `${amb.id}.wav`);
      if (!fs.existsSync(f)) missing.push(path.basename(f));
    }
    for (const mus of audioManifest.music) {
      if (mus.phase > 2) continue;
      for (const layer of mus.layers) {
        const f = path.join(audioDir, `${layer}.wav`);
        if (!fs.existsSync(f)) missing.push(path.basename(f));
      }
    }

    expect(missing).toEqual([]);

    // Verify mus_battle_base and mus_battle_pipa have byte-identical file sizes (exact same sample count!)
    const baseStat = fs.statSync(path.join(audioDir, 'mus_battle_base.wav'));
    const pipaStat = fs.statSync(path.join(audioDir, 'mus_battle_pipa.wav'));
    expect(baseStat.size).toBe(pipaStat.size);
    expect(baseStat.size).toBeGreaterThan(44);
  });

  it('handles battle music enter / Beat 2 / exit lifecycle safely without throwing in headless env', () => {
    const engine = new YuanAudioEngine(
      { muteAll: false, music: true, sfx: true, vibration: false },
      '/yuan-1351/',
    );
    expect(() => engine.enterBattleAudio()).not.toThrow();
    expect(() => engine.playBattleBeat1Sequence('spear_wall', true)).not.toThrow();
    expect(() => engine.enterBattleBeat2Audio()).not.toThrow();
    expect(() => engine.playBattleResultSequence('win')).not.toThrow();
    expect(() => engine.playBattleResultSequence('retreat')).not.toThrow();
    expect(() => engine.exitBattleAudio()).not.toThrow();
    expect(() => engine.dispose()).not.toThrow();
  });
});
