import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFoleyCueList, DURATION_FRAMES, FPS } from '../src/cueSheet.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '..', 'out');
fs.mkdirSync(outDir, { recursive: true });

const SAMPLE_RATE = 48000;
const TOTAL_SECONDS = DURATION_FRAMES / FPS;
const TOTAL_SAMPLES = Math.ceil(TOTAL_SECONDS * SAMPLE_RATE);

const leftBuf = new Float32Array(TOTAL_SAMPLES);
const rightBuf = new Float32Array(TOTAL_SAMPLES);

// Deterministic PRNG so foley synthesis is 100% reproducible
let rngState = 0x6d2b79f5;
function randWhite() {
  rngState = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1.0;
}

// 2-pole State-Variable Filter (lowpass / bandpass / highpass) for physical material resonances & air whooshes
function createSvf() {
  let ic1eq = 0;
  let ic2eq = 0;
  return {
    process(x, cutoffHz, q = 0.8) {
      const f = Math.min(0.45, Math.max(0.001, cutoffHz / SAMPLE_RATE));
      const g = Math.tan(Math.PI * f);
      const k = 1 / Math.max(0.15, q);
      const a1 = 1 / (1 + g * (g + k));
      const a2 = g * a1;
      const a3 = g * a2;
      const v3 = x - ic2eq;
      const v1 = a1 * ic1eq + a2 * v3;
      const v2 = ic2eq + a2 * ic1eq + a3 * v3;
      ic1eq = 2 * v1 - ic1eq;
      ic2eq = 2 * v2 - ic2eq;
      const lp = v2;
      const bp = v1;
      const hp = x - k * v1 - v2;
      return { lp, bp, hp };
    },
  };
}

function mixStereoSample(startSample, monoWave, gain = 1.0, pan = 0.0) {
  const clampedPan = Math.max(-0.85, Math.min(0.85, pan));
  const angle = ((clampedPan + 1) * 0.5) * (Math.PI * 0.5);
  const gL = Math.cos(angle) * gain;
  const gR = Math.sin(angle) * gain;
  // Tiny 0.18ms Haas micro-delay on opposite ear for realistic studio physical depth
  const haasOffset = Math.round(Math.abs(clampedPan) * 9);
  const delayL = clampedPan > 0 ? haasOffset : 0;
  const delayR = clampedPan < 0 ? haasOffset : 0;

  for (let i = 0; i < monoWave.length; i++) {
    const s = monoWave[i];
    const idxL = startSample + i + delayL;
    const idxR = startSample + i + delayR;
    if (idxL >= 0 && idxL < TOTAL_SAMPLES) leftBuf[idxL] += s * gL;
    if (idxR >= 0 && idxR < TOTAL_SAMPLES) rightBuf[idxR] += s * gR;
  }
}

/**
 * 1. Physical Microswitch Mouse Click (crisp polycarbonate press + subtle 46ms spring release)
 */
function synthMouseClick(pitch = 1.0) {
  const dur = Math.floor(SAMPLE_RATE * 0.085);
  const out = new Float32Array(dur);
  const svf1 = createSvf();
  const svf2 = createSvf();

  const releaseStart = Math.floor(SAMPLE_RATE * 0.044);

  for (let i = 0; i < dur; i++) {
    const t = i / SAMPLE_RATE;
    // Down-stroke microswitch snap
    const imp1 = Math.exp(-t / 0.0014) * randWhite();
    const body1 =
      Math.exp(-t / 0.0055) *
      (0.55 * Math.sin(2 * Math.PI * 1920 * pitch * t) +
        0.35 * Math.sin(2 * Math.PI * 3650 * pitch * t) +
        0.45 * Math.sin(2 * Math.PI * 540 * pitch * t));
    const shell1 = svf1.process(imp1, 2750 * pitch, 2.4).bp * 1.8;

    // Up-stroke softer spring release
    let releaseSig = 0;
    if (i >= releaseStart) {
      const tr = (i - releaseStart) / SAMPLE_RATE;
      const imp2 = Math.exp(-tr / 0.0011) * randWhite();
      const body2 =
        Math.exp(-tr / 0.004) *
        (0.42 * Math.sin(2 * Math.PI * 2450 * pitch * tr) +
          0.25 * Math.sin(2 * Math.PI * 4200 * pitch * tr));
      releaseSig = (svf2.process(imp2, 3300 * pitch, 2.2).bp * 1.2 + body2) * 0.42;
    }

    out[i] = (shell1 + body1 * 0.65 + releaseSig) * 0.62;
  }
  return out;
}

/**
 * 2. Lubed Custom Mechanical Keyboard Switch (PBT keycap bottom-out thock + crisp POM stem contact)
 */
function synthMechanicalKey(pitch = 1.0, weight = 'normal') {
  const isBig = weight === 'big' || weight === 'space' || weight === 'return';
  const dur = Math.floor(SAMPLE_RATE * (isBig ? 0.11 : 0.072));
  const out = new Float32Array(dur);
  const svfLow = createSvf();
  const svfMid = createSvf();
  const upOffset = Math.floor(SAMPLE_RATE * (isBig ? 0.052 : 0.036));

  const baseBodyHz = weight === 'space' ? 195 : isBig ? 175 : 255;
  const cavityHz = weight === 'space' ? 430 : isBig ? 390 : 530;

  for (let i = 0; i < dur; i++) {
    const t = i / SAMPLE_RATE;
    const noise = randWhite();
    // Lubed housing thock (low-passed woody transient + fast pitch drop)
    const freqEnv = 1 + 0.85 * Math.exp(-t / 0.004);
    const thockBody =
      Math.exp(-t / (isBig ? 0.017 : 0.011)) *
      Math.sin(2 * Math.PI * baseBodyHz * pitch * freqEnv * t);
    const pbtCavity =
      Math.exp(-t / 0.0075) * Math.sin(2 * Math.PI * cavityHz * pitch * t) * 0.48;
    const stemTap =
      svfMid.process(noise * Math.exp(-t / 0.0024), 1480 * pitch, 1.9).bp *
      (isBig ? 1.15 : 0.95);
    const housingKnock = svfLow.process(noise * Math.exp(-t / 0.005), 420 * pitch, 1.2).lp * 0.9;

    // Subtle top-out keycap return clack
    let upClack = 0;
    if (i >= upOffset) {
      const tu = (i - upOffset) / SAMPLE_RATE;
      upClack =
        Math.exp(-tu / 0.0032) *
        Math.sin(2 * Math.PI * 1180 * pitch * tu) *
        (isBig ? 0.22 : 0.15);
    }

    out[i] = (thockBody * 0.72 + pbtCavity + stemTap + housingKnock + upClack) * (isBig ? 0.75 : 0.56);
  }
  return out;
}

/**
 * 3. Bold Red 'X' Competitor Takedown Strike (tactile felt-stamp punch + crisp paper/glass slash)
 */
function synthXSlash(pitch = 1.0) {
  const dur = Math.floor(SAMPLE_RATE * 0.16);
  const out = new Float32Array(dur);
  const svfBrush = createSvf();
  const svfImpact = createSvf();

  for (let i = 0; i < dur; i++) {
    const t = i / SAMPLE_RATE;
    const u = i / dur;
    const n = randWhite();

    // Fast 55ms marker/blade slash whoosh across the card
    const slashEnv = Math.sin(Math.PI * Math.min(1, t / 0.068)) ** 1.4 * (t < 0.068 ? 1 : 0);
    const slashCutoff = (900 + 2600 * Math.min(1, t / 0.055)) * pitch;
    const slashAir = svfBrush.process(n, slashCutoff, 1.8).bp * slashEnv * 0.85;

    // Solid damped low-mid stamp punch at t = 14ms so each X feels authoritative (never boomy)
    let stamp = 0;
    if (t >= 0.01) {
      const ts = t - 0.01;
      const pDrop = 1 + 1.4 * Math.exp(-ts / 0.009);
      const punch =
        Math.exp(-ts / 0.028) * Math.sin(2 * Math.PI * 128 * pitch * pDrop * ts) * 0.78;
      const snap =
        svfImpact.process(n * Math.exp(-ts / 0.004), 1650 * pitch, 1.5).bp * 0.95;
      stamp = punch + snap;
    }

    out[i] = (slashAir + stamp) * 0.68 * (1 - u * 0.2);
  }
  return out;
}

/**
 * 4. Velvet Air Lens Whoosh (Pure filtered air movement for Auto-Zoom In/Out & Scene Reveals — ZERO tonal synth!)
 */
function synthAirWhoosh(direction = 'in', longReveal = false) {
  const seconds = longReveal ? 0.34 : 0.25;
  const dur = Math.floor(SAMPLE_RATE * seconds);
  const out = new Float32Array(dur);
  const svfAir = createSvf();
  const svfWarm = createSvf();
  let brown = 0;

  for (let i = 0; i < dur; i++) {
    const u = i / dur;
    const w = randWhite();
    brown = (brown + 0.045 * w) * 0.965;
    const airSource = brown * 2.2 + w * 0.18;

    // Smooth bell envelope (raised cosine) so there is never an artificial click at start/end
    const env = Math.sin(Math.PI * u) ** 1.85;
    const curve = direction === 'in' ? Math.pow(u, 0.75) : 1 - Math.pow(u, 0.8);
    const cutoff = longReveal
      ? 180 + 1050 * Math.sin(Math.PI * u)
      : 210 + 780 * curve;

    const band = svfAir.process(airSource, cutoff, 1.15).bp;
    const warm = svfWarm.process(airSource, 260 + 220 * curve, 0.8).lp * 0.35;
    out[i] = (band * 0.85 + warm) * env * 0.34;
  }
  return out;
}

/**
 * 5. Dual-Curtain Mirrorless Camera Shutter Snap (for Snipping Tool Screenshot Capture)
 */
function synthShutterSnap() {
  const dur = Math.floor(SAMPLE_RATE * 0.13);
  const out = new Float32Array(dur);
  const svf1 = createSvf();
  const svf2 = createSvf();
  const curtain2 = Math.floor(SAMPLE_RATE * 0.029);

  for (let i = 0; i < dur; i++) {
    const t = i / SAMPLE_RATE;
    const n = randWhite();
    // Curtain 1 crisp blade release
    const c1 =
      svf1.process(n * Math.exp(-t / 0.0022), 2900, 2.1).bp * 1.5 +
      Math.exp(-t / 0.005) * Math.sin(2 * Math.PI * 1350 * t) * 0.45;

    // Curtain 2 mechanical latch 29ms later
    let c2 = 0;
    if (i >= curtain2) {
      const t2 = (i - curtain2) / SAMPLE_RATE;
      c2 =
        svf2.process(n * Math.exp(-t2 / 0.003), 1850, 1.8).bp * 1.45 +
        Math.exp(-t2 / 0.011) * Math.sin(2 * Math.PI * 340 * (1 + Math.exp(-t2 / 0.004)) * t2) * 0.55;
    }
    out[i] = (c1 + c2) * 0.72;
  }
  return out;
}

/**
 * 6. Tactile Card Deal / Swatch Detent Tick / Subtle Organic Pop
 */
function synthCardDeal() {
  const dur = Math.floor(SAMPLE_RATE * 0.065);
  const out = new Float32Array(dur);
  const svf = createSvf();
  for (let i = 0; i < dur; i++) {
    const t = i / SAMPLE_RATE;
    const n = randWhite();
    const paperSlide = svf.process(n * Math.exp(-t / 0.014), 1150 - t * 9000, 1.3).bp * 0.65;
    const settle = Math.exp(-t / 0.008) * Math.sin(2 * Math.PI * 290 * t) * 0.42;
    out[i] = (paperSlide + settle) * 0.55;
  }
  return out;
}

function synthUiTick(pitch = 1.0) {
  const dur = Math.floor(SAMPLE_RATE * 0.025);
  const out = new Float32Array(dur);
  const svf = createSvf();
  for (let i = 0; i < dur; i++) {
    const t = i / SAMPLE_RATE;
    const imp = svf.process(randWhite() * Math.exp(-t / 0.0012), 2100 * pitch, 2.5).bp;
    const wood = Math.exp(-t / 0.0042) * Math.sin(2 * Math.PI * 1080 * pitch * t) * 0.45;
    out[i] = (imp * 1.1 + wood) * 0.52;
  }
  return out;
}

function synthSoftPop(pitch = 1.0) {
  const dur = Math.floor(SAMPLE_RATE * 0.055);
  const out = new Float32Array(dur);
  for (let i = 0; i < dur; i++) {
    const t = i / SAMPLE_RATE;
    // Organic upward-sweeping droplet/taptic pop (360Hz -> 690Hz in 14ms, rapid clean decay)
    const f = (380 + 340 * (1 - Math.exp(-t / 0.007))) * pitch;
    const env = Math.min(1, t / 0.0015) * Math.exp(-t / 0.011);
    out[i] = Math.sin(2 * Math.PI * f * t) * env * 0.44;
  }
  return out;
}

// Render all frame-locked cues onto the silent stereo timeline (ZERO background music!)
const cues = buildFoleyCueList();
for (const cue of cues) {
  const startSample = Math.round((cue.frame / FPS) * SAMPLE_RATE);
  const pitch = cue.pitch ?? 1.0;
  const gain = cue.gain ?? 0.85;
  const pan = cue.pan ?? 0.0;

  let wave;
  switch (cue.type) {
    case 'mouse_click':
      wave = synthMouseClick(pitch);
      break;
    case 'key_tap':
      wave = synthMechanicalKey(pitch, 'normal');
      break;
    case 'key_space':
      wave = synthMechanicalKey(pitch, 'space');
      break;
    case 'key_return':
      wave = synthMechanicalKey(pitch, 'return');
      break;
    case 'key_big_thock':
      wave = synthMechanicalKey(pitch, 'big');
      break;
    case 'x_slash':
      wave = synthXSlash(pitch);
      break;
    case 'air_whoosh_in':
      wave = synthAirWhoosh('in', false);
      break;
    case 'air_whoosh_out':
      wave = synthAirWhoosh('out', false);
      break;
    case 'whoosh_reveal':
      wave = synthAirWhoosh('in', true);
      break;
    case 'shutter_snap':
      wave = synthShutterSnap();
      break;
    case 'card_deal':
      wave = synthCardDeal();
      break;
    case 'ui_tick':
      wave = synthUiTick(pitch);
      break;
    case 'soft_pop':
      wave = synthSoftPop(pitch);
      break;
    default:
      wave = synthUiTick(pitch);
      break;
  }
  mixStereoSample(startSample, wave, gain, pan);
}

// Soft transparent lookahead peak ceiling at -2.5 dBFS (0.75) so transients stay punchy with 0 clipping
let peak = 0;
for (let i = 0; i < TOTAL_SAMPLES; i++) {
  const m = Math.max(Math.abs(leftBuf[i]), Math.abs(rightBuf[i]));
  if (m > peak) peak = m;
}
const masterScale = peak > 0.78 ? 0.78 / peak : 1.0;

// Write 48kHz 16-bit Stereo PCM RIFF WAV
const dataBytes = TOTAL_SAMPLES * 4;
const wavBuf = Buffer.alloc(44 + dataBytes);
wavBuf.write('RIFF', 0);
wavBuf.writeUInt32LE(36 + dataBytes, 4);
wavBuf.write('WAVE', 8);
wavBuf.write('fmt ', 12);
wavBuf.writeUInt32LE(16, 16);
wavBuf.writeUInt16LE(1, 20); // PCM
wavBuf.writeUInt16LE(2, 22); // Stereo
wavBuf.writeUInt32LE(SAMPLE_RATE, 24);
wavBuf.writeUInt32LE(SAMPLE_RATE * 4, 28);
wavBuf.writeUInt16LE(4, 32);
wavBuf.writeUInt16LE(16, 34);
wavBuf.write('data', 36);
wavBuf.writeUInt32LE(dataBytes, 40);

let offset = 44;
for (let i = 0; i < TOTAL_SAMPLES; i++) {
  const sL = Math.max(-1, Math.min(1, Math.tanh(leftBuf[i] * masterScale * 1.08)));
  const sR = Math.max(-1, Math.min(1, Math.tanh(rightBuf[i] * masterScale * 1.08)));
  wavBuf.writeInt16LE(Math.round(sL * 32767), offset);
  wavBuf.writeInt16LE(Math.round(sR * 32767), offset + 2);
  offset += 4;
}

const wavOutPath = path.join(outDir, 'foley-sfx.wav');
fs.writeFileSync(wavOutPath, wavBuf);
console.log(`Generated pure foley SFX track (0% music, ${cues.length} cues, ${TOTAL_SECONDS}s @ 48kHz stereo): ${wavOutPath}`);
