import type { TrimClipSegment } from '../shared/types';

export function createDefaultTrimClips(durationMs: number): TrimClipSegment[] {
  return [
    {
      id: 'clip-main-1',
      sourceStartMs: 0,
      sourceEndMs: Math.max(100, Math.round(durationMs)),
      speed: 1,
      muted: false,
    },
  ];
}

export function getClipOutputDurationMs(clip: TrimClipSegment): number {
  const rawSpan = Math.max(1, clip.sourceEndMs - clip.sourceStartMs);
  return rawSpan / Math.max(0.25, clip.speed);
}

export function getTotalOutputDurationMs(clips: TrimClipSegment[]): number {
  return clips.reduce((acc, clip) => acc + getClipOutputDurationMs(clip), 0);
}

export interface MappedSourceTime {
  sourceTimeMs: number;
  clip: TrimClipSegment;
  clipIndex: number;
  speed: number;
  muted: boolean;
}

/**
 * Maps edited timeline output time -> original recorded source media time,
 * accounting for trims, cuts, deleted regions, and per-clip speed multipliers.
 */
export function mapOutputTimeToSource(
  outputTimeMs: number,
  clips: TrimClipSegment[]
): MappedSourceTime {
  if (clips.length === 0) {
    const fallback: TrimClipSegment = {
      id: 'empty',
      sourceStartMs: 0,
      sourceEndMs: 1000,
      speed: 1,
    };
    return {
      sourceTimeMs: 0,
      clip: fallback,
      clipIndex: 0,
      speed: 1,
      muted: false,
    };
  }

  let cursorOut = 0;
  const clampedOut = Math.max(0, outputTimeMs);

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const outDur = getClipOutputDurationMs(clip);
    if (clampedOut <= cursorOut + outDur || i === clips.length - 1) {
      const localOut = Math.min(outDur, Math.max(0, clampedOut - cursorOut));
      const sourceTimeMs = Math.min(
        clip.sourceEndMs,
        clip.sourceStartMs + localOut * Math.max(0.25, clip.speed)
      );
      return {
        sourceTimeMs,
        clip,
        clipIndex: i,
        speed: clip.speed,
        muted: Boolean(clip.muted),
      };
    }
    cursorOut += outDur;
  }

  const last = clips[clips.length - 1];
  return {
    sourceTimeMs: last.sourceEndMs,
    clip: last,
    clipIndex: clips.length - 1,
    speed: last.speed,
    muted: Boolean(last.muted),
  };
}

/**
 * Maps a source media timestamp -> edited output timeline timestamp (or null if cut out).
 */
export function mapSourceTimeToOutput(
  sourceTimeMs: number,
  clips: TrimClipSegment[]
): number | null {
  let cursorOut = 0;
  for (const clip of clips) {
    const outDur = getClipOutputDurationMs(clip);
    if (sourceTimeMs >= clip.sourceStartMs && sourceTimeMs <= clip.sourceEndMs) {
      return cursorOut + (sourceTimeMs - clip.sourceStartMs) / Math.max(0.25, clip.speed);
    }
    cursorOut += outDur;
  }
  return null;
}

/**
 * Splits the clip under `outputTimeMs` into two independent clips (for cutting pauses/mistakes or speed-ramping).
 */
export function splitClipAtOutputTime(
  clips: TrimClipSegment[],
  outputTimeMs: number
): TrimClipSegment[] {
  if (clips.length === 0) return clips;
  let cursorOut = 0;
  const MIN_CLIP_SOURCE_MS = 200;

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const outDur = getClipOutputDurationMs(clip);
    if (outputTimeMs > cursorOut && outputTimeMs < cursorOut + outDur) {
      const localOut = outputTimeMs - cursorOut;
      const splitSourceMs = Math.round(clip.sourceStartMs + localOut * clip.speed);
      if (
        splitSourceMs - clip.sourceStartMs < MIN_CLIP_SOURCE_MS ||
        clip.sourceEndMs - splitSourceMs < MIN_CLIP_SOURCE_MS
      ) {
        return clips;
      }

      const left: TrimClipSegment = {
        ...clip,
        id: `${clip.id}-a-${splitSourceMs}`,
        sourceEndMs: splitSourceMs,
      };
      const right: TrimClipSegment = {
        ...clip,
        id: `${clip.id}-b-${splitSourceMs}`,
        sourceStartMs: splitSourceMs,
      };
      return [...clips.slice(0, i), left, right, ...clips.slice(i + 1)];
    }
    cursorOut += outDur;
  }
  return clips;
}

export function formatTimecode(ms: number, includeTenths = true): string {
  const safeMs = Math.max(0, Math.round(ms));
  const totalSec = Math.floor(safeMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const tenths = Math.floor((safeMs % 1000) / 100);
  const base = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return includeTenths ? `${base}.${tenths}` : base;
}
