// Shared 60fps timeline & frame-exact foley SFX cue sheet for Remotion + Node DSP Foley Engine
export const FPS = 60;
export const WIDTH = 1920;
export const HEIGHT = 1080;
export const DURATION_FRAMES = 1860; // 31.0 seconds @ 60fps

export const TYPED_COMMAND = 'edsimz export --4k --60fps --no-watermark';
export const TYPE_START_FRAME = 724;
export const TYPE_STEP_FRAMES = 5; // crisp realistic ~12 chars/sec fast developer typing

export function getTypedCharFrames() {
  const frames = [];
  for (let i = 0; i < TYPED_COMMAND.length; i++) {
    // Slight human rhythm micro-variation on spaces & flags
    const ch = TYPED_COMMAND[i];
    const prev = i === 0 ? TYPE_START_FRAME : frames[i - 1].frame;
    const gap = ch === ' ' ? 7 : ch === '-' ? 6 : TYPE_STEP_FRAMES + (i % 3 === 0 ? 1 : 0);
    frames.push({
      index: i,
      char: ch,
      frame: i === 0 ? TYPE_START_FRAME : prev + gap,
    });
  }
  return frames;
}

export function buildFoleyCueList() {
  const cues = [
    // ACT 1: 5 Competitor Cards Deal + 5 Bold Red X Strikes + EdSimz Reveal
    { frame: 10, type: 'card_deal', pan: -0.55, gain: 0.72 },
    { frame: 22, type: 'card_deal', pan: -0.28, gain: 0.75 },
    { frame: 34, type: 'card_deal', pan: 0.0, gain: 0.78 },
    { frame: 46, type: 'card_deal', pan: 0.28, gain: 0.75 },
    { frame: 58, type: 'card_deal', pan: 0.55, gain: 0.78 },

    { frame: 84, type: 'x_slash', pan: -0.5, pitch: 0.96, gain: 0.92 },
    { frame: 98, type: 'x_slash', pan: -0.25, pitch: 1.0, gain: 0.94 },
    { frame: 112, type: 'x_slash', pan: 0.0, pitch: 1.04, gain: 0.96 },
    { frame: 126, type: 'x_slash', pan: 0.25, pitch: 1.08, gain: 0.98 },
    { frame: 140, type: 'x_slash', pan: 0.5, pitch: 1.13, gain: 1.0 },

    { frame: 180, type: 'whoosh_reveal', pan: 0.0, gain: 0.85 },
    { frame: 186, type: 'key_big_thock', pan: 0.0, pitch: 0.92, gain: 0.88 },
    { frame: 212, type: 'soft_pop', pan: -0.3, pitch: 0.96, gain: 0.72 },
    { frame: 226, type: 'soft_pop', pan: 0.0, pitch: 1.04, gain: 0.75 },
    { frame: 240, type: 'soft_pop', pan: 0.3, pitch: 1.12, gain: 0.78 },

    // ACT 2: Real Recorder UI, System Audio Source Selector & OBS-Style F9 Start
    { frame: 330, type: 'air_whoosh_in', pan: 0.0, gain: 0.72 },
    { frame: 398, type: 'mouse_click', pan: 0.35, gain: 0.88 },
    { frame: 446, type: 'ui_tick', pan: 0.35, pitch: 1.08, gain: 0.8 },
    { frame: 449, type: 'mouse_click', pan: 0.35, gain: 0.84 },
    { frame: 515, type: 'key_big_thock', pan: -0.1, pitch: 0.95, gain: 0.98 },
    { frame: 523, type: 'soft_pop', pan: 0.2, pitch: 1.15, gain: 0.74 },

    // ACT 3: Cursor-Free Capture & Smart Input-Field Auto-Zoom + Typing Burst
    { frame: 630, type: 'air_whoosh_out', pan: 0.0, gain: 0.65 },
    { frame: 678, type: 'mouse_click', pan: -0.12, gain: 0.92 },
    { frame: 682, type: 'air_whoosh_in', pan: -0.05, gain: 0.82 },
  ];

  const charFrames = getTypedCharFrames();
  for (const item of charFrames) {
    const isSpace = item.char === ' ';
    const pitchJitter = 0.94 + ((item.index * 37) % 13) * 0.01;
    const gainJitter = 0.68 + ((item.index * 19) % 7) * 0.035;
    cues.push({
      frame: item.frame,
      type: isSpace ? 'key_space' : 'key_tap',
      pan: -0.12 + (item.index / charFrames.length) * 0.24,
      pitch: pitchJitter,
      gain: gainJitter,
    });
  }

  cues.push(
    { frame: 954, type: 'key_return', pan: 0.15, gain: 0.95 },
    { frame: 960, type: 'soft_pop', pan: 0.1, pitch: 1.18, gain: 0.78 },
    { frame: 1005, type: 'air_whoosh_out', pan: 0.0, gain: 0.76 },

    // ACT 4: Multi-Track Video/Audio Timeline, Gradient Swatches & On-Screen Text
    { frame: 1062, type: 'card_deal', pan: 0.0, gain: 0.7 },
    { frame: 1130, type: 'mouse_click', pan: 0.38, gain: 0.84 },
    { frame: 1132, type: 'ui_tick', pan: 0.38, pitch: 0.98, gain: 0.76 },
    { frame: 1175, type: 'mouse_click', pan: 0.42, gain: 0.84 },
    { frame: 1177, type: 'ui_tick', pan: 0.42, pitch: 1.06, gain: 0.78 },
    { frame: 1220, type: 'mouse_click', pan: 0.45, gain: 0.86 },
    { frame: 1222, type: 'ui_tick', pan: 0.45, pitch: 1.14, gain: 0.8 },
    { frame: 1272, type: 'mouse_click', pan: 0.32, gain: 0.9 },
    { frame: 1278, type: 'soft_pop', pan: 0.0, pitch: 1.08, gain: 0.86 },
    { frame: 1345, type: 'ui_tick', pan: -0.2, pitch: 1.02, gain: 0.65 },

    // ACT 5: Dual-Screen Windows Snipping Tool + Shutter Snap + Ctrl+S Save & Shortcuts Modal
    { frame: 1430, type: 'air_whoosh_in', pan: 0.0, gain: 0.72 },
    { frame: 1456, type: 'mouse_click', pan: 0.25, gain: 0.9 },
    { frame: 1478, type: 'ui_tick', pan: -0.35, pitch: 0.92, gain: 0.65 },
    { frame: 1545, type: 'shutter_snap', pan: 0.0, gain: 1.0 },
    { frame: 1598, type: 'key_big_thock', pan: 0.18, pitch: 1.02, gain: 0.88 },
    { frame: 1604, type: 'soft_pop', pan: 0.2, pitch: 1.2, gain: 0.76 },
    { frame: 1640, type: 'card_deal', pan: 0.0, gain: 0.72 },

    // ACT 6: Clean Outro & Download CTA
    { frame: 1692, type: 'whoosh_reveal', pan: 0.0, gain: 0.82 },
    { frame: 1700, type: 'soft_pop', pan: 0.0, pitch: 1.0, gain: 0.82 },
    { frame: 1732, type: 'ui_tick', pan: -0.2, pitch: 1.05, gain: 0.65 },
    { frame: 1744, type: 'ui_tick', pan: 0.0, pitch: 1.12, gain: 0.68 },
    { frame: 1756, type: 'ui_tick', pan: 0.2, pitch: 1.18, gain: 0.7 }
  );

  return cues;
}
