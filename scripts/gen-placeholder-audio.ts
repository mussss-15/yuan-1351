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
    } else if (id === 'war_start') {
      // Battle war drum + short bronze horn call (distinct from sea_end)
      const drum = Math.sin(2 * Math.PI * (185 + 90 * Math.exp(-t * 20)) * t) * Math.exp(-t * 4.2) * 0.55;
      const horn =
        t > 0.12
          ? (Math.sin(2 * Math.PI * 330 * t) * 0.4 + Math.sin(2 * Math.PI * 660 * t) * 0.2) *
            Math.sin(Math.min(1, (t - 0.12) / 0.12) * (Math.PI / 2)) *
            Math.exp(-(t - 0.12) * 2.2)
          : 0;
      v = drum + horn;
    } else if (id === 'war_spear') {
      // Heavy wooden spear shafts planting + metallic tip lock
      const thump = Math.sin(2 * Math.PI * 240 * pitchShift * t) * Math.exp(-t * 24) * 0.5;
      const metal = Math.sin(2 * Math.PI * 1240 * pitchShift * t) * Math.exp(-t * 18) * 0.28;
      v = thump + metal + rand() * 0.22 * Math.exp(-t * 32);
    } else if (id === 'war_horse') {
      // Rhythmic galloping hoofbeats (triple-beat cadence)
      const beat = (t * 9.5) % 1;
      const hoof = Math.exp(-beat * 34) * (0.65 + 0.35 * Math.sin(2 * Math.PI * 2.4 * t));
      v = (Math.sin(2 * Math.PI * 210 * pitchShift * t) * 0.55 + rand() * 0.35) * hoof * Math.sin(Math.PI * p) * 0.65;
    } else if (id === 'war_volley') {
      // Twang of bows + sharp whistling arrows
      const twang = Math.sin(2 * Math.PI * (520 + 280 * Math.exp(-t * 16)) * pitchShift * t) * Math.exp(-t * 12) * 0.35;
      const whoosh = rand() * Math.sin(Math.PI * p) * 0.38;
      v = twang + whoosh;
    } else if (id === 'war_counter') {
      // Crisp double bronze chime + sharp plucked accent (counter tactic won!)
      const c1 = Math.sin(2 * Math.PI * 659.25 * t) * Math.exp(-t * 7) * 0.45;
      const c2 = t > 0.14 ? Math.sin(2 * Math.PI * 880 * (t - 0.14)) * Math.exp(-(t - 0.14) * 5.5) * 0.5 : 0;
      v = c1 + c2;
    } else if (id === 'war_allin') {
      // Rapid escalating war drum roll (Beat 2 all-in / gamble)
      const roll = Math.exp(-((t * 12) % 1) * 18);
      v = (Math.sin(2 * Math.PI * 200 * t) * 0.6 + rand() * 0.25) * roll * (0.4 + 0.6 * p) * 0.65;
    } else if (id === 'war_retreat') {
      // Descending horn signal (orderly retreat, distinct from war_lose)
      const f = 523.25 - 160 * p;
      v = (Math.sin(2 * Math.PI * f * t) * 0.5 + Math.sin(2 * Math.PI * f * 2 * t) * 0.15) * Math.sin(Math.PI * p) * 0.48;
    } else if (id === 'war_fire') {
      // Crackling fire burst
      const crack = Math.pow(Math.abs(rand()), 3) * (rand() > 0 ? 1 : -1);
      v = (rand() * 0.25 + crack * 0.85) * Math.sin(Math.PI * p) * 0.55;
    } else if (id === 'war_march') {
      // Steady footstep + drum cadence (army training / march)
      const step = (t * 4.0) % 1;
      const env = Math.exp(-step * 26);
      v = (Math.sin(2 * Math.PI * 195 * pitchShift * t) * 0.5 + rand() * 0.35) * env * 0.5;
    } else if (id === 'ui_dice_name') {
      // Bamboo divination sticks rattle (สุ่มชื่อ)
      const clack = Math.pow(Math.abs(Math.sin(2 * Math.PI * 18 * t)), 6);
      const env = Math.exp(-t * 9);
      v = (Math.sin(2 * Math.PI * 960 * pitchShift * t) * 0.55 + rand() * 0.35) * clack * env * 0.35;
    } else if (id === 'eco_trade') {
      // Wooden abacus beads + silver weight clink
      const env = Math.exp(-t * 14);
      v = (Math.sin(2 * Math.PI * 840 * pitchShift * t) * 0.5 + Math.sin(2 * Math.PI * 1420 * t) * 0.35 + rand() * 0.15) * env * 0.34;
    } else if (id === 'eco_caravan') {
      // Caravan mule bell + cart wheel creak
      const bell = Math.sin(2 * Math.PI * 1050 * pitchShift * t) * Math.exp(-t * 5.5);
      const step = Math.sin(2 * Math.PI * 260 * t) * Math.exp(-((t * 3) % 1) * 18);
      v = (bell * 0.55 + step * 0.35) * 0.42;
    } else if (id === 'pol_event' || id === 'pol_envoy') {
      // Crisp wooden gavel / messenger bamboo clapper + resonant tone
      const env = Math.exp(-t * 7.5);
      const f = (id === 'pol_event' ? 523.25 : 440) * pitchShift;
      v = (Math.sin(2 * Math.PI * f * t) * 0.65 + Math.sin(2 * Math.PI * f * 1.5 * t) * 0.25 + rand() * 0.12 * Math.exp(-t * 45)) * env * 0.45;
    } else if (id === 'pol_edict' || id === 'pol_pact') {
      // Imperial jade seal stamp + ceremonial chime
      const stamp = Math.sin(2 * Math.PI * 175 * t) * Math.exp(-t * 16);
      const chime = Math.sin(2 * Math.PI * (id === 'pol_edict' ? 587.33 : 659.25) * t) * Math.exp(-t * 3.8);
      v = (stamp * 0.5 + chime * 0.55) * 0.48;
    } else if (id === 'pol_betray' || id === 'pol_rebel') {
      // Dramatic low gong + torn banner / rebel drum swell
      const gongF = id === 'pol_rebel' ? 130.8 : 146.8;
      const env = Math.exp(-t * 1.8);
      const shimmer = Math.sin(2 * Math.PI * gongF * 2.71 * t) * 0.35;
      v = (Math.sin(2 * Math.PI * gongF * t) * 0.65 + shimmer + rand() * 0.25 * Math.exp(-t * 12)) * env * 0.6;
    } else if (id === 'pol_rankup') {
      // Ascending ceremonial pentatonic fanfare (A -> C -> D -> E)
      const notes = [440, 523.25, 587.33, 659.25];
      const idx = Math.min(3, Math.floor(p * 4));
      const lt = t - (idx * durationSec) / 4;
      const f = notes[idx]!;
      const env = Math.min(1, lt / 0.02) * Math.exp(-lt * 3.5);
      v = (Math.sin(2 * Math.PI * f * t) * 0.7 + Math.sin(2 * Math.PI * f * 2 * t) * 0.22) * env * 0.5;
    } else if (id === 'pol_chronicle') {
      // Brush stroke on paper + soft chime
      const brush = rand() * Math.sin(Math.PI * p) * 0.28;
      const note = Math.sin(2 * Math.PI * 523.25 * pitchShift * t) * Math.exp(-t * 6) * 0.25;
      v = brush + note;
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
    } else if (id === 'amb_field') {
      // Open battlefield wind + distant banner snap
      const gust = Math.pow(0.5 + 0.5 * Math.sin((2 * Math.PI * 3 * t) / LSec), 4);
      extra = lp * gust * 0.09 + Math.sin(2 * Math.PI * 140 * t) * gust * 0.02;
    } else if (id === 'amb_night') {
      // Quiet night air + gentle cricket pulse
      const chirp = Math.pow(Math.max(0, Math.sin((2 * Math.PI * 6 * t) / LSec)), 16);
      extra = Math.sin(2 * Math.PI * 2600 * t) * chirp * 0.015;
    } else if (id === 'amb_market') {
      // Bustling Yuan town market murmur + periodic wooden cart / chatter swell
      const chatter = 0.5 + 0.5 * Math.sin((2 * Math.PI * 5 * t) / LSec);
      extra = lp * chatter * 0.14 + Math.sin(2 * Math.PI * 420 * t) * chatter * 0.015;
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

function synthThemedMusic(
  kind: 'mus_title' | 'mus_town' | 'mus_hunger',
  sr: number,
  loopSamples: number,
  padSamples: number,
): [Float32Array, Float32Array] {
  const left = new Float32Array(loopSamples);
  const right = new Float32Array(loopSamples);
  const LSec = loopSamples / sr;
  const motif =
    kind === 'mus_title'
      ? [220.0, 261.63, 293.66, 329.63, 293.66, 220.0, 196.0, 220.0]
      : kind === 'mus_town'
        ? [293.66, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66, 261.63]
        : [220.0, 196.0, 174.61, 164.81, 174.61, 164.81, 146.83, 164.81];
  const stepSec = LSec / motif.length;

  for (let i = 0; i < loopSamples; i++) {
    const t = i / sr;
    const idx = Math.floor(t / stepSec) % motif.length;
    const dt = t - idx * stepSec;
    const f = motif[idx]!;
    const env = Math.min(1, dt / 0.06) * Math.exp(-dt * (kind === 'mus_town' ? 1.8 : 1.1));
    const voice =
      (Math.sin(2 * Math.PI * f * t) * 0.65 +
        Math.sin(2 * Math.PI * f * 2 * t) * (kind === 'mus_hunger' ? 0.1 : 0.22)) *
      env *
      (kind === 'mus_hunger' ? 0.15 : 0.18);
    const droneF = kind === 'mus_hunger' ? 82.41 : 110.0;
    const drone = Math.sin(2 * Math.PI * droneF * t) * 0.035;
    left[i] = Math.max(-0.7, Math.min(0.7, voice * 0.9 + drone));
    right[i] = Math.max(-0.7, Math.min(0.7, voice * 1.0 + drone));
  }
  return [padLoop(left, padSamples), padLoop(right, padSamples)];
}

/**
 * Synchronized 2-layer combat music (AU§3 + ARCHITECTURE §6):
 * - base: tense war drum ostinato + low drone (Beat 1 + Beat 2)
 * - pipa: urgent plucked pentatonic melody A-C-D-E-D (fades in on Beat 2, exact same length)
 */
function synthBattleMusicLayers(
  sr: number,
  loopSamples: number,
  padSamples: number,
): { base: [Float32Array, Float32Array]; pipa: [Float32Array, Float32Array] } {
  const baseL = new Float32Array(loopSamples);
  const baseR = new Float32Array(loopSamples);
  const pipaL = new Float32Array(loopSamples);
  const pipaR = new Float32Array(loopSamples);
  const LSec = loopSamples / sr;
  const beats = 24; // 12s -> 120 BPM (exact integer cycles per loop!)
  const beatDur = LSec / beats;
  const pipaNotes = [440, 523.25, 587.33, 659.25, 587.33, 523.25, 440, 392.0];

  for (let i = 0; i < loopSamples; i++) {
    const t = i / sr;
    const beatPos = (t / beatDur) % 1;
    const beatIdx = Math.floor(t / beatDur) % beats;

    // Layer 1 (Base): driving war drum + tension drone
    const accent = beatIdx % 4 === 0 ? 1.0 : beatIdx % 2 === 0 ? 0.65 : 0.35;
    const drumF = 165 + 75 * Math.exp(-beatPos * 28);
    const drum = Math.sin(2 * Math.PI * drumF * (beatPos * beatDur)) * Math.exp(-beatPos * 12) * accent * 0.24;
    const drone = Math.sin(2 * Math.PI * 110 * t) * 0.045;
    baseL[i] = Math.max(-0.7, Math.min(0.7, drum + drone));
    baseR[i] = Math.max(-0.7, Math.min(0.7, drum * 0.95 + drone));

    // Layer 2 (Pipa): urgent eighth-note arpeggio synchronized to exact beat grid
    const subPos = (t / (beatDur / 2)) % 1;
    const subIdx = Math.floor(t / (beatDur / 2));
    const f = pipaNotes[subIdx % pipaNotes.length]!;
    const pEnv = Math.min(1, subPos / 0.04) * Math.exp(-subPos * 7.5);
    const pTone = (Math.sin(2 * Math.PI * f * t) * 0.7 + Math.sin(2 * Math.PI * f * 2 * t) * 0.25) * pEnv * 0.2;
    pipaL[i] = Math.max(-0.7, Math.min(0.7, pTone * 0.85));
    pipaR[i] = Math.max(-0.7, Math.min(0.7, pTone * 1.0));
  }

  return {
    base: [padLoop(baseL, padSamples), padLoop(baseR, padSamples)],
    pipa: [padLoop(pipaL, padSamples), padLoop(pipaR, padSamples)],
  };
}

let generated = 0;
const PAD_SEC = audioManifest.music_loop_rule.loop_pad_sec;
const TARGET_MAX_PHASE = 3;

// Phase 1–3 SFX
for (const sfx of audioManifest.sfx) {
  if (sfx.phase > TARGET_MAX_PHASE) continue;
  for (let v = 1; v <= sfx.variants; v++) {
    const fname = `${sfx.id}_${String(v).padStart(2, '0')}.wav`;
    const pcm = synthSfx(sfx.id, v, sfx.durationSec, 22050);
    writeWav(path.join(OUT_DIR, fname), 22050, [pcm]);
    generated++;
  }
}

// Phase 1–3 Ambience
for (const amb of audioManifest.ambience) {
  if (amb.phase > TARGET_MAX_PHASE) continue;
  const padSamples = Math.round(amb.sampleRate * PAD_SEC);
  const pcm = synthAmbience(amb.id, amb.sampleRate, amb.loopSamples, padSamples);
  writeWav(path.join(OUT_DIR, `${amb.id}.wav`), amb.sampleRate, [pcm]);
  generated++;
}

// Phase 1–3 Music (mus_village, 2-layer mus_battle, mus_title, mus_town, mus_hunger)
for (const mus of audioManifest.music) {
  if (mus.phase > TARGET_MAX_PHASE) continue;
  const padSamples = Math.round(mus.sampleRate * PAD_SEC);
  if (mus.id === 'mus_village') {
    const [l, r] = synthVillageMusic(mus.sampleRate, mus.loopSamples, padSamples);
    writeWav(path.join(OUT_DIR, `${mus.layers[0]}.wav`), mus.sampleRate, [l, r]);
    generated++;
  } else if (mus.id === 'mus_battle') {
    const { base, pipa } = synthBattleMusicLayers(mus.sampleRate, mus.loopSamples, padSamples);
    writeWav(path.join(OUT_DIR, `${mus.layers[0]}.wav`), mus.sampleRate, base);
    writeWav(path.join(OUT_DIR, `${mus.layers[1]}.wav`), mus.sampleRate, pipa);
    generated += 2;
  } else if (mus.id === 'mus_title' || mus.id === 'mus_town' || mus.id === 'mus_hunger') {
    const [l, r] = synthThemedMusic(mus.id, mus.sampleRate, mus.loopSamples, padSamples);
    writeWav(path.join(OUT_DIR, `${mus.layers[0]}.wav`), mus.sampleRate, [l, r]);
    generated++;
  }
}

console.log(`Generated ${generated} Phase 1–3 placeholder WAV files in public/audio/`);
