import fs from 'node:fs';
import path from 'node:path';
import audioManifest from '../data/audio_manifest.json';

const OUT_DIR = path.join(process.cwd(), 'public', 'audio');
fs.mkdirSync(OUT_DIR, { recursive: true });

function writeWav(filePath: string, sampleRate: number, channels: Float32Array[]): void {
  const numChannels = channels.length;
  const numSamples = channels[0]!.length;
  const bytesPerSample = 2;
  const dataSize = numSamples * numChannels * bytesPerSample;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28);
  buf.writeUInt16LE(numChannels * bytesPerSample, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch]![i]!));
      buf.writeInt16LE(Math.round(sample * 32767), offset);
      offset += 2;
    }
  }
  fs.writeFileSync(filePath, buf);
}

// Deterministic noise generator for reproducible placeholder WAV synthesis
function makeNoise(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 4294967296) * 2 - 1;
  };
}

function padLoop(core: Float32Array, padSamples: number): Float32Array {
  const L = core.length;
  const out = new Float32Array(L + 2 * padSamples);
  // [0.5s tail] + [full loop L] + [0.5s head] (ARCHITECTURE §6)
  for (let i = 0; i < padSamples; i++) {
    out[i] = core[L - padSamples + i]!;
  }
  out.set(core, padSamples);
  for (let i = 0; i < padSamples; i++) {
    out[padSamples + L + i] = core[i]!;
  }
  return out;
}

function synthSfx(id: string, variantIdx: number, durationSec: number, sr: number): Float32Array {
  const n = Math.max(256, Math.round(durationSec * sr));
  const out = new Float32Array(n);
  const rand = makeNoise(id.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 1351) + variantIdx * 97);
  const pitchShift = 1 + (variantIdx - 1) * 0.035;

  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const p = t / durationSec;
    let v = 0;

    if (id === 'ui_tap' || id === 'ui_slider') {
      // Dry wooden clapper / abacus bead click (midrange, starts immediately)
      const f = (id === 'ui_slider' ? 1150 : 780) * pitchShift;
      const env = Math.exp(-t * (id === 'ui_slider' ? 120 : 65));
      v = (Math.sin(2 * Math.PI * f * t) * 0.7 + Math.sin(2 * Math.PI * f * 1.9 * t) * 0.3 + rand() * 0.15) * env * 0.25;
    } else if (id === 'ui_confirm') {
      // Heavy stone seal thump + paper crispness
      const env = Math.exp(-t * 22);
      v = (Math.sin(2 * Math.PI * 190 * pitchShift * t) * 0.7 + Math.sin(2 * Math.PI * 420 * t) * 0.25 + rand() * 0.2 * Math.exp(-t * 50)) * env * 0.38;
    } else if (id === 'ui_back' || id === 'ui_tab') {
      // Soft paper slide / page turn
      const env = Math.sin(Math.PI * p) * Math.exp(-t * 8);
      v = (rand() * 0.55 + Math.sin(2 * Math.PI * 520 * pitchShift * t) * 0.12) * env * 0.22;
    } else if (id === 'ui_denied') {
      // Two dull wooden knocks
      const k1 = t < 0.07 ? Math.exp(-t * 55) : 0;
      const k2 = t >= 0.09 ? Math.exp(-(t - 0.09) * 55) : 0;
      v = Math.sin(2 * Math.PI * 240 * t) * (k1 + k2) * 0.35;
    } else if (id === 'sea_end') {
      // Deep hide drum with strong mid attack (>180Hz for phone speakers per AU§9.5) + long tail
      const f = 140 + 180 * Math.exp(-t * 26);
      const env = Math.exp(-t * 3.1);
      const attack = rand() * Math.exp(-t * 60) * 0.35;
      v = (Math.sin(2 * Math.PI * f * t) * 0.75 + Math.sin(2 * Math.PI * 280 * t) * 0.25 * Math.exp(-t * 9) + attack) * env * 0.65;
    } else if (id.startsWith('sea_')) {
      // Distinct 4-season cues (AU§5.2 & AU§14.2)
      const motif =
        id === 'sea_spring'
          ? [440, 523.25, 587.33] // rising flute 3 notes (A C D)
          : id === 'sea_summer'
            ? [587.33, 659.25, 587.33] // warm sheng + rain shimmer
            : id === 'sea_autumn'
              ? [659.25, 587.33, 440] // sickle swish + plucked zither descending
              : [330, 293.66, 220]; // cold wind + low sustained note
      const seg = Math.min(2, Math.floor(p * 3));
      const localT = t - (seg * durationSec) / 3;
      const f = motif[seg]!;
      const env = Math.sin(Math.min(1, localT / 0.05) * (Math.PI / 2)) * Math.exp(-localT * (id === 'sea_winter' ? 2.0 : 4.2));
      const wind = id === 'sea_winter' || id === 'sea_summer' ? rand() * 0.12 * Math.sin(Math.PI * p) : 0;
      v = (Math.sin(2 * Math.PI * f * t) * 0.6 + Math.sin(2 * Math.PI * f * 2 * t) * 0.18) * env * 0.42 + wind;
    } else if (id === 'eco_grain_in' || id === 'eco_grain_out') {
      // Unhusked grain pouring / sack dragging
      const env = Math.sin(Math.PI * p);
      const grainMod = 0.6 + 0.4 * Math.sin(2 * Math.PI * (id === 'eco_grain_in' ? 24 : 9) * t);
      v = (rand() * 0.45 * grainMod + Math.sin(2 * Math.PI * (id === 'eco_grain_in' ? 380 : 210) * t) * 0.15) * env * 0.35;
    } else if (id === 'eco_silver') {
      // Heavy silver ingot placed on wood (NOT casino coins!)
      const env = Math.exp(-t * 16);
      v = (Math.sin(2 * Math.PI * 310 * pitchShift * t) * 0.55 + Math.sin(2 * Math.PI * 860 * pitchShift * t) * 0.25 * Math.exp(-t * 25)) * env * 0.4;
    } else if (id === 'eco_build_start' || id === 'eco_build_done') {
      // Hammer on wood (+ small gong on done)
      const hit1 = Math.exp(-t * 30);
      const hit2 = t > 0.3 ? Math.exp(-(t - 0.3) * 28) : 0;
      const gong = id === 'eco_build_done' && t > 0.25 ? Math.sin(2 * Math.PI * 523.25 * (t - 0.25)) * Math.exp(-(t - 0.25) * 3.8) * 0.4 : 0;
      v = (Math.sin(2 * Math.PI * 260 * pitchShift * t) * (hit1 + hit2) * 0.45 + gong);
    } else if (id === 'eco_famine') {
      // Empty wooden bowl dropped on dirt floor, short bounce, then silence (AU§5.2)
      const b1 = Math.exp(-t * 18);
      const b2 = t > 0.28 ? Math.exp(-(t - 0.28) * 24) * 0.55 : 0;
      const b3 = t > 0.48 ? Math.exp(-(t - 0.48) * 32) * 0.25 : 0;
      v = (Math.sin(2 * Math.PI * 340 * t) * 0.65 + Math.sin(2 * Math.PI * 510 * t) * 0.25) * (b1 + b2 + b3) * 0.65;
    } else if (id === 'war_raid') {
      // Urgent fast knocking on hollow wooden village alarm block
      const strike = (t * 7.5) % 1;
      const env = Math.exp(-strike * 28) * (1 - p * 0.25);
      v = (Math.sin(2 * Math.PI * 460 * t) * 0.65 + Math.sin(2 * Math.PI * 720 * t) * 0.3) * env * 0.65;
    } else if (id === 'war_clash') {
      // Wood shields + iron impact (no screams)
      const env = Math.exp(-t * 7.5);
      v = (rand() * 0.5 * Math.exp(-t * 14) + Math.sin(2 * Math.PI * 220 * pitchShift * t) * 0.45 + Math.sin(2 * Math.PI * 690 * pitchShift * t) * 0.25) * env * 0.55;
    } else if (id === 'war_win') {
      // Drum + ascending pipa pentatonic sweep (A C D E)
      const notes = [440, 523.25, 587.33, 659.25];
      const idx = Math.min(3, Math.floor(p * 4));
      const lt = t - (idx * durationSec) / 4;
      const f = notes[idx]!;
      const drum = Math.sin(2 * Math.PI * 165 * t) * Math.exp(-t * 8) * 0.4;
      const pipa = (Math.sin(2 * Math.PI * f * t) * 0.65 + Math.sin(2 * Math.PI * f * 2 * t) * 0.2) * Math.exp(-lt * 4.5) * 0.55;
      v = drum + pipa;
    } else if (id === 'war_lose') {
      // Single low drum + slow descending fiddle slide (E -> D -> C -> A)
      const f = 440 - 210 * p;
      const drum = Math.sin(2 * Math.PI * 150 * t) * Math.exp(-t * 6) * 0.45;
      const fiddle = Math.sin(2 * Math.PI * f * t) * Math.sin(Math.PI * p) * 0.42;
      v = drum + fiddle;
    }

    // Gentle 3ms fade-out at end to avoid DC click (zero silence at start!)
    const tailFade = i > n - 64 ? (n - i) / 64 : 1;
    out[i] = Math.max(-0.89, Math.min(0.89, v * tailFade));
  }
  return out;
}

function synthAmbience(id: string, sr: number, loopSamples: number, padSamples: number): Float32Array {
  const core = new Float32Array(loopSamples);
  const rand = makeNoise(id.split('').reduce((a, c) => a * 37 + c.charCodeAt(0), 2026));
  const LSec = loopSamples / sr;
  let lp = 0;

  for (let i = 0; i < loopSamples; i++) {
    const t = i / sr;
    // Period-locked modulation so core[0] matches core[L] seamlessly
    const windMod = 0.5 + 0.5 * Math.sin((2 * Math.PI * 2 * t) / LSec);
    const raw = rand();
    const alpha = id === 'amb_winter' ? 0.04 : id === 'amb_summer' ? 0.14 : 0.07;
    lp = lp + alpha * (raw - lp);

    let extra = 0;
    if (id === 'amb_spring') {
      // Distant gentle bird / stream ripple (period-locked)
      const pulse = Math.pow(Math.max(0, Math.sin((2 * Math.PI * 3 * t) / LSec)), 12);
      extra = Math.sin(2 * Math.PI * 880 * t) * pulse * 0.025;
    } else if (id === 'amb_summer') {
      // Subtle cicada pulse
      const pulse = 0.5 + 0.5 * Math.sin((2 * Math.PI * 4 * t) / LSec);
      extra = Math.sin(2 * Math.PI * 1400 * t) * pulse * 0.012;
    } else if (id === 'amb_autumn') {
      // Breeze over grain stalks
      extra = lp * windMod * 0.06;
    } else if (id === 'amb_winter') {
      // Low howling wind (period-locked harmonic)
      extra = Math.sin(2 * Math.PI * 180 * t) * windMod * 0.03;
    }
    core[i] = Math.max(-0.5, Math.min(0.5, lp * 0.12 * (0.6 + 0.4 * windMod) + extra));
  }
  return padLoop(core, padSamples);
}

function synthVillageMusic(sr: number, loopSamples: number, padSamples: number): [Float32Array, Float32Array] {
  const left = new Float32Array(loopSamples);
  const right = new Float32Array(loopSamples);
  const LSec = loopSamples / sr;
  // AU§1 motif: A C D E D (ends unresolved) played sparsely on plucked zither + airy flute
  const events: Array<{ t: number; freq: number; dur: number; amp: number; pan: number }> = [
    { t: 0.4, freq: 220.0, dur: 2.2, amp: 0.18, pan: -0.25 }, // A3
    { t: 2.2, freq: 261.63, dur: 1.8, amp: 0.16, pan: 0.15 }, // C4
    { t: 4.0, freq: 293.66, dur: 2.0, amp: 0.17, pan: -0.1 }, // D4
    { t: 6.2, freq: 329.63, dur: 2.4, amp: 0.18, pan: 0.25 }, // E4
    { t: 8.6, freq: 293.66, dur: 2.8, amp: 0.16, pan: 0.0 }, // D4 (unresolved)
    { t: 12.2, freq: 220.0, dur: 2.0, amp: 0.12, pan: -0.2 }, // soft echo A3
    { t: 13.8, freq: 293.66, dur: 1.8, amp: 0.11, pan: 0.2 }, // soft D4
  ];

  for (let i = 0; i < loopSamples; i++) {
    const t = i / sr;
    let l = 0;
    let r = 0;
    // Soft low A drone breathing gently across loop period
    const breath = 0.03 * (0.5 + 0.5 * Math.sin((2 * Math.PI * t) / LSec));
    const drone = Math.sin(2 * Math.PI * 110 * t) * breath;
    l += drone;
    r += drone;

    for (const ev of events) {
      const dt = t - ev.t;
      if (dt >= 0 && dt < ev.dur) {
        const env = Math.min(1, dt / 0.015) * Math.exp(-dt * 2.1);
        const pluck = (Math.sin(2 * Math.PI * ev.freq * dt) * 0.72 + Math.sin(2 * Math.PI * ev.freq * 2 * dt) * 0.22) * env * ev.amp;
        l += pluck * (0.5 - ev.pan * 0.5);
        r += pluck * (0.5 + ev.pan * 0.5);
      }
    }
    left[i] = Math.max(-0.7, Math.min(0.7, l));
    right[i] = Math.max(-0.7, Math.min(0.7, r));
  }
  return [padLoop(left, padSamples), padLoop(right, padSamples)];
}

let generated = 0;
const PAD_SEC = audioManifest.music_loop_rule.loop_pad_sec;

// Phase 1 SFX (21 IDs, 36 files)
for (const sfx of audioManifest.sfx) {
  if (sfx.phase !== 1) continue;
  for (let v = 1; v <= sfx.variants; v++) {
    const fname = `${sfx.id}_${String(v).padStart(2, '0')}.wav`;
    const pcm = synthSfx(sfx.id, v, sfx.durationSec, 22050);
    writeWav(path.join(OUT_DIR, fname), 22050, [pcm]);
    generated++;
  }
}

// Phase 1 Ambience (4 files)
for (const amb of audioManifest.ambience) {
  if (amb.phase !== 1) continue;
  const padSamples = Math.round(amb.sampleRate * PAD_SEC);
  const pcm = synthAmbience(amb.id, amb.sampleRate, amb.loopSamples, padSamples);
  writeWav(path.join(OUT_DIR, `${amb.id}.wav`), amb.sampleRate, [pcm]);
  generated++;
}

// Phase 1 Music (mus_village)
for (const mus of audioManifest.music) {
  if (mus.phase !== 1) continue;
  const padSamples = Math.round(mus.sampleRate * PAD_SEC);
  const [l, r] = synthVillageMusic(mus.sampleRate, mus.loopSamples, padSamples);
  writeWav(path.join(OUT_DIR, `${mus.id}.wav`), mus.sampleRate, [l, r]);
  generated++;
}

console.log(`Generated ${generated} Phase 1 placeholder WAV files in public/audio/`);
