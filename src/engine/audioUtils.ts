/**
 * Decodes an audio/video Blob via Web Audio API to extract exact duration (ms)
 * and normalized [0..1] peak envelope bars for timeline audio track visualization.
 */
export async function extractAudioPeaksFromBlob(
  blob: Blob,
  barCount = 220
): Promise<{ durationMs: number; peaks: number[]; hasAudio: boolean }> {
  if (!blob || blob.size === 0 || typeof AudioContext === 'undefined') {
    return { durationMs: 0, peaks: [], hasAudio: false };
  }

  const ctx = new AudioContext({ sampleRate: 44_100 });
  try {
    const ab = await blob.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(ab.slice(0));
    const durationMs = Math.max(100, Math.round(audioBuf.duration * 1000));
    const totalSamples = audioBuf.length;
    const ch0 = audioBuf.getChannelData(0);
    const ch1 = audioBuf.numberOfChannels > 1 ? audioBuf.getChannelData(1) : null;

    const bins = Math.max(16, Math.min(barCount, totalSamples));
    const samplesPerBin = Math.max(1, Math.floor(totalSamples / bins));
    const rawPeaks: number[] = [];
    let globalMax = 0.01;

    for (let b = 0; b < bins; b++) {
      const start = b * samplesPerBin;
      const end = Math.min(totalSamples, start + samplesPerBin);
      const stride = Math.max(1, Math.floor((end - start) / 64));
      let peak = 0;
      for (let i = start; i < end; i += stride) {
        const v0 = Math.abs(ch0[i]);
        const v1 = ch1 ? Math.abs(ch1[i]) : 0;
        const v = v0 > v1 ? v0 : v1;
        if (v > peak) peak = v;
      }
      if (peak > globalMax) globalMax = peak;
      rawPeaks.push(peak);
    }

    const normScale = globalMax > 0.02 ? Math.min(2.2, 0.94 / globalMax) : 1;
    const peaks = rawPeaks.map((p) => Number(Math.min(1, p * normScale).toFixed(3)));
    return {
      durationMs,
      peaks,
      hasAudio: globalMax > 0.0005,
    };
  } catch {
    return { durationMs: 0, peaks: [], hasAudio: false };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Generates a clean, pleasant WAV Blob (stereo 44.1kHz PCM) with soft UI click chimes &
 * warm ambient pad chords for the 1-click 60fps Studio Demo so multi-track audio lanes
 * can be auditioned, trimmed, muted, soloed, and exported immediately.
 */
export function synthesizeDemoAudioWavBlob(
  durationMs: number,
  clickTimestampsMs: number[]
): { blob: Blob; peaks: number[] } {
  const sampleRate = 44_100;
  const numChannels = 2;
  const totalSamples = Math.max(1, Math.floor((durationMs / 1000) * sampleRate));
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  // Subtle warm studio harmonic pad + tactile UI click transients at each demo click
  const freqs = [220, 277.18, 329.63, 440]; // A major7 warm chord
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const fadeEnv =
      Math.min(1, t / 0.45) * Math.min(1, Math.max(0, (durationMs / 1000 - t) / 0.55));
    let padL = 0;
    let padR = 0;
    for (let k = 0; k < freqs.length; k++) {
      const s = Math.sin(2 * Math.PI * freqs[k] * t + k * 0.4);
      padL += s * (k % 2 === 0 ? 0.028 : 0.018);
      padR += s * (k % 2 === 1 ? 0.028 : 0.018);
    }
    left[i] = padL * fadeEnv;
    right[i] = padR * fadeEnv;
  }

  for (const clickMs of clickTimestampsMs) {
    const startIdx = Math.floor((clickMs / 1000) * sampleRate);
    const clickLen = Math.floor(0.085 * sampleRate);
    for (let j = 0; j < clickLen && startIdx + j < totalSamples; j++) {
      const dt = j / sampleRate;
      const env = Math.exp(-dt * 52);
      const tone =
        (Math.sin(2 * Math.PI * 880 * dt) * 0.24 + Math.sin(2 * Math.PI * 1320 * dt) * 0.14) *
        env;
      left[startIdx + j] += tone;
      right[startIdx + j] += tone;
    }
  }

  // Encode 16-bit stereo RIFF WAV
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = totalSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < totalSamples; i++) {
    const sL = Math.max(-1, Math.min(1, left[i]));
    const sR = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(offset, sL < 0 ? sL * 0x8000 : sL * 0x7fff, true);
    view.setInt16(offset + 2, sR < 0 ? sR * 0x8000 : sR * 0x7fff, true);
    offset += 4;
  }

  const bins = 180;
  const samplesPerBin = Math.max(1, Math.floor(totalSamples / bins));
  const peaks: number[] = [];
  for (let b = 0; b < bins; b++) {
    let pk = 0;
    const s0 = b * samplesPerBin;
    const s1 = Math.min(totalSamples, s0 + samplesPerBin);
    for (let i = s0; i < s1; i += 16) {
      const v = Math.abs(left[i]);
      if (v > pk) pk = v;
    }
    peaks.push(Number(Math.min(1, Math.max(0.12, pk * 2.4)).toFixed(3)));
  }

  return {
    blob: new Blob([buffer], { type: 'audio/wav' }),
    peaks,
  };
}
