import type { ZoomSegment } from '../shared/types';
import { scaleForZoomDepth } from './autoZoom';
import { SecondOrderDamper, type DamperState, type EvaluatedCursorTrack } from './spring';

export interface CameraFrameState {
  timeMs: number;
  /** Zoom scale [1.0 .. 4.0] */
  scale: number;
  /** Normalized [0..1] viewport center X on source video */
  centerX: number;
  /** Normalized [0..1] viewport center Y on source video */
  centerY: number;
  /** Instantaneous pan/zoom screen velocity for directional motion blur */
  velX: number;
  velY: number;
  /** Deadzone cage dimensions in normalized [0..1] source space */
  cageWidth: number;
  cageHeight: number;
}

export interface EvaluatedCameraTrack {
  stepMs: number;
  durationMs: number;
  frames: CameraFrameState[];
  viewAt: (timeMs: number) => CameraFrameState;
}

/**
 * Keeps `center` minimally shifted so that `cursorPos` remains inside a cage of size `cageSpan`.
 * Mirrors Cursorful's 45% Camera Cage deadzone (`p()` + `B()` in CVP_SMBF.js).
 */
export function updateDeadzoneCageGoal(
  currentGoal: number,
  cursorPos: number,
  cageSpan: number
): number {
  const half = cageSpan * 0.5;
  if (cursorPos < currentGoal - half) {
    return cursorPos + half;
  }
  if (cursorPos > currentGoal + half) {
    return cursorPos - half;
  }
  return currentGoal;
}

/**
 * Clamps normalized camera center so the zoomed viewport [center - 0.5/scale, center + 0.5/scale]
 * never spills past [0, 1] source boundaries.
 */
export function clampViewportCenter(center: number, scale: number): number {
  if (scale <= 1.0001) return 0.5;
  const halfView = 0.5 / scale;
  if (halfView >= 0.5) return 0.5;
  return Math.min(1 - halfView, Math.max(halfView, center));
}

function findActiveZoomSegment(segments: ZoomSegment[], timeMs: number): ZoomSegment | null {
  for (const seg of segments) {
    if (timeMs >= seg.startMs && timeMs <= seg.endMs) {
      return seg;
    }
  }
  return null;
}

/**
 * Pre-computes the smooth camera zoom + 45% deadzone cage pan track across the recording.
 * - Zero micro-jitter while cursor moves inside the central 45% deadzone cage
 * - Adaptive pan decay `265 / sqrt(scale) ms` with predictive cursor lookahead
 * - Smooth spring return to `(0.5, 0.5)` at `scale = 1.0` when zooming out
 */
export function buildCameraViewTrack(
  zoomSegments: ZoomSegment[],
  cursorTrack: EvaluatedCursorTrack,
  durationMs: number,
  applyZooms = true,
  stepMs = 1000 / 60
): EvaluatedCameraTrack {
  const sortedSegs = applyZooms
    ? [...zoomSegments].sort((a, b) => a.startMs - b.startMs)
    : [];

  const totalSteps = Math.max(2, Math.ceil(durationMs / stepMs) + 1);
  const scaleDamper = new SecondOrderDamper(0.92, 165);
  const panDamperX = new SecondOrderDamper(0.9, 185);
  const panDamperY = new SecondOrderDamper(0.9, 185);

  let scaleState: DamperState = { value: 1, velocity: 0 };
  let panStateX: DamperState = { value: 0.5, velocity: 0 };
  let panStateY: DamperState = { value: 0.5, velocity: 0 };

  let cageGoalX = 0.5;
  let cageGoalY = 0.5;
  let lastSegId: string | null = null;

  const CAGE_RATIO = 0.45;
  const frames: CameraFrameState[] = [];

  for (let i = 0; i < totalSteps; i++) {
    const t = Math.min(durationMs, i * stepMs);
    const dt = i === 0 ? 0 : stepMs;
    const activeSeg = findActiveZoomSegment(sortedSegs, t);

    const targetScale = activeSeg
      ? scaleForZoomDepth(activeSeg.depth, activeSeg.scale)
      : 1.0;

    // Slightly faster zoom-in (160 ms), luxurious smooth zoom-out (195 ms)
    scaleDamper.setParams(0.92, activeSeg ? 160 : 195);
    if (i > 0) {
      scaleState = scaleDamper.step(scaleState, targetScale, dt);
    }
    const liveScale = Math.max(1, scaleState.value);

    const cageSpan = CAGE_RATIO / Math.max(1, targetScale);
    const panDecayMs = activeSeg ? 265 / Math.sqrt(Math.max(1, targetScale)) : 190;
    panDamperX.setParams(0.9, panDecayMs);
    panDamperY.setParams(0.9, panDecayMs);

    if (!activeSeg) {
      cageGoalX = 0.5;
      cageGoalY = 0.5;
      lastSegId = null;
    } else if (activeSeg.mode === 'manual') {
      cageGoalX = clampViewportCenter(activeSeg.targetX, targetScale);
      cageGoalY = clampViewportCenter(activeSeg.targetY, targetScale);
      lastSegId = activeSeg.id;
    } else {
      // Predictive lookahead so pan anticipates cursor movement smoothly
      const lookaheadMs = Math.min(durationMs, t + panDecayMs * 0.9);
      const cursorAhead = cursorTrack.sampleAt(lookaheadMs);
      const elapsedInSegMs = t - activeSeg.startMs;
      const hasExplicitTarget =
        Number.isFinite(activeSeg.targetX) && Number.isFinite(activeSeg.targetY);

      if (lastSegId !== activeSeg.id) {
        // Aim initial pre-roll directly at the destination click target (not the mid-flight cursor!)
        const aimX = hasExplicitTarget ? activeSeg.targetX : cursorAhead.x;
        const aimY = hasExplicitTarget ? activeSeg.targetY : cursorAhead.y;
        cageGoalX = clampViewportCenter(aimX, targetScale);
        cageGoalY = clampViewportCenter(aimY, targetScale);
        lastSegId = activeSeg.id;
      } else if (hasExplicitTarget && elapsedInSegMs < 520) {
        // Hold aim steady on the click destination through the -500 ms pre-roll arrival window
        cageGoalX = clampViewportCenter(activeSeg.targetX, targetScale);
        cageGoalY = clampViewportCenter(activeSeg.targetY, targetScale);
      } else {
        // Inside active zoom: apply 45% deadzone cage so tiny cursor movements don't shake the camera!
        const nextGoalX = updateDeadzoneCageGoal(cageGoalX, cursorAhead.x, cageSpan);
        const nextGoalY = updateDeadzoneCageGoal(cageGoalY, cursorAhead.y, cageSpan);
        // Deadband hysteresis (33% of cage half-width, matching Cursorful's `_[v] * .33` threshold)
        if (Math.abs(nextGoalX - cageGoalX) > cageSpan * 0.04 || Math.abs(scaleState.velocity) > 0.0005) {
          cageGoalX = clampViewportCenter(nextGoalX, targetScale);
        }
        if (Math.abs(nextGoalY - cageGoalY) > cageSpan * 0.04 || Math.abs(scaleState.velocity) > 0.0005) {
          cageGoalY = clampViewportCenter(nextGoalY, targetScale);
        }
      }
    }

    const prevCenterX = clampViewportCenter(panStateX.value, liveScale);
    const prevCenterY = clampViewportCenter(panStateY.value, liveScale);

    if (i > 0) {
      panStateX = panDamperX.step(panStateX, cageGoalX, dt);
      panStateY = panDamperY.step(panStateY, cageGoalY, dt);
    }

    const centerX = clampViewportCenter(panStateX.value, liveScale);
    const centerY = clampViewportCenter(panStateY.value, liveScale);

    frames.push({
      timeMs: t,
      scale: liveScale,
      centerX,
      centerY,
      velX: dt > 0 ? (centerX - prevCenterX) / dt : 0,
      velY: dt > 0 ? (centerY - prevCenterY) / dt : 0,
      cageWidth: CAGE_RATIO / liveScale,
      cageHeight: CAGE_RATIO / liveScale,
    });
  }

  const viewAt = (timeMs: number): CameraFrameState => {
    const clamped = Math.min(durationMs, Math.max(0, timeMs));
    const exactIdx = clamped / stepMs;
    const i0 = Math.min(frames.length - 1, Math.max(0, Math.floor(exactIdx)));
    const i1 = Math.min(frames.length - 1, i0 + 1);
    const frac = exactIdx - i0;
    const a = frames[i0];
    const b = frames[i1];
    if (i0 === i1 || frac <= 0) return a;
    return {
      timeMs: clamped,
      scale: a.scale + (b.scale - a.scale) * frac,
      centerX: a.centerX + (b.centerX - a.centerX) * frac,
      centerY: a.centerY + (b.centerY - a.centerY) * frac,
      velX: a.velX + (b.velX - a.velX) * frac,
      velY: a.velY + (b.velY - a.velY) * frac,
      cageWidth: a.cageWidth + (b.cageWidth - a.cageWidth) * frac,
      cageHeight: a.cageHeight + (b.cageHeight - a.cageHeight) * frac,
    };
  };

  return {
    stepMs,
    durationMs,
    frames,
    viewAt,
  };
}
