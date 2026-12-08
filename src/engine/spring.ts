import type { CursorShape, MouseTelemetryEvent, SmoothingPreset } from '../shared/types';

export interface DamperState {
  value: number;
  velocity: number;
}

/**
 * Exact closed-form analytical 2nd-order harmonic spring damper.
 * Unconditionally stable across arbitrary time steps dtMs.
 */
export class SecondOrderDamper {
  private zeta: number;
  private decayMs: number;
  private zetaOmega = 0;
  private omegaD = 0;

  constructor(zeta = 0.88, decayMs = 50) {
    this.zeta = Math.min(0.98, Math.max(0.05, zeta));
    this.decayMs = Math.max(0.001, decayMs);
    this.recompute();
  }

  public setParams(zeta: number, decayMs: number): void {
    const clampedZeta = Math.min(0.98, Math.max(0.05, zeta));
    const clampedDecay = Math.max(0.001, decayMs);
    if (clampedZeta === this.zeta && clampedDecay === this.decayMs) return;
    this.zeta = clampedZeta;
    this.decayMs = clampedDecay;
    this.recompute();
  }

  private recompute(): void {
    this.zetaOmega = 1 / this.decayMs;
    const omega0 = this.zetaOmega / this.zeta;
    this.omegaD = omega0 * Math.sqrt(1 - this.zeta * this.zeta);
  }

  public step(state: DamperState, target: number, dtMs: number): DamperState {
    if (dtMs <= 0 || this.decayMs <= 0.05) {
      return { value: target, velocity: 0 };
    }
    const err = state.value - target;
    if (Math.abs(err) < 1e-6 && Math.abs(state.velocity) < 1e-6) {
      return { value: target, velocity: 0 };
    }

    const c1 = err;
    const c2 = (state.velocity + this.zetaOmega * err) / this.omegaD;
    const expTerm = Math.exp(-this.zetaOmega * dtMs);
    const cosTerm = Math.cos(this.omegaD * dtMs);
    const sinTerm = Math.sin(this.omegaD * dtMs);

    const nextErr = expTerm * (c1 * cosTerm + c2 * sinTerm);
    const nextVel =
      expTerm *
      ((c2 * this.omegaD - this.zetaOmega * c1) * cosTerm -
        (c1 * this.omegaD + this.zetaOmega * c2) * sinTerm);

    if (Math.abs(nextErr) < 1e-5 && Math.abs(nextVel) < 1e-5) {
      return { value: target, velocity: 0 };
    }

    return {
      value: target + nextErr,
      velocity: nextVel,
    };
  }
}

export interface SmoothingConfig {
  decayMs: number;
  zeta: number;
  lookaheadMs: number;
}

export const SMOOTHING_PRESETS: Record<SmoothingPreset, SmoothingConfig> = {
  raw: { decayMs: 0, zeta: 0.9, lookaheadMs: 0 },
  snappy: { decayMs: 28, zeta: 0.88, lookaheadMs: 56 },
  smooth: { decayMs: 52, zeta: 0.9, lookaheadMs: 104 },
  cinematic: { decayMs: 84, zeta: 0.92, lookaheadMs: 168 },
};

export interface SmoothedCursorSample {
  timeMs: number;
  x: number;
  y: number;
  /** Velocity in normalized units per ms */
  vx: number;
  vy: number;
  /** Underdamped banking rotation in radians */
  swayRad: number;
  /** Click press scale multiplier [0.84 .. 1.0] */
  pressScale: number;
  /** Idle auto-hide opacity [0 .. 1] */
  idleAlpha: number;
  cursor: CursorShape;
}

export interface ClickRippleInstance {
  timeMs: number;
  x: number;
  y: number;
  button: 'left' | 'right' | 'middle';
}

export interface EvaluatedCursorTrack {
  stepMs: number;
  durationMs: number;
  samples: SmoothedCursorSample[];
  clicks: ClickRippleInstance[];
  sampleAt: (timeMs: number) => SmoothedCursorSample;
}

/**
 * Binary-search piecewise-linear raw cursor interpolation from recorded mouse events.
 */
export function sampleRawCursorAt(
  events: MouseTelemetryEvent[],
  timeMs: number
): { x: number; y: number; cursor: CursorShape } {
  if (events.length === 0) {
    return { x: 0.5, y: 0.5, cursor: 'default' };
  }
  if (timeMs <= events[0].timeMs) {
    return { x: events[0].normX, y: events[0].normY, cursor: events[0].cursor };
  }
  const last = events[events.length - 1];
  if (timeMs >= last.timeMs) {
    return { x: last.normX, y: last.normY, cursor: last.cursor };
  }

  let lo = 0;
  let hi = events.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].timeMs <= timeMs) lo = mid;
    else hi = mid;
  }

  const a = events[lo];
  const b = events[hi];
  const span = b.timeMs - a.timeMs;
  const u = span > 0 ? (timeMs - a.timeMs) / span : 0;
  return {
    x: a.normX + (b.normX - a.normX) * u,
    y: a.normY + (b.normY - a.normY) * u,
    cursor: u < 0.5 ? a.cursor : b.cursor,
  };
}

/**
 * Pre-evaluates the entire cursor trajectory with phase-compensating lookahead (`t + 2 * decayMs`),
 * underdamped horizontal velocity sway (`zeta = 0.35`, `tau = 170 ms`), click press compression,
 * and idle opacity ducking.
 */
export function buildSmoothedCursorTrack(
  mouseEvents: MouseTelemetryEvent[],
  durationMs: number,
  preset: SmoothingPreset,
  stepMs = 1000 / 60
): EvaluatedCursorTrack {
  const sorted = [...mouseEvents].sort((a, b) => a.timeMs - b.timeMs);
  const cfg = SMOOTHING_PRESETS[preset];
  const totalSteps = Math.max(2, Math.ceil(durationMs / stepMs) + 1);

  const damperX = new SecondOrderDamper(cfg.zeta, cfg.decayMs);
  const damperY = new SecondOrderDamper(cfg.zeta, cfg.decayMs);
  // Cursorful's signature underdamped sway damper (zeta = 0.35, tau = 170 ms)
  const swayDamper = new SecondOrderDamper(0.35, 170);
  const pressDamper = new SecondOrderDamper(0.55, 42);

  const startRaw = sampleRawCursorAt(sorted, 0);
  let stateX: DamperState = { value: startRaw.x, velocity: 0 };
  let stateY: DamperState = { value: startRaw.y, velocity: 0 };
  let stateSway: DamperState = { value: 0, velocity: 0 };
  let statePress: DamperState = { value: 1, velocity: 0 };

  // Build press intervals & click ripple list aligned to smoothed cursor position
  const downWindows: Array<{ start: number; end: number; button: 'left' | 'right' | 'middle' }> = [];
  let activeDown: { start: number; button: 'left' | 'right' | 'middle' } | null = null;
  for (const ev of sorted) {
    if (ev.type === 'down') {
      activeDown = { start: ev.timeMs, button: ev.button || 'left' };
    } else if (ev.type === 'up' && activeDown) {
      downWindows.push({
        start: activeDown.start,
        end: Math.max(activeDown.start + 75, ev.timeMs),
        button: activeDown.button,
      });
      activeDown = null;
    }
  }
  if (activeDown) {
    downWindows.push({
      start: activeDown.start,
      end: activeDown.start + 110,
      button: activeDown.button,
    });
  }

  const samples: SmoothedCursorSample[] = [];
  let lastActiveMs = 0;
  let prevX = startRaw.x;
  let prevY = startRaw.y;

  for (let i = 0; i < totalSteps; i++) {
    const t = Math.min(durationMs, i * stepMs);
    const dt = i === 0 ? 0 : stepMs;

    // Lookahead target cancels spring phase delay so cursor arrives on buttons right as clicks fire!
    const lookaheadRaw = sampleRawCursorAt(sorted, Math.min(durationMs, t + cfg.lookaheadMs));
    const currentRaw = sampleRawCursorAt(sorted, t);

    if (cfg.decayMs <= 0) {
      stateX = {
        value: currentRaw.x,
        velocity: dt > 0 ? (currentRaw.x - prevX) / dt : 0,
      };
      stateY = {
        value: currentRaw.y,
        velocity: dt > 0 ? (currentRaw.y - prevY) / dt : 0,
      };
    } else if (i > 0) {
      stateX = damperX.step(stateX, lookaheadRaw.x, dt);
      stateY = damperY.step(stateY, lookaheadRaw.y, dt);
    }

    const vx = i > 0 ? (stateX.value - prevX) / dt : 0;
    const vy = i > 0 ? (stateY.value - prevY) / dt : 0;
    const speed = Math.hypot(vx, vy);

    // Sway target: clamp(vx / 0.0045, -1, 1) * 0.42 rad
    const swayTarget = Math.max(-1, Math.min(1, vx / 0.0045)) * 0.42;
    stateSway = i === 0 ? { value: 0, velocity: 0 } : swayDamper.step(stateSway, swayTarget, dt);

    const isPressed = downWindows.some((w) => t >= w.start && t <= w.end);
    statePress =
      i === 0
        ? { value: 1, velocity: 0 }
        : pressDamper.step(statePress, isPressed ? 0.84 : 1.0, dt);

    if (speed > 0.00004 || isPressed) {
      lastActiveMs = t;
    }
    const idleDuration = t - lastActiveMs;
    const idleAlpha =
      idleDuration < 2000 ? 1 : Math.max(0, 1 - (idleDuration - 2000) / 450);

    samples.push({
      timeMs: t,
      x: Math.min(1, Math.max(0, stateX.value)),
      y: Math.min(1, Math.max(0, stateY.value)),
      vx,
      vy,
      swayRad: stateSway.value,
      pressScale: statePress.value,
      idleAlpha,
      cursor: currentRaw.cursor,
    });

    prevX = stateX.value;
    prevY = stateY.value;
  }

  const sampleAt = (timeMs: number): SmoothedCursorSample => {
    const clamped = Math.min(durationMs, Math.max(0, timeMs));
    const exactIdx = clamped / stepMs;
    const i0 = Math.min(samples.length - 1, Math.max(0, Math.floor(exactIdx)));
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const frac = exactIdx - i0;
    const a = samples[i0];
    const b = samples[i1];
    if (i0 === i1 || frac <= 0) return a;
    return {
      timeMs: clamped,
      x: a.x + (b.x - a.x) * frac,
      y: a.y + (b.y - a.y) * frac,
      vx: a.vx + (b.vx - a.vx) * frac,
      vy: a.vy + (b.vy - a.vy) * frac,
      swayRad: a.swayRad + (b.swayRad - a.swayRad) * frac,
      pressScale: a.pressScale + (b.pressScale - a.pressScale) * frac,
      idleAlpha: a.idleAlpha + (b.idleAlpha - a.idleAlpha) * frac,
      cursor: frac < 0.5 ? a.cursor : b.cursor,
    };
  };

  // Anchor click ripples precisely to the smoothed cursor coordinates at click instant!
  const clicks: ClickRippleInstance[] = downWindows.map((w) => {
    const pt = sampleAt(w.start);
    return {
      timeMs: w.start,
      x: pt.x,
      y: pt.y,
      button: w.button,
    };
  });

  return {
    stepMs,
    durationMs,
    samples,
    clicks,
    sampleAt,
  };
}
