import { describe, expect, it } from 'vitest';
import { synthesizeDemoAudioWavBlob } from '../src/engine/audioUtils';
import { generateAutoZoomSegments } from '../src/engine/autoZoom';
import { CODE_THEMES } from '../src/engine/snapshotCompositor';
import {
  buildCameraViewTrack,
  clampViewportCenter,
  updateDeadzoneCageGoal,
} from '../src/engine/cameraCage';
import {
  computeOutputDimensions,
  getCroppedSourceRect,
  isVideoCropped,
  mapCroppedNormToSourceNorm,
  mapSourceNormToCroppedNorm,
  sanitizeVideoCrop,
} from '../src/engine/compositor';
import { backgroundConfigToCss, CURATED_BACKGROUNDS } from '../src/engine/presets';
import { computeTimelineTimeMs } from '../src/engine/recorderSession';
import { buildSmoothedCursorTrack, SecondOrderDamper } from '../src/engine/spring';
import {
  createDefaultTrimClips,
  getTotalOutputDurationMs,
  mapOutputTimeToSource,
  mapSourceTimeToOutput,
  splitClipAtOutputTime,
} from '../src/engine/timelineMath';
import type { MouseTelemetryEvent } from '../src/shared/types';
import {
  DEFAULT_SHORTCUTS,
  isValidGlobalAccelerator,
  keyboardEventToAccelerator,
  matchesShortcutEvent,
} from '../src/shared/shortcuts';
import { studioActions } from '../src/store/studioStore';

describe('EdSimz Recorder — Physics, Auto-Zoom, Camera Cage & Timeline Engine', () => {
  it('converges analytically in SecondOrderDamper across large and small steps', () => {
    const damper = new SecondOrderDamper(0.9, 50);
    let state = { value: 0, velocity: 0 };
    for (let i = 0; i < 60; i++) {
      state = damper.step(state, 1, 16.67);
    }
    expect(state.value).toBeCloseTo(1, 3);
    expect(Math.abs(state.velocity)).toBeLessThan(0.001);
  });

  it('eliminates high-frequency hand tremor while landing accurately on click targets via 2*tau lookahead', () => {
    const events: MouseTelemetryEvent[] = [];
    for (let t = 0; t <= 2000; t += 16) {
      // Stationary around (0.5, 0.5) with high-frequency tremor
      const tremor = (t / 16) % 2 === 0 ? 0.02 : -0.02;
      events.push({
        timeMs: t,
        normX: 0.5 + tremor,
        normY: 0.5 - tremor,
        screenX: 960,
        screenY: 540,
        type: 'move',
        cursor: 'default',
      });
    }
    events.push({
      timeMs: 1000,
      normX: 0.5,
      normY: 0.5,
      screenX: 960,
      screenY: 540,
      type: 'down',
      button: 'left',
      cursor: 'pointer',
    });
    events.push({
      timeMs: 1090,
      normX: 0.5,
      normY: 0.5,
      screenX: 960,
      screenY: 540,
      type: 'up',
      button: 'left',
      cursor: 'pointer',
    });

    const smoothTrack = buildSmoothedCursorTrack(events, 2000, 'smooth');
    const midSample = smoothTrack.sampleAt(1000);
    // Tremor amplitude +/-0.02 should be heavily attenuated around 0.5
    expect(Math.abs(midSample.x - 0.5)).toBeLessThan(0.006);
    expect(smoothTrack.clicks).toHaveLength(1);
    expect(midSample.pressScale).toBeLessThan(0.99);
  });

  it('clusters nearby clicks into one continuous zoom and splits far cross-screen jumps (>50% diagonal after 1s)', () => {
    const mouseEvents: MouseTelemetryEvent[] = [
      // Click 1 at top-left (t = 1200ms)
      { timeMs: 1200, normX: 0.1, normY: 0.1, screenX: 100, screenY: 100, type: 'down', cursor: 'pointer' },
      { timeMs: 1300, normX: 0.1, normY: 0.1, screenX: 100, screenY: 100, type: 'up', cursor: 'pointer' },
      // Click 2 nearby 800ms later (t = 2100ms) -> should merge with Click 1!
      { timeMs: 2100, normX: 0.15, normY: 0.14, screenX: 150, screenY: 140, type: 'down', cursor: 'pointer' },
      { timeMs: 2200, normX: 0.15, normY: 0.14, screenX: 150, screenY: 140, type: 'up', cursor: 'pointer' },
      // Click 3 far jump to bottom-right at t = 5200ms (>1s gap AND >50% diagonal) -> separate zoom!
      { timeMs: 5200, normX: 0.92, normY: 0.9, screenX: 920, screenY: 900, type: 'down', cursor: 'pointer' },
      { timeMs: 5300, normX: 0.92, normY: 0.9, screenX: 920, screenY: 900, type: 'up', cursor: 'pointer' },
    ];

    const zooms = generateAutoZoomSegments(mouseEvents, [], 8000, 'moderate');
    expect(zooms).toHaveLength(2);
    // Pre-rolled -500ms before 1200ms -> 700ms
    expect(zooms[0].startMs).toBe(700);
    expect(zooms[0].endMs).toBeGreaterThanOrEqual(3100);
    expect(zooms[1].startMs).toBe(4700);
  });

  it('holds camera steady inside the 45% deadzone cage and clamps viewport edges cleanly', () => {
    // Inside cage [0.5 - 0.1125, 0.5 + 0.1125] at 2x zoom (cageSpan = 0.225): goal should not move
    expect(updateDeadzoneCageGoal(0.5, 0.55, 0.225)).toBe(0.5);
    // Outside cage: shifts minimally to keep cursor at cage boundary
    expect(updateDeadzoneCageGoal(0.5, 0.75, 0.225)).toBeCloseTo(0.75 - 0.1125, 4);

    // At 2.0x zoom, half-viewport is 0.25 -> center clamps to [0.25, 0.75]
    expect(clampViewportCenter(0.05, 2.0)).toBeCloseTo(0.25, 4);
    expect(clampViewportCenter(0.95, 2.0)).toBeCloseTo(0.75, 4);

    const events: MouseTelemetryEvent[] = [
      { timeMs: 0, normX: 0.5, normY: 0.5, screenX: 500, screenY: 500, type: 'move', cursor: 'default' },
      { timeMs: 3000, normX: 0.52, normY: 0.51, screenX: 520, screenY: 510, type: 'move', cursor: 'default' },
    ];
    const cursorTrack = buildSmoothedCursorTrack(events, 3000, 'smooth');
    const camTrack = buildCameraViewTrack(
      [
        {
          id: 'z1',
          startMs: 200,
          endMs: 2600,
          depth: 'deep',
          scale: 2.4,
          mode: 'follow-cursor',
          targetX: 0.5,
          targetY: 0.5,
        },
      ],
      cursorTrack,
      3000,
      true
    );

    const zoomedFrame = camTrack.viewAt(1500);
    expect(zoomedFrame.scale).toBeGreaterThan(2.2);
    // Tiny 2% cursor drift stays inside 45% deadzone cage
    expect(Math.abs(zoomedFrame.centerX - 0.51)).toBeLessThan(0.03);
  });

  it('subtracts pause intervals and maps multi-clip trims & variable speeds accurately', () => {
    const timelineMs = computeTimelineTimeMs(5000, 1000, [
      { startRawMs: 2000, endRawMs: 3500 }, // 1500ms paused
    ]);
    expect(timelineMs).toBe(2500);

    let clips = createDefaultTrimClips(6000);
    clips = splitClipAtOutputTime(clips, 2000);
    expect(clips).toHaveLength(2);

    // Double speed on second 4000ms clip -> output duration becomes 2000 + 2000 = 4000ms
    clips[1] = { ...clips[1], speed: 2 };
    expect(getTotalOutputDurationMs(clips)).toBe(4000);

    const mapped = mapOutputTimeToSource(3000, clips);
    expect(mapped.sourceTimeMs).toBe(4000);
    expect(mapSourceTimeToOutput(4000, clips)).toBe(3000);
  });

  it('always produces macroblock-safe even output dimensions for H.264/VP9 encoders', () => {
    const dims = computeOutputDimensions('9:16', '1080p', 1920, 1080);
    expect(dims.width % 2).toBe(0);
    expect(dims.height % 2).toBe(0);
    expect(dims.height).toBe(1920);
  });

  it('synthesizes valid stereo RIFF WAV audio & waveform peaks and exposes all 6 code snapshot themes', () => {
    const { blob, peaks } = synthesizeDemoAudioWavBlob(1200, [300, 850]);
    expect(blob.size).toBeGreaterThan(44);
    expect(blob.type).toBe('audio/wav');
    expect(peaks.length).toBe(180);
    expect(peaks.every((p) => p >= 0 && p <= 1)).toBe(true);
    expect(Object.keys(CODE_THEMES)).toEqual([
      'tokyo-night',
      'catppuccin',
      'github-dark',
      'dracula',
      'nord',
      'daylight',
    ]);
  });

  it('exposes rich gradient, mesh, and solid studio backdrops and manages video & screenshot on-screen text with undo/redo', () => {
    const gradientPresets = CURATED_BACKGROUNDS.filter((b) => b.category === 'gradient');
    const solidPresets = CURATED_BACKGROUNDS.filter((b) => b.category === 'solid');
    expect(gradientPresets.length).toBeGreaterThanOrEqual(10);
    expect(solidPresets.length).toBeGreaterThanOrEqual(4);

    const meshCss = backgroundConfigToCss(CURATED_BACKGROUNDS[0].config);
    const linearCss = backgroundConfigToCss(CURATED_BACKGROUNDS[1].config);
    expect(meshCss).toContain('radial-gradient');
    expect(linearCss).toContain('linear-gradient');

    // Video on-screen text overlay lifecycle + undo/redo
    const txtId = studioActions.addTextOverlayAtPlayhead({
      text: 'Hello Video Stage',
      fontSize: 52,
    });
    expect(studioActions.getState().textOverlays).toHaveLength(1);
    expect(studioActions.getState().textOverlays[0].text).toBe('Hello Video Stage');

    studioActions.updateTextOverlay(txtId, { text: 'Updated Callout', x: 0.35, y: 0.25 });
    expect(studioActions.getState().textOverlays[0].text).toBe('Updated Callout');
    expect(studioActions.getState().textOverlays[0].x).toBe(0.35);

    studioActions.undo();
    expect(studioActions.getState().textOverlays[0].text).toBe('Hello Video Stage');

    studioActions.redo();
    expect(studioActions.getState().textOverlays[0].text).toBe('Updated Callout');

    studioActions.deleteTextOverlay(txtId);
    expect(studioActions.getState().textOverlays).toHaveLength(0);

    // Screenshot on-screen text overlay lifecycle
    const snapTxtId = studioActions.addSnapshotTextOverlay({ label: 'Screenshot Banner' });
    expect(
      studioActions.getState().snapshotAnnotations.some((a) => a.id === snapTxtId && a.kind === 'text')
    ).toBe(true);
    studioActions.updateSnapshotAnnotation(snapTxtId, { label: 'Moved Banner', x1: 0.6, y1: 0.2 });
    const updatedSnap = studioActions
      .getState()
      .snapshotAnnotations.find((a) => a.id === snapTxtId);
    expect(updatedSnap?.label).toBe('Moved Banner');
    studioActions.deleteSnapshotAnnotation(snapTxtId);
    expect(studioActions.getState().snapshotAnnotations).toHaveLength(0);
  });

  it('locks smart auto-zoom onto input fields throughout typing even when mouse moves away, filters drags, and aims pre-rolls at destination targets', () => {
    const mouseEvents: MouseTelemetryEvent[] = [
      // Pure window drag from (0.15, 0.2) -> (0.65, 0.55) at t = 600..1100ms: MUST be ignored!
      { timeMs: 600, normX: 0.15, normY: 0.2, screenX: 150, screenY: 200, type: 'down', cursor: 'default' },
      { timeMs: 1100, normX: 0.65, normY: 0.55, screenX: 650, screenY: 550, type: 'up', cursor: 'default' },
      // User clicks left edge of a search input at t = 2200ms (0.34, 0.28)
      { timeMs: 2200, normX: 0.34, normY: 0.28, screenX: 340, screenY: 280, type: 'down', cursor: 'text' },
      { timeMs: 2290, normX: 0.34, normY: 0.28, screenX: 340, screenY: 280, type: 'up', cursor: 'text' },
      // User parks mouse far away at (0.88, 0.82) while typing!
      { timeMs: 2600, normX: 0.88, normY: 0.82, screenX: 880, screenY: 820, type: 'move', cursor: 'default' },
      { timeMs: 4800, normX: 0.88, normY: 0.82, screenX: 880, screenY: 820, type: 'move', cursor: 'default' },
    ];

    // Typing burst lasts from 2400ms all the way to 4600ms
    const typingEvents: number[] = [];
    for (let t = 2400; t <= 4600; t += 110) {
      typingEvents.push(t);
    }

    // OS UI Automation reports the full search input box centered at (0.50, 0.28)
    const inputFocusEvents = [
      {
        timeMs: 2220,
        normX: 0.5,
        normY: 0.28,
        normW: 0.36,
        normH: 0.06,
        controlType: 'edit' as const,
      },
    ];

    const zooms = generateAutoZoomSegments(
      mouseEvents,
      [],
      8000,
      'moderate',
      typingEvents,
      inputFocusEvents
    );

    // Window drag was filtered out; only the input-field zoom was created!
    expect(zooms).toHaveLength(1);
    const inputZoom = zooms[0];
    expect(inputZoom.focusReason).toBe('input');
    expect(inputZoom.mode).toBe('manual');
    // Framed on the geometric center of the input box (0.50), not the far-left click (0.34)
    expect(inputZoom.targetX).toBeCloseTo(0.5, 2);
    expect(inputZoom.targetY).toBeCloseTo(0.28, 2);
    // Held all the way through typing (4600ms) + reading hold (>5700ms)
    expect(inputZoom.endMs).toBeGreaterThanOrEqual(5800);

    // Camera stays locked on the input field at t = 3800ms even though mouse parked at (0.88, 0.82)!
    const cursorTrack = buildSmoothedCursorTrack(mouseEvents, 8000, 'smooth');
    const camTrack = buildCameraViewTrack(zooms, cursorTrack, 8000, true);
    const typingFrame = camTrack.viewAt(3800);
    expect(typingFrame.centerX).toBeCloseTo(0.5, 2);
    expect(typingFrame.centerY).toBeCloseTo(clampViewportCenter(0.28, inputZoom.scale), 2);

    // Pre-roll destination aiming check for follow-cursor zooms
    const approachMouse: MouseTelemetryEvent[] = [
      { timeMs: 0, normX: 0.12, normY: 0.14, screenX: 120, screenY: 140, type: 'move', cursor: 'default' },
      { timeMs: 1100, normX: 0.18, normY: 0.18, screenX: 180, screenY: 180, type: 'move', cursor: 'default' },
      { timeMs: 1600, normX: 0.82, normY: 0.76, screenX: 820, screenY: 760, type: 'down', cursor: 'pointer' },
      { timeMs: 1690, normX: 0.82, normY: 0.76, screenX: 820, screenY: 760, type: 'up', cursor: 'pointer' },
    ];
    const clickZooms = generateAutoZoomSegments(approachMouse, [], 4500, 'moderate');
    expect(clickZooms).toHaveLength(1);
    const approachCursor = buildSmoothedCursorTrack(approachMouse, 4500, 'smooth');
    const approachCam = buildCameraViewTrack(clickZooms, approachCursor, 4500, true);
    // By click arrival (t = 1600ms), camera has already aimed directly toward destination (0.82, 0.76)
    const arrivalView = approachCam.viewAt(1600);
    expect(arrivalView.centerX).toBeGreaterThan(0.65);
    expect(arrivalView.centerY).toBeGreaterThan(0.62);
  });

  it('parses, validates, matches, and customizes global (F9 OBS-style) & studio keyboard shortcuts with conflict resolution', async () => {
    expect(DEFAULT_SHORTCUTS.toggleRecording).toBe('F9');
    expect(DEFAULT_SHORTCUTS.pauseResumeRecording).toBe('F10');
    expect(DEFAULT_SHORTCUTS.takeScreenshotSnip).toBe('Alt+Shift+C');
    expect(DEFAULT_SHORTCUTS.takeFullScreenshot).toBe('Alt+Shift+F');
    expect(DEFAULT_SHORTCUTS.saveOrExport).toBe('Ctrl+S');

    // Pure modifier returns null
    expect(
      keyboardEventToAccelerator({
        key: 'Control',
        code: 'ControlLeft',
        ctrlKey: true,
        altKey: false,
        shiftKey: false,
        metaKey: false,
      })
    ).toBeNull();

    // F9 and Ctrl+Shift+S parse & match cleanly
    const f9Event = {
      key: 'F9',
      code: 'F9',
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      metaKey: false,
    };
    expect(keyboardEventToAccelerator(f9Event)).toBe('F9');
    expect(matchesShortcutEvent(f9Event, 'F9')).toBe(true);
    expect(isValidGlobalAccelerator('F9').valid).toBe(true);
    expect(isValidGlobalAccelerator('PrintScreen').valid).toBe(true);
    expect(isValidGlobalAccelerator('Alt+Shift+S').valid).toBe(true);
    // Bare single typing letter is rejected for OS-wide global registration
    expect(isValidGlobalAccelerator('A').valid).toBe(false);

    // Conflict resolution when updating shortcuts in store
    await studioActions.updateShortcut('takeScreenshotSnip', 'F8');
    expect(studioActions.getState().shortcuts.takeScreenshotSnip).toBe('F8');
    // Assigning F8 to takeFullScreenshot automatically clears F8 from takeScreenshotSnip
    await studioActions.updateShortcut('takeFullScreenshot', 'F8');
    expect(studioActions.getState().shortcuts.takeFullScreenshot).toBe('F8');
    expect(studioActions.getState().shortcuts.takeScreenshotSnip).toBe('');

    await studioActions.resetAllShortcuts();
    expect(studioActions.getState().shortcuts.toggleRecording).toBe('F9');
    expect(studioActions.getState().shortcuts.takeScreenshotSnip).toBe('Alt+Shift+C');
  });

  it('sanitizes video crop insets, computes cropped output rectangles & reversible cursor/zoom coordinates, and supports undo/redo', () => {
    const clamped = sanitizeVideoCrop({ top: 0.7, bottom: 0.6, left: -0.2, right: 0.95 });
    expect(clamped.top + clamped.bottom).toBeLessThanOrEqual(0.8501);
    expect(clamped.left).toBe(0);
    expect(clamped.right).toBeLessThanOrEqual(0.85);
    expect(isVideoCropped(clamped)).toBe(true);
    expect(isVideoCropped({ top: 0, right: 0, bottom: 0, left: 0 })).toBe(false);

    // Cropping off top 10% (toolbar) & bottom 5% (taskbar) on 1920x1080
    const crop = { top: 0.1, right: 0, bottom: 0.05, left: 0 };
    const rect = getCroppedSourceRect(1920, 1080, crop);
    expect(rect.sx).toBeCloseTo(0, 1);
    expect(rect.sy).toBeCloseTo(108, 1);
    expect(rect.sw).toBeCloseTo(1920, 1);
    expect(rect.sh).toBeCloseTo(918, 1);

    // Native output aspect ratio reflects cropped geometry
    const nativeDims = computeOutputDimensions('native', '1080p', 1920, 1080, crop);
    expect(nativeDims.width).toBe(1920);
    expect(nativeDims.height).toBe(918);

    // Cursor & zoom target round-trip cleanly between full source space and cropped video space
    const croppedPt = mapSourceNormToCroppedNorm(0.5, 0.525, crop);
    expect(croppedPt.x).toBeCloseTo(0.5, 4);
    expect(croppedPt.y).toBeCloseTo(0.5, 4);
    const backToSource = mapCroppedNormToSourceNorm(croppedPt.x, croppedPt.y, crop);
    expect(backToSource.x).toBeCloseTo(0.5, 4);
    expect(backToSource.y).toBeCloseTo(0.525, 4);

    // Store crop actions + undo/redo
    studioActions.updateVideoCrop({ top: 0.065, bottom: 0.045 });
    expect(studioActions.getState().settings.crop.top).toBeCloseTo(0.065, 4);
    expect(studioActions.getState().settings.crop.bottom).toBeCloseTo(0.045, 4);
    studioActions.resetVideoCrop();
    expect(isVideoCropped(studioActions.getState().settings.crop)).toBe(false);
    studioActions.undo();
    expect(studioActions.getState().settings.crop.bottom).toBeCloseTo(0.045, 4);
    studioActions.resetVideoCrop();
  });
});
