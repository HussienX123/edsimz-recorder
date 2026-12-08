import type {
  InputFocusTelemetryEvent,
  KeyChordTelemetryEvent,
  MouseTelemetryEvent,
  ZoomDepthPreset,
  ZoomSegment,
} from '../shared/types';
import { sampleRawCursorAt } from './spring';

export const ZOOM_DEPTH_SCALES: Record<Exclude<ZoomDepthPreset, 'custom'>, number> = {
  shallow: 1.5,
  moderate: 1.95,
  deep: 2.4,
  maximum: 2.9,
};

export function scaleForZoomDepth(depth: ZoomDepthPreset, customScale = 2.0): number {
  if (depth === 'custom') return Math.min(4.0, Math.max(1.2, customScale));
  return ZOOM_DEPTH_SCALES[depth];
}

interface CandidateClick {
  downMs: number;
  upMs: number;
  x: number;
  y: number;
  dragDist: number;
  isTextCursor: boolean;
  isDrag: boolean;
  longPress: boolean;
  fromShortcut?: boolean;
  shortcutLabel?: string;
}

interface PlannedSegment {
  startMs: number;
  endMs: number;
  scale: number;
  depth: ZoomDepthPreset;
  mode: 'follow-cursor' | 'manual';
  targetX: number;
  targetY: number;
  lastX: number;
  lastY: number;
  focusReason: 'input' | 'click' | 'dwell';
}

function hasTextCursorNear(
  sortedMouse: MouseTelemetryEvent[],
  timeMs: number,
  windowBeforeMs = 170,
  windowAfterMs = 240
): boolean {
  const minT = timeMs - windowBeforeMs;
  const maxT = timeMs + windowAfterMs;
  for (let i = 0; i < sortedMouse.length; i++) {
    const ev = sortedMouse[i];
    if (ev.timeMs < minT) continue;
    if (ev.timeMs > maxT) break;
    if (ev.cursor === 'text') return true;
  }
  return false;
}

function countTypingInWindow(
  sortedTyping: number[],
  startMs: number,
  endMs: number
): number {
  let count = 0;
  for (let i = 0; i < sortedTyping.length; i++) {
    const t = sortedTyping[i];
    if (t < startMs) continue;
    if (t > endMs) break;
    count++;
  }
  return count;
}

function computeInputFieldScale(baseScale: number, normW?: number, normH?: number): number {
  const boosted = Math.min(2.45, Math.max(2.12, baseScale * 1.12));
  if (normW !== undefined && normW > 0.02) {
    // Keep wide search bars / inputs comfortably framed with ~12% breathing margin
    const fitW = 0.86 / Math.max(0.22, normW);
    const fitH = normH && normH > 0.02 ? 0.78 / Math.max(0.12, normH) : 3.0;
    const fitted = Math.min(boosted, fitW, fitH);
    return Number(Math.min(2.55, Math.max(1.72, fitted)).toFixed(2));
  }
  return Number(boosted.toFixed(2));
}

function isSearchOrFocusChord(label: string): boolean {
  const upper = label.toUpperCase();
  return (
    upper.includes('CTRL + K') ||
    upper.includes('CMD + K') ||
    upper.includes('CTRL + F') ||
    upper.includes('CMD + F') ||
    upper.includes('CTRL + L') ||
    upper.includes('CMD + L') ||
    upper.includes('CTRL + P') ||
    upper.includes('CMD + P')
  );
}

/**
 * Smart Intent-Aware & Input-Field-Focused Auto-Zoom Engine:
 * 1. Detects input fields via three fused signals:
 *    - OS UI Automation focused input bounding boxes (`InputFocusTelemetryEvent`)
 *    - I-Beam text-cursor clicks (`cursor === 'text'`)
 *    - Clicks or search shortcuts (`Ctrl+K`/`Ctrl+F`/`Ctrl+L`) followed by typing bursts
 * 2. Locks camera steady (`mode: 'manual'`, `focusReason: 'input'`) onto the geometric center
 *    of the input field across the entire typing session (+1350 ms reading hold), so nudging the
 *    mouse cursor out of the way while typing NEVER pulls the camera off the input field!
 * 3. Filters out scrollbar/window drags (`dragDist > 9.5%`) so dragging windows doesn't trigger zoom noise.
 * 4. Clusters deliberate UI clicks (`-500 ms` pre-roll, `+1050 ms` hold) and purposeful hover dwells,
 *    and closes sub-second gaps to eliminate nauseating yo-yo zoom-out/zoom-in thrashing.
 */
export function generateAutoZoomSegments(
  mouseEvents: MouseTelemetryEvent[],
  keyChords: KeyChordTelemetryEvent[],
  durationMs: number,
  defaultDepth: ZoomDepthPreset = 'moderate',
  typingEvents: number[] = [],
  inputFocusEvents: InputFocusTelemetryEvent[] = []
): ZoomSegment[] {
  if (durationMs < 1200) return [];

  const sortedMouse = [...mouseEvents].sort((a, b) => a.timeMs - b.timeMs);
  const sortedTyping = [...typingEvents]
    .filter((t) => Number.isFinite(t) && t >= 0 && t <= durationMs)
    .sort((a, b) => a - b);
  const sortedFocus = [...inputFocusEvents]
    .filter(
      (f) =>
        f.timeMs >= 0 &&
        f.timeMs <= durationMs &&
        f.normW >= 0.015 &&
        f.normW <= 0.92 &&
        f.normH >= 0.01 &&
        f.normH <= 0.68
    )
    .sort((a, b) => a.timeMs - b.timeMs);

  const baseScale = scaleForZoomDepth(defaultDepth);

  // 1. Pair mousedown -> mouseup and classify drags vs deliberate clicks vs text-input clicks
  const rawClicks: CandidateClick[] = [];
  let pendingDown: MouseTelemetryEvent | null = null;

  for (const ev of sortedMouse) {
    if (ev.type === 'down') {
      pendingDown = ev;
    } else if (ev.type === 'up' && pendingDown) {
      const span = Math.max(60, ev.timeMs - pendingDown.timeMs);
      const dragDist = Math.hypot(ev.normX - pendingDown.normX, ev.normY - pendingDown.normY);
      const isText =
        pendingDown.cursor === 'text' ||
        ev.cursor === 'text' ||
        hasTextCursorNear(sortedMouse, pendingDown.timeMs);
      // Pure window/scrollbar drag: moved >9.5% of screen without being a short text selection inside an input
      const isDrag = dragDist > 0.095 && !(isText && dragDist < 0.22);

      rawClicks.push({
        downMs: pendingDown.timeMs,
        upMs: ev.timeMs,
        x: isText && dragDist > 0.02 ? (pendingDown.normX + ev.normX) * 0.5 : pendingDown.normX,
        y: isText && dragDist > 0.02 ? (pendingDown.normY + ev.normY) * 0.5 : pendingDown.normY,
        dragDist,
        isTextCursor: isText,
        isDrag,
        longPress: span > 1800,
      });
      pendingDown = null;
    }
  }

  for (const chord of keyChords) {
    if (chord.label === 'Enter' || chord.label === 'Tab' || chord.label === 'Escape') {
      continue;
    }
    const pt = sampleRawCursorAt(sortedMouse, chord.timeMs);
    rawClicks.push({
      downMs: chord.timeMs,
      upMs: chord.timeMs + 240,
      x: pt.x,
      y: pt.y,
      dragDist: 0,
      isTextCursor: hasTextCursorNear(sortedMouse, chord.timeMs, 120, 260),
      isDrag: false,
      longPress: false,
      fromShortcut: true,
      shortcutLabel: chord.label,
    });
  }

  rawClicks.sort((a, b) => a.downMs - b.downMs);
  const deliberateClicks = rawClicks.filter((c) => !c.isDrag);

  // 2. Build Input-Field Focus Sessions (from UIA focus rects, I-beam clicks, and click+typing bursts)
  interface InputAnchorSeed {
    triggerMs: number;
    targetX: number;
    targetY: number;
    normW?: number;
    normH?: number;
  }

  const inputSeeds: InputAnchorSeed[] = [];
  const consumedClickIndices = new Set<number>();
  const usedFocusIndices = new Set<number>();

  // Match clicks that target an input field
  for (let ci = 0; ci < deliberateClicks.length; ci++) {
    const clk = deliberateClicks[ci];
    // Look for a matching UIA focus event near this click
    let matchedFocusIdx = -1;
    let bestTimeDelta = Number.POSITIVE_INFINITY;
    for (let fi = 0; fi < sortedFocus.length; fi++) {
      if (usedFocusIndices.has(fi)) continue;
      const f = sortedFocus[fi];
      const dt = f.timeMs - clk.downMs;
      if (dt < -450 || dt > 1200) continue;
      // Check if click landed inside or near the focused input bounding box
      const halfW = Math.max(0.08, f.normW * 0.65);
      const halfH = Math.max(0.06, f.normH * 0.85);
      const insideBox =
        Math.abs(clk.x - f.normX) <= halfW && Math.abs(clk.y - f.normY) <= halfH;
      if (insideBox && Math.abs(dt) < bestTimeDelta) {
        bestTimeDelta = Math.abs(dt);
        matchedFocusIdx = fi;
      }
    }

    const nextClickMs =
      ci + 1 < deliberateClicks.length ? deliberateClicks[ci + 1].downMs : durationMs;
    const typingLookWindowEnd = Math.min(nextClickMs + 120, clk.upMs + 2200);
    const nearbyTypingCount = countTypingInWindow(sortedTyping, clk.downMs - 60, typingLookWindowEnd);
    const isFocusShortcut = Boolean(clk.fromShortcut && clk.shortcutLabel && isSearchOrFocusChord(clk.shortcutLabel));

    if (matchedFocusIdx !== -1) {
      const f = sortedFocus[matchedFocusIdx];
      usedFocusIndices.add(matchedFocusIdx);
      consumedClickIndices.add(ci);
      // Frame the true geometric center of the input box (blending slightly toward click on ultra-wide boxes)
      const blend = f.normW > 0.5 ? 0.3 : 0.0;
      inputSeeds.push({
        triggerMs: Math.min(clk.downMs, f.timeMs),
        targetX: f.normX * (1 - blend) + clk.x * blend,
        targetY: f.normY * (1 - blend) + clk.y * blend,
        normW: f.normW,
        normH: f.normH,
      });
    } else if (clk.isTextCursor || nearbyTypingCount >= 2 || (isFocusShortcut && nearbyTypingCount >= 1)) {
      consumedClickIndices.add(ci);
      inputSeeds.push({
        triggerMs: clk.downMs,
        targetX: clk.x,
        targetY: clk.y,
      });
    }
  }

  // Add standalone UIA input focus events (e.g. pressing Tab to jump to the next form field, or autofocus!)
  for (let fi = 0; fi < sortedFocus.length; fi++) {
    if (usedFocusIndices.has(fi)) continue;
    const f = sortedFocus[fi];
    const hasTypingSoon = countTypingInWindow(sortedTyping, f.timeMs - 150, f.timeMs + 2800) >= 1;
    // Accept standalone UIA focus if user types in it OR if it's an explicit Edit/ComboBox focus change after 150ms
    if (hasTypingSoon || (f.timeMs > 180 && (f.controlType === 'edit' || f.controlType === 'combo'))) {
      inputSeeds.push({
        triggerMs: f.timeMs,
        targetX: f.normX,
        targetY: f.normY,
        normW: f.normW,
        normH: f.normH,
      });
    }
  }

  inputSeeds.sort((a, b) => a.triggerMs - b.triggerMs);

  // Deduplicate seeds targeting the exact same input field within a short span
  const mergedInputSeeds: InputAnchorSeed[] = [];
  for (const seed of inputSeeds) {
    const prev = mergedInputSeeds[mergedInputSeeds.length - 1];
    if (
      prev &&
      seed.triggerMs - prev.triggerMs < 1400 &&
      Math.hypot(seed.targetX - prev.targetX, seed.targetY - prev.targetY) < 0.08
    ) {
      if (seed.normW && !prev.normW) {
        prev.targetX = seed.targetX;
        prev.targetY = seed.targetY;
        prev.normW = seed.normW;
        prev.normH = seed.normH;
      }
      continue;
    }
    mergedInputSeeds.push({ ...seed });
  }

  const INPUT_PRE_ROLL_MS = 460;
  const INPUT_POST_TYPING_HOLD_MS = 1350;
  const MAX_TYPING_GAP_MS = 2800;

  const inputSegments: PlannedSegment[] = [];

  for (let si = 0; si < mergedInputSeeds.length; si++) {
    const seed = mergedInputSeeds[si];
    const nextSeedTriggerMs =
      si + 1 < mergedInputSeeds.length ? mergedInputSeeds[si + 1].triggerMs : Number.POSITIVE_INFINITY;

    // Find if a non-input deliberate click outside this input box ends the typing session
    const boxHalfW = Math.max(0.11, (seed.normW ?? 0.24) * 0.65);
    const boxHalfH = Math.max(0.08, (seed.normH ?? 0.08) * 0.9);

    let firstOutsideClickMs = Number.POSITIVE_INFINITY;
    for (let ci = 0; ci < deliberateClicks.length; ci++) {
      if (consumedClickIndices.has(ci)) continue;
      const c = deliberateClicks[ci];
      if (c.downMs <= seed.triggerMs + 180) continue;
      const outside =
        Math.abs(c.x - seed.targetX) > boxHalfW || Math.abs(c.y - seed.targetY) > boxHalfH;
      if (outside) {
        firstOutsideClickMs = c.downMs;
        break;
      }
    }

    const hardStopMs = Math.min(durationMs, nextSeedTriggerMs - 120, firstOutsideClickMs - 160);

    // Extend hold continuously across every keystroke in this input session!
    let lastActivityMs = seed.triggerMs + 350;
    for (let ti = 0; ti < sortedTyping.length; ti++) {
      const kt = sortedTyping[ti];
      if (kt < seed.triggerMs - 80) continue;
      if (kt > hardStopMs) break;
      if (kt - lastActivityMs <= MAX_TYPING_GAP_MS) {
        lastActivityMs = Math.max(lastActivityMs, kt);
      } else {
        break;
      }
    }

    const preStart = Math.max(0, seed.triggerMs - INPUT_PRE_ROLL_MS);
    const rawEnd = Math.min(
      durationMs,
      Math.min(Math.max(hardStopMs, preStart + 1150), lastActivityMs + INPUT_POST_TYPING_HOLD_MS)
    );
    const finalEnd = Math.min(durationMs, Math.max(preStart + 1150, rawEnd));

    const inputScale = computeInputFieldScale(baseScale, seed.normW, seed.normH);
    const matchesPreset = Math.abs(inputScale - baseScale) < 0.04;

    inputSegments.push({
      startMs: preStart,
      endMs: finalEnd,
      scale: inputScale,
      depth: matchesPreset ? defaultDepth : 'custom',
      mode: 'manual',
      targetX: seed.targetX,
      targetY: seed.targetY,
      lastX: seed.targetX,
      lastY: seed.targetY,
      focusReason: 'input',
    });
  }

  // 3. Cluster Remaining Deliberate UI Clicks (preserving -500 ms pre-roll & cross-screen jump split)
  const PRE_ROLL_MS = 500;
  const POST_HOLD_MS = 1050;
  const MERGE_WINDOW_MS = 3000;
  const JUMP_SPLIT_GAP_MS = 1000;
  const DIAGONAL_NORM = Math.SQRT2;

  const remainingClicks = deliberateClicks.filter((_, idx) => {
    if (consumedClickIndices.has(idx)) return false;
    const c = deliberateClicks[idx];
    // Ignore clicks already inside an active input-focus window
    return !inputSegments.some((seg) => c.downMs >= seg.startMs + 150 && c.downMs <= seg.endMs - 150);
  });

  const clickSegments: PlannedSegment[] = [];
  for (const item of remainingClicks) {
    const preRolledStart = Math.max(0, item.downMs - PRE_ROLL_MS);
    const paddedEnd = Math.min(durationMs, item.upMs + POST_HOLD_MS);
    const prev = clickSegments[clickSegments.length - 1];

    if (prev) {
      const gap = preRolledStart - prev.endMs;
      const travelNorm = Math.hypot(item.x - prev.lastX, item.y - prev.lastY) / DIAGONAL_NORM;
      const isFarCrossScreenJump = gap >= JUMP_SPLIT_GAP_MS && travelNorm > 0.5;
      // Don't bridge across an intervening input-focus segment
      const crossesInputSeg = inputSegments.some(
        (inp) => inp.startMs >= prev.startMs && inp.endMs <= paddedEnd
      );

      if (gap < MERGE_WINDOW_MS && !isFarCrossScreenJump && !crossesInputSeg) {
        prev.endMs = Math.max(prev.endMs, paddedEnd);
        prev.lastX = item.x;
        prev.lastY = item.y;
        continue;
      }
    }

    clickSegments.push({
      startMs: preRolledStart,
      endMs: Math.max(preRolledStart + 1250, Math.min(durationMs, paddedEnd)),
      scale: baseScale,
      depth: defaultDepth,
      mode: 'follow-cursor',
      targetX: item.x,
      targetY: item.y,
      lastX: item.x,
      lastY: item.y,
      focusReason: 'click',
    });
  }

  // 4. Optional Purposeful Hover-Dwell Detection in Uncovered Windows
  //    (When user deliberately moves >20% across screen and holds steady on a chart/diagram for >=1.85s)
  const moveSamples = sortedMouse.filter((m) => m.type === 'move');
  const wheelTimes = sortedMouse.filter((m) => m.type === 'wheel').map((m) => m.timeMs);
  const dwellSegments: PlannedSegment[] = [];

  if (moveSamples.length >= 28 && durationMs >= 3500) {
    const occupied = [...inputSegments, ...clickSegments];
    const isCovered = (s: number, e: number) =>
      occupied.some((seg) => s < seg.endMs + 700 && e > seg.startMs - 700) ||
      dwellSegments.some((seg) => s < seg.endMs + 900 && e > seg.startMs - 900);

    let i = 0;
    while (i < moveSamples.length - 10) {
      const anchor = moveSamples[i];
      // Require meaningful prior cursor travel into this region so idle parked cursors at t=0 don't trigger
      const prevRef = sampleRawCursorAt(sortedMouse, Math.max(0, anchor.timeMs - 850));
      const approachDist = Math.hypot(anchor.normX - prevRef.x, anchor.normY - prevRef.y);
      if (anchor.timeMs < 900 || approachDist < 0.2) {
        i += 3;
        continue;
      }

      let j = i + 1;
      let sumX = anchor.normX;
      let sumY = anchor.normY;
      let count = 1;
      while (j < moveSamples.length) {
        const cur = moveSamples[j];
        const meanX = sumX / count;
        const meanY = sumY / count;
        if (Math.hypot(cur.normX - meanX, cur.normY - meanY) > 0.038) break;
        sumX += cur.normX;
        sumY += cur.normY;
        count++;
        j++;
      }

      const dwellEndMs = moveSamples[j - 1].timeMs;
      const dwellSpanMs = dwellEndMs - anchor.timeMs;
      const hadWheel = wheelTimes.some((wt) => wt >= anchor.timeMs - 200 && wt <= dwellEndMs + 200);

      if (dwellSpanMs >= 1850 && !hadWheel) {
        const segStart = Math.max(0, anchor.timeMs - 250);
        const segEnd = Math.min(durationMs, Math.min(anchor.timeMs + 3400, dwellEndMs + 300));
        if (!isCovered(segStart, segEnd)) {
          const dwellScale = Number(Math.max(1.45, baseScale * 0.92).toFixed(2));
          dwellSegments.push({
            startMs: segStart,
            endMs: segEnd,
            scale: dwellScale,
            depth: 'custom',
            mode: 'manual',
            targetX: sumX / count,
            targetY: sumY / count,
            lastX: sumX / count,
            lastY: sumY / count,
            focusReason: 'dwell',
          });
        }
        i = j;
      } else {
        i += 3;
      }
    }
  }

  // 5. Merge & Resolve Timeline Overlaps + Anti-Yo-Yo Post-Pass
  //    Input-focus segments win cleanly over overlapping click edges; tiny <950 ms gaps glide smoothly!
  const combined = [...inputSegments, ...clickSegments, ...dwellSegments].sort(
    (a, b) => a.startMs - b.startMs
  );
  if (combined.length === 0) return [];

  const resolved: PlannedSegment[] = [];
  for (const seg of combined) {
    const prev = resolved[resolved.length - 1];
    if (!prev) {
      resolved.push({ ...seg });
      continue;
    }

    if (seg.startMs < prev.endMs) {
      // Overlap resolution: Input-field focus has highest priority
      if (seg.focusReason === 'input' && prev.focusReason !== 'input') {
        prev.endMs = seg.startMs;
        if (prev.endMs - prev.startMs < 600) {
          resolved.pop();
        }
        resolved.push({ ...seg });
      } else if (prev.focusReason === 'input' && seg.focusReason !== 'input') {
        const trimmedStart = prev.endMs;
        if (seg.endMs - trimmedStart >= 750) {
          resolved.push({ ...seg, startMs: trimmedStart });
        }
      } else {
        // Same priority (e.g. Tab from Input 1 -> Input 2): hand off cleanly at seg.startMs!
        prev.endMs = seg.startMs;
        if (prev.endMs - prev.startMs < 550) {
          resolved.pop();
        }
        resolved.push({ ...seg });
      }
      continue;
    }

    // Anti-Yo-Yo: prevent brief <950 ms zoom-out/zoom-in pumping between consecutive nearby actions
    const gap = seg.startMs - prev.endMs;
    const dist = Math.hypot(seg.targetX - prev.lastX, seg.targetY - prev.lastY);
    if (gap > 0 && gap < 950 && dist < 0.55) {
      if (
        prev.mode === 'follow-cursor' &&
        seg.mode === 'follow-cursor' &&
        dist < 0.42
      ) {
        prev.endMs = Math.max(prev.endMs, seg.endMs);
        prev.lastX = seg.lastX;
        prev.lastY = seg.lastY;
        continue;
      }
      // Otherwise close the tiny gap so camera glides smoothly from Target A -> Target B while zoomed!
      prev.endMs = seg.startMs;
    }

    resolved.push({ ...seg });
  }

  return resolved
    .filter((c) => c.startMs < durationMs - 550 && c.endMs - c.startMs >= 650)
    .map((c, index) => ({
      id: `auto-zoom-${index + 1}-${Math.round(c.startMs)}`,
      startMs: Math.round(c.startMs),
      endMs: Math.round(Math.min(durationMs, c.endMs)),
      depth: c.depth,
      scale: c.scale,
      mode: c.mode,
      targetX: Number(c.targetX.toFixed(4)),
      targetY: Number(c.targetY.toFixed(4)),
      autoGenerated: true,
      focusReason: c.focusReason,
    }));
}
