import { useSyncExternalStore } from 'react';
import { extractAudioPeaksFromBlob } from '../engine/audioUtils';
import { generateAutoZoomSegments, scaleForZoomDepth } from '../engine/autoZoom';
import { sanitizeVideoCrop, ZERO_VIDEO_CROP } from '../engine/compositor';
import { CURATED_BACKGROUNDS, DEFAULT_STUDIO_SETTINGS } from '../engine/presets';
import {
  startStudioRecordingSession,
  type ActiveRecordingController,
  type CompletedRecordingResult,
} from '../engine/recorderSession';
import {
  createDefaultTrimClips,
  getTotalOutputDurationMs,
  mapOutputTimeToSource,
  splitClipAtOutputTime,
} from '../engine/timelineMath';
import {
  DEFAULT_SHORTCUTS,
  loadStoredShortcuts,
  saveStoredShortcuts,
  type ShortcutActionId,
  type ShortcutMap,
} from '../shared/shortcuts';
import type {
  AudioTrackClip,
  CaptureSourceInfo,
  RecordingTelemetryBundle,
  SnapshotAnnotation,
  SnapshotStudioSettings,
  StudioStyleSettings,
  TextOverlaySegment,
  TrimClipSegment,
  VideoCropInsets,
  ZoomDepthPreset,
  ZoomSegment,
} from '../shared/types';

interface UndoableSnapshot {
  settings: StudioStyleSettings;
  zoomSegments: ZoomSegment[];
  trimClips: TrimClipSegment[];
  audioTracks: AudioTrackClip[];
  textOverlays: TextOverlaySegment[];
}

export const DEFAULT_SNAPSHOT_SETTINGS: SnapshotStudioSettings = {
  mode: 'image',
  aspectRatio: 'auto',
  background: structuredClone(CURATED_BACKGROUNDS[1].config),
  transparentBackground: false,
  padding: 0.085,
  cornerRadius: 14,
  borderStyle: 'glass-ring',
  borderWidth: 8,
  borderColor: '#FFFFFF',
  shadowIntensity: 0.68,
  windowFrame: 'macos-dark',
  windowTitle: 'edsimz-studio.ts',
  watermarkText: '',
  exportScale: 2,
  codeText: `// Zero-lag lookahead spring damper (EdSimz Studio)
export function evaluateLookaheadCursor(
  rawSamples: CursorPoint[],
  timeMs: number,
  decayMs = 52
): Point2D {
  const target = sampleTrajectoryAt(rawSamples, timeMs + 2 * decayMs);
  return stepCriticallyDampedSpring(target, decayMs);
}`,
  codeLanguage: 'typescript',
  codeTheme: 'tokyo-night',
  codeFontSize: 17,
  showLineNumbers: true,
};

export interface CapturePreferencesState {
  selectedSourceId: string;
  selectedMicId: string;
  selectedCamId: string;
  selectedSysAudioId: string;
  targetFps: 30 | 60;
  useCountdown: boolean;
  minimizeOnStart: boolean;
}

export interface StudioState {
  view: 'recorder' | 'editor' | 'snapshot';
  projectName: string;

  /* ---- Global Recording Controller & Preferences (works from any view & via F9) ---- */
  capturePrefs: CapturePreferencesState;
  cachedSources: CaptureSourceInfo[];
  activeRecording: ActiveRecordingController | null;
  recordingPaused: boolean;
  recordingElapsedMs: number;
  recordingCountdown: number | null;
  recordingError: string | null;

  /* ---- Customizable Global & Studio Keyboard Shortcuts ---- */
  shortcuts: ShortcutMap;
  shortcutsModalOpen: boolean;
  failedGlobalShortcuts: ShortcutActionId[];
  saveOrExportSignal: number;
  copySnapshotSignal: number;

  screenBlob: Blob | null;
  screenVideoUrl: string | null;
  systemAudioBlob: Blob | null;
  webcamBlob: Blob | null;
  webcamVideoUrl: string | null;
  micBlob: Blob | null;
  micAudioUrl: string | null;
  wallpaperImageUrl: string | null;

  telemetry: RecordingTelemetryBundle | null;
  settings: StudioStyleSettings;
  zoomSegments: ZoomSegment[];
  trimClips: TrimClipSegment[];
  audioTracks: AudioTrackClip[];
  textOverlays: TextOverlaySegment[];

  playheadOutputMs: number;
  isPlaying: boolean;
  selectedZoomId: string | null;
  selectedClipId: string | null;
  selectedAudioTrackId: string | null;
  selectedTextId: string | null;
  pickingManualZoomTarget: boolean;
  cropMode: boolean;
  showCageDebug: boolean;

  /* ---- Screenshot & Code Snapshot Studio State ---- */
  snapshotImageDataUrl: string | null;
  snapshotSourceWidth: number;
  snapshotSourceHeight: number;
  snapshotSettings: SnapshotStudioSettings;
  snapshotAnnotations: SnapshotAnnotation[];
  selectedSnapshotAnnotationId: string | null;

  undoStack: UndoableSnapshot[];
  redoStack: UndoableSnapshot[];
}

const initialState: StudioState = {
  view: 'recorder',
  projectName: 'EdSimz Recording',

  capturePrefs: {
    selectedSourceId: '',
    selectedMicId: 'none',
    selectedCamId: 'none',
    selectedSysAudioId: 'default',
    targetFps: 60,
    useCountdown: true,
    minimizeOnStart: true,
  },
  cachedSources: [],
  activeRecording: null,
  recordingPaused: false,
  recordingElapsedMs: 0,
  recordingCountdown: null,
  recordingError: null,

  shortcuts: loadStoredShortcuts(),
  shortcutsModalOpen: false,
  failedGlobalShortcuts: [],
  saveOrExportSignal: 0,
  copySnapshotSignal: 0,

  screenBlob: null,
  screenVideoUrl: null,
  systemAudioBlob: null,
  webcamBlob: null,
  webcamVideoUrl: null,
  micBlob: null,
  micAudioUrl: null,
  wallpaperImageUrl: null,

  telemetry: null,
  settings: structuredClone(DEFAULT_STUDIO_SETTINGS),
  zoomSegments: [],
  trimClips: [],
  audioTracks: [],
  textOverlays: [],

  playheadOutputMs: 0,
  isPlaying: false,
  selectedZoomId: null,
  selectedClipId: null,
  selectedAudioTrackId: null,
  selectedTextId: null,
  pickingManualZoomTarget: false,
  cropMode: false,
  showCageDebug: false,

  snapshotImageDataUrl: null,
  snapshotSourceWidth: 1600,
  snapshotSourceHeight: 960,
  snapshotSettings: structuredClone(DEFAULT_SNAPSHOT_SETTINGS),
  snapshotAnnotations: [],
  selectedSnapshotAnnotationId: null,

  undoStack: [],
  redoStack: [],
};

let state: StudioState = initialState;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((fn) => fn());
}

function cloneAudioTrackMeta(tracks: AudioTrackClip[]): AudioTrackClip[] {
  return tracks.map((t) => ({
    ...t,
    waveformPeaks: [...t.waveformPeaks],
  }));
}

function makeSnapshot(s: StudioState): UndoableSnapshot {
  return {
    settings: structuredClone(s.settings),
    zoomSegments: structuredClone(s.zoomSegments),
    trimClips: structuredClone(s.trimClips),
    audioTracks: cloneAudioTrackMeta(s.audioTracks),
    textOverlays: structuredClone(s.textOverlays),
  };
}

function pushUndoHistory(current: StudioState): Pick<StudioState, 'undoStack' | 'redoStack'> {
  const stack = [...current.undoStack, makeSnapshot(current)];
  if (stack.length > 45) stack.shift();
  return {
    undoStack: stack,
    redoStack: [],
  };
}

let recordingTickTimer: number | null = null;
let countdownCancelFlag = false;
let screenshotBusyLock = false;

function clearRecordingTickTimer(): void {
  if (recordingTickTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(recordingTickTimer);
    recordingTickTimer = null;
  }
}

export const studioActions = {
  getState: (): StudioState => state,

  setView: (view: 'recorder' | 'editor' | 'snapshot'): void => {
    state = { ...state, view, isPlaying: false };
    emit();
  },

  setProjectName: (projectName: string): void => {
    state = { ...state, projectName };
    emit();
  },

  /* ==================== SHORTCUTS & SETTINGS MODAL ACTIONS ==================== */

  setShortcutsModalOpen: (open: boolean): void => {
    state = { ...state, shortcutsModalOpen: open };
    emit();
  },

  syncShortcutsToElectron: async (): Promise<void> => {
    if (typeof window === 'undefined' || !window.edsimz?.updateGlobalShortcuts) return;
    try {
      const res = await window.edsimz.updateGlobalShortcuts(state.shortcuts);
      state = { ...state, failedGlobalShortcuts: res.failed || [] };
      emit();
    } catch {}
  },

  updateShortcut: async (actionId: ShortcutActionId, accelerator: string): Promise<void> => {
    const clean = accelerator.trim();
    const next: ShortcutMap = { ...state.shortcuts };
    // Clear any conflicting action that already held this exact key combination
    if (clean) {
      for (const key of Object.keys(next) as ShortcutActionId[]) {
        if (key !== actionId && next[key].toUpperCase() === clean.toUpperCase()) {
          next[key] = '';
        }
      }
    }
    next[actionId] = clean;
    saveStoredShortcuts(next);
    state = { ...state, shortcuts: next };
    emit();
    await studioActions.syncShortcutsToElectron();
  },

  resetAllShortcuts: async (): Promise<void> => {
    const fresh: ShortcutMap = { ...DEFAULT_SHORTCUTS };
    saveStoredShortcuts(fresh);
    state = { ...state, shortcuts: fresh };
    emit();
    await studioActions.syncShortcutsToElectron();
  },

  triggerSaveOrExportShortcut: (): void => {
    state = { ...state, saveOrExportSignal: state.saveOrExportSignal + 1 };
    emit();
  },

  triggerCopySnapshotShortcut: (): void => {
    state = { ...state, copySnapshotSignal: state.copySnapshotSignal + 1 };
    emit();
  },

  /* ==================== GLOBAL RECORDING & SNIPPING-TOOL SCREENSHOT ACTIONS ==================== */

  updateCapturePrefs: (patch: Partial<CapturePreferencesState>): void => {
    state = {
      ...state,
      capturePrefs: { ...state.capturePrefs, ...patch },
    };
    emit();
  },

  setCachedSources: (sources: CaptureSourceInfo[]): void => {
    let selectedId = state.capturePrefs.selectedSourceId;
    if (sources.length > 0 && !sources.some((s) => s.id === selectedId)) {
      selectedId = sources[0].id;
    }
    state = {
      ...state,
      cachedSources: sources,
      capturePrefs: { ...state.capturePrefs, selectedSourceId: selectedId },
    };
    emit();
  },

  setRecordingError: (err: string | null): void => {
    state = { ...state, recordingError: err };
    emit();
  },

  startRecordingSession: async (opts?: { viaGlobalHotkey?: boolean }): Promise<void> => {
    if (state.activeRecording || state.recordingCountdown !== null) return;
    state = { ...state, recordingError: null, isPlaying: false };
    emit();

    let sources = state.cachedSources;
    if (sources.length === 0 && typeof window !== 'undefined') {
      if (window.edsimz) {
        try {
          sources = await window.edsimz.listCaptureSources();
          studioActions.setCachedSources(sources);
        } catch {}
      } else {
        const w = window.screen.width || 1920;
        const h = window.screen.height || 1080;
        sources = [
          {
            id: 'browser:display',
            name: `Display 1 • Primary (${w}×${h})`,
            kind: 'screen',
            thumbnailDataUrl: '',
            bounds: { x: 0, y: 0, width: w, height: h, scaleFactor: window.devicePixelRatio || 1 },
            physicalBounds: { x: 0, y: 0, width: w, height: h },
          },
        ];
        studioActions.setCachedSources(sources);
      }
    }

    const prefs = state.capturePrefs;
    const chosenSource =
      sources.find((s) => s.id === prefs.selectedSourceId) || sources[0] || null;
    if (!chosenSource) {
      state = { ...state, recordingError: 'Select a display or window to record.' };
      emit();
      return;
    }

    // When triggered from the UI button (not OBS-style F9 instant hotkey), optionally run 3-2-1 countdown
    const shouldCountdown = prefs.useCountdown && !opts?.viaGlobalHotkey;
    if (shouldCountdown) {
      countdownCancelFlag = false;
      for (const count of [3, 2, 1]) {
        if (countdownCancelFlag) {
          state = { ...state, recordingCountdown: null };
          emit();
          return;
        }
        state = { ...state, recordingCountdown: count };
        emit();
        await new Promise((r) => setTimeout(r, 750));
      }
      if (countdownCancelFlag) {
        state = { ...state, recordingCountdown: null };
        emit();
        return;
      }
      state = { ...state, recordingCountdown: null };
      emit();
    }

    try {
      const controller = await startStudioRecordingSession({
        source: chosenSource,
        captureSystemAudio: prefs.selectedSysAudioId !== 'none',
        systemAudioDeviceId:
          prefs.selectedSysAudioId === 'none' ? null : prefs.selectedSysAudioId,
        micDeviceId: prefs.selectedMicId === 'none' ? null : prefs.selectedMicId,
        webcamDeviceId: prefs.selectedCamId === 'none' ? null : prefs.selectedCamId,
        targetFps: prefs.targetFps,
        minimizeOnStart: prefs.minimizeOnStart,
      });

      clearRecordingTickTimer();
      state = {
        ...state,
        view: 'recorder',
        activeRecording: controller,
        recordingPaused: false,
        recordingElapsedMs: 0,
      };
      emit();

      if (typeof window !== 'undefined') {
        recordingTickTimer = window.setInterval(() => {
          const ctrl = state.activeRecording;
          if (!ctrl) {
            clearRecordingTickTimer();
            return;
          }
          state = {
            ...state,
            recordingElapsedMs: ctrl.getElapsedMs(),
            recordingPaused: ctrl.isPaused(),
          };
          emit();
        }, 100);
      }
    } catch (err) {
      state = {
        ...state,
        recordingCountdown: null,
        recordingError:
          err instanceof Error
            ? err.message
            : 'Could not start screen recording. Check permissions.',
      };
      emit();
    }
  },

  stopRecordingSession: async (): Promise<void> => {
    if (state.recordingCountdown !== null) {
      countdownCancelFlag = true;
      state = { ...state, recordingCountdown: null };
      emit();
      return;
    }
    const ctrl = state.activeRecording;
    if (!ctrl) return;
    clearRecordingTickTimer();
    state = {
      ...state,
      activeRecording: null,
      recordingPaused: false,
    };
    emit();

    try {
      const completed = await ctrl.stop();
      studioActions.loadCompletedRecording(completed);
    } catch (err) {
      state = {
        ...state,
        recordingError: err instanceof Error ? err.message : String(err),
      };
      emit();
    }
  },

  togglePauseRecordingSession: (): void => {
    const ctrl = state.activeRecording;
    if (!ctrl) return;
    if (ctrl.isPaused()) {
      ctrl.resume();
      state = { ...state, recordingPaused: false };
    } else {
      ctrl.pause();
      state = { ...state, recordingPaused: true };
    }
    emit();
  },

  toggleStartStopRecording: async (opts?: { viaGlobalHotkey?: boolean }): Promise<void> => {
    if (state.activeRecording || state.recordingCountdown !== null) {
      await studioActions.stopRecordingSession();
    } else {
      await studioActions.startRecordingSession(opts);
    }
  },

  triggerSnipScreenshot: async (): Promise<void> => {
    if (screenshotBusyLock || state.activeRecording) return;
    if (typeof window === 'undefined' || !window.edsimz) {
      studioActions.setView('snapshot');
      return;
    }
    screenshotBusyLock = true;
    try {
      const res = await window.edsimz.captureInteractiveRegion();
      if (res?.ok && res.dataUrl) {
        studioActions.openSnapshotStudioWithImage(
          res.dataUrl,
          res.width || 1280,
          res.height || 720,
          res.sourceName || 'Screenshot'
        );
      }
    } finally {
      screenshotBusyLock = false;
    }
  },

  triggerFullAllScreensScreenshot: async (): Promise<void> => {
    if (screenshotBusyLock || state.activeRecording) return;
    if (typeof window === 'undefined' || !window.edsimz) {
      studioActions.setView('snapshot');
      return;
    }
    screenshotBusyLock = true;
    try {
      const res = await window.edsimz.captureFullAllScreens();
      if (res?.ok && res.dataUrl) {
        studioActions.openSnapshotStudioWithImage(
          res.dataUrl,
          res.width || 1920,
          res.height || 1080,
          res.sourceName || 'Full Screen'
        );
      }
    } finally {
      screenshotBusyLock = false;
    }
  },

  loadCompletedRecording: (result: CompletedRecordingResult, title?: string): void => {
    if (state.screenVideoUrl) URL.revokeObjectURL(state.screenVideoUrl);
    if (state.webcamVideoUrl) URL.revokeObjectURL(state.webcamVideoUrl);
    if (state.micAudioUrl) URL.revokeObjectURL(state.micAudioUrl);
    for (const tr of state.audioTracks) {
      if (tr.audioUrl) URL.revokeObjectURL(tr.audioUrl);
    }

    const screenVideoUrl = URL.createObjectURL(result.screenBlob);
    const webcamVideoUrl =
      result.webcamBlob && result.webcamBlob.size > 0
        ? URL.createObjectURL(result.webcamBlob)
        : null;
    const micAudioUrl =
      result.micBlob && result.micBlob.size > 0 ? URL.createObjectURL(result.micBlob) : null;

    const isImportedStaticVideo =
      result.telemetry.osCursorBaked && result.telemetry.mouseEvents.length <= 1;
    const baseSettings: StudioStyleSettings = {
      ...structuredClone(DEFAULT_STUDIO_SETTINGS),
      osCursorBakedInVideo: isImportedStaticVideo,
      showCustomCursor: !isImportedStaticVideo,
      webcam: {
        ...DEFAULT_STUDIO_SETTINGS.webcam,
        enabled: Boolean(webcamVideoUrl),
      },
    };

    const autoZooms = generateAutoZoomSegments(
      result.telemetry.mouseEvents,
      result.telemetry.keyChords,
      result.telemetry.durationMs,
      baseSettings.defaultZoomDepth,
      result.telemetry.typingEvents ?? [],
      result.telemetry.inputFocusEvents ?? []
    );
    const clips = createDefaultTrimClips(result.telemetry.durationMs);

    // Build initial multi-track audio lanes from recorded System Audio & Microphone streams
    const initialAudioTracks: AudioTrackClip[] = [];
    const durMs = result.telemetry.durationMs;

    const sysSourceBlob =
      result.systemAudioBlob && result.systemAudioBlob.size > 0
        ? result.systemAudioBlob
        : result.telemetry.hasSystemAudio
          ? result.screenBlob
          : null;

    if (sysSourceBlob) {
      const sysUrl = URL.createObjectURL(sysSourceBlob);
      const sysTrackId = `audio-sys-${Date.now().toString(36)}`;
      initialAudioTracks.push({
        id: sysTrackId,
        trackId: 'system-main',
        name: 'System Audio',
        kind: 'system',
        linkedToVideoClips: true,
        timelineStartMs: 0,
        sourceStartMs: 0,
        sourceEndMs: durMs,
        sourceDurationMs: durMs,
        volume: 1.0,
        muted: false,
        solo: false,
        fadeInMs: 0,
        fadeOutMs: 0,
        waveformPeaks:
          result.telemetry.systemWaveformPeaks || result.telemetry.waveformPeaks || [],
        audioUrl: sysUrl,
        audioBlob: sysSourceBlob,
      });

      // Refine accurate waveform peaks from decoded PCM asynchronously
      extractAudioPeaksFromBlob(sysSourceBlob).then((decoded) => {
        if (decoded.hasAudio && decoded.peaks.length > 0) {
          const cur = state.audioTracks.find((t) => t.id === sysTrackId);
          if (cur) {
            state = {
              ...state,
              audioTracks: state.audioTracks.map((t) =>
                t.id === sysTrackId
                  ? {
                      ...t,
                      waveformPeaks: decoded.peaks,
                      sourceDurationMs: decoded.durationMs || t.sourceDurationMs,
                    }
                  : t
              ),
            };
            emit();
          }
        }
      });
    }

    if (result.micBlob && result.micBlob.size > 0) {
      const micUrl = URL.createObjectURL(result.micBlob);
      const micTrackId = `audio-mic-${Date.now().toString(36)}`;
      initialAudioTracks.push({
        id: micTrackId,
        trackId: 'mic-main',
        name: 'Microphone',
        kind: 'mic',
        linkedToVideoClips: true,
        timelineStartMs: 0,
        sourceStartMs: 0,
        sourceEndMs: durMs,
        sourceDurationMs: durMs,
        volume: 1.0,
        muted: false,
        solo: false,
        fadeInMs: 0,
        fadeOutMs: 0,
        waveformPeaks: result.telemetry.micWaveformPeaks || result.telemetry.waveformPeaks || [],
        audioUrl: micUrl,
        audioBlob: result.micBlob,
      });

      extractAudioPeaksFromBlob(result.micBlob).then((decoded) => {
        if (decoded.hasAudio && decoded.peaks.length > 0) {
          const cur = state.audioTracks.find((t) => t.id === micTrackId);
          if (cur) {
            state = {
              ...state,
              audioTracks: state.audioTracks.map((t) =>
                t.id === micTrackId
                  ? {
                      ...t,
                      waveformPeaks: decoded.peaks,
                      sourceDurationMs: decoded.durationMs || t.sourceDurationMs,
                    }
                  : t
              ),
            };
            emit();
          }
        }
      });
    }

    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    state = {
      ...state,
      view: 'editor',
      projectName: title || `EdSimz Capture ${stamp}`,
      screenBlob: result.screenBlob,
      screenVideoUrl,
      systemAudioBlob: result.systemAudioBlob,
      webcamBlob: result.webcamBlob,
      webcamVideoUrl,
      micBlob: result.micBlob,
      micAudioUrl,
      telemetry: result.telemetry,
      settings: baseSettings,
      zoomSegments: autoZooms,
      trimClips: clips,
      audioTracks: initialAudioTracks,
      textOverlays: [],
      playheadOutputMs: 0,
      isPlaying: false,
      selectedZoomId: autoZooms[0]?.id ?? null,
      selectedClipId: clips[0]?.id ?? null,
      selectedAudioTrackId: initialAudioTracks[0]?.id ?? null,
      selectedTextId: null,
      pickingManualZoomTarget: false,
      cropMode: false,
      undoStack: [],
      redoStack: [],
    };
    emit();
  },

  /* ==================== MULTI-TRACK AUDIO EDITING ACTIONS ==================== */

  importCustomAudioTrack: async (file: File, atTimelineMs?: number): Promise<void> => {
    const decoded = await extractAudioPeaksFromBlob(file);
    const totalOut = Math.max(1000, getTotalOutputDurationMs(state.trimClips));
    const startAt = Math.max(
      0,
      Math.min(totalOut - 300, Math.round(atTimelineMs ?? state.playheadOutputMs))
    );
    const intrinsicDur = decoded.durationMs > 0 ? decoded.durationMs : totalOut;
    const endSrc = Math.min(intrinsicDur, Math.max(500, totalOut - startAt));
    const url = URL.createObjectURL(file);
    const id = `audio-custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

    const newTrack: AudioTrackClip = {
      id,
      trackId: id,
      name: file.name.replace(/\.[^.]+$/, '') || 'Audio Track',
      kind: 'custom',
      linkedToVideoClips: false,
      timelineStartMs: startAt,
      sourceStartMs: 0,
      sourceEndMs: endSrc,
      sourceDurationMs: intrinsicDur,
      volume: 0.85,
      muted: false,
      solo: false,
      fadeInMs: 180,
      fadeOutMs: 350,
      waveformPeaks:
        decoded.peaks.length > 0
          ? decoded.peaks
          : Array.from({ length: 120 }, (_, i) =>
              Number((0.22 + 0.45 * Math.abs(Math.sin(i * 0.21))).toFixed(2))
            ),
      audioUrl: url,
      audioBlob: file,
    };

    const history = pushUndoHistory(state);
    state = {
      ...state,
      ...history,
      audioTracks: [...state.audioTracks, newTrack],
      selectedAudioTrackId: newTrack.id,
    };
    emit();
  },

  selectAudioTrack: (audioId: string | null): void => {
    state = { ...state, selectedAudioTrackId: audioId };
    emit();
  },

  updateAudioTrack: (
    audioId: string,
    patch: Partial<AudioTrackClip>,
    recordUndo = true
  ): void => {
    const history = recordUndo ? pushUndoHistory(state) : {};
    const next = state.audioTracks.map((t) => {
      if (t.id !== audioId) return t;
      const updated = { ...t, ...patch };
      updated.volume = Math.max(0, Math.min(2.0, updated.volume));
      updated.timelineStartMs = Math.max(0, Math.round(updated.timelineStartMs));
      updated.sourceStartMs = Math.max(
        0,
        Math.min(updated.sourceDurationMs - 150, Math.round(updated.sourceStartMs))
      );
      updated.sourceEndMs = Math.max(
        updated.sourceStartMs + 150,
        Math.min(updated.sourceDurationMs, Math.round(updated.sourceEndMs))
      );
      return updated;
    });

    state = {
      ...state,
      ...history,
      audioTracks: next,
    };
    emit();
  },

  detachAudioTrackFromVideo: (audioId: string): void => {
    const target = state.audioTracks.find((t) => t.id === audioId);
    if (!target || !target.linkedToVideoClips) return;
    const totalOut = Math.max(500, getTotalOutputDurationMs(state.trimClips));
    const history = pushUndoHistory(state);
    state = {
      ...state,
      ...history,
      audioTracks: state.audioTracks.map((t) =>
        t.id === audioId
          ? {
              ...t,
              linkedToVideoClips: false,
              timelineStartMs: 0,
              sourceStartMs: 0,
              sourceEndMs: Math.min(t.sourceDurationMs, totalOut),
            }
          : t
      ),
    };
    emit();
  },

  splitAudioTrackAtOutputMs: (audioId?: string, outputMs?: number): void => {
    const id = audioId ?? state.selectedAudioTrackId;
    if (!id) return;
    const target = state.audioTracks.find((t) => t.id === id);
    if (!target) return;

    // If linked to video, detach first so the user can edit the two halves independently
    const totalOut = Math.max(500, getTotalOutputDurationMs(state.trimClips));
    const working: AudioTrackClip = target.linkedToVideoClips
      ? {
          ...target,
          linkedToVideoClips: false,
          timelineStartMs: 0,
          sourceStartMs: 0,
          sourceEndMs: Math.min(target.sourceDurationMs, totalOut),
        }
      : target;

    const clipDurMs = working.sourceEndMs - working.sourceStartMs;
    const cutTimeMs = outputMs ?? state.playheadOutputMs;
    const localCutMs = Math.round(cutTimeMs - working.timelineStartMs);
    if (localCutMs < 200 || localCutMs > clipDurMs - 200) return;

    const splitSrcMs = working.sourceStartMs + localCutMs;
    const leftClip: AudioTrackClip = {
      ...working,
      sourceEndMs: splitSrcMs,
      fadeOutMs: Math.min(working.fadeOutMs, 60),
    };
    const rightId = `${working.id}-part-${Date.now().toString(36).slice(-4)}`;
    const rightClip: AudioTrackClip = {
      ...working,
      id: rightId,
      name: `${working.name} (2)`,
      timelineStartMs: working.timelineStartMs + localCutMs,
      sourceStartMs: splitSrcMs,
      fadeInMs: Math.min(working.fadeInMs, 60),
      audioUrl: working.audioBlob ? URL.createObjectURL(working.audioBlob) : working.audioUrl,
    };

    const idx = state.audioTracks.findIndex((t) => t.id === id);
    const next = [...state.audioTracks];
    next.splice(idx, 1, leftClip, rightClip);

    const history = pushUndoHistory(state);
    state = {
      ...state,
      ...history,
      audioTracks: next,
      selectedAudioTrackId: rightClip.id,
    };
    emit();
  },

  splitAudioTrackAtPlayhead: (audioId?: string): void => {
    studioActions.splitAudioTrackAtOutputMs(audioId, state.playheadOutputMs);
  },

  duplicateAudioTrack: (audioId: string): void => {
    const orig = state.audioTracks.find((t) => t.id === audioId);
    if (!orig) return;
    const totalOut = Math.max(1000, getTotalOutputDurationMs(state.trimClips));
    const id = `audio-copy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const clipDur = Math.max(250, orig.sourceEndMs - orig.sourceStartMs);
    const copy: AudioTrackClip = {
      ...orig,
      id,
      trackId: id,
      name: `${orig.name} Copy`,
      linkedToVideoClips: false,
      timelineStartMs: orig.linkedToVideoClips
        ? 0
        : Math.min(Math.max(0, totalOut - 250), orig.timelineStartMs + Math.min(clipDur, 500)),
      waveformPeaks: [...orig.waveformPeaks],
      audioUrl: orig.audioBlob ? URL.createObjectURL(orig.audioBlob) : orig.audioUrl,
    };
    const history = pushUndoHistory(state);
    state = {
      ...state,
      ...history,
      audioTracks: [...state.audioTracks, copy],
      selectedAudioTrackId: copy.id,
    };
    emit();
  },

  deleteAudioTrack: (audioId: string): void => {
    const history = pushUndoHistory(state);
    const next = state.audioTracks.filter((t) => t.id !== audioId);
    state = {
      ...state,
      ...history,
      audioTracks: next,
      selectedAudioTrackId:
        state.selectedAudioTrackId === audioId ? next[0]?.id ?? null : state.selectedAudioTrackId,
    };
    emit();
  },

  /* ==================== SCREENSHOT & CODE SNAPSHOT STUDIO ACTIONS ==================== */

  openSnapshotStudioWithImage: (
    dataUrl: string,
    width: number,
    height: number,
    title?: string
  ): void => {
    state = {
      ...state,
      view: 'snapshot',
      isPlaying: false,
      snapshotImageDataUrl: dataUrl,
      snapshotSourceWidth: Math.max(16, width),
      snapshotSourceHeight: Math.max(16, height),
      snapshotAnnotations: [],
      snapshotSettings: {
        ...state.snapshotSettings,
        mode: 'image',
        windowTitle: title ?? state.snapshotSettings.windowTitle,
      },
    };
    emit();
  },

  openCodeSnapshotStudio: (): void => {
    state = {
      ...state,
      view: 'snapshot',
      isPlaying: false,
      snapshotSettings: {
        ...state.snapshotSettings,
        mode: 'code',
      },
    };
    emit();
  },

  updateSnapshotSettings: (
    updater:
      | Partial<SnapshotStudioSettings>
      | ((prev: SnapshotStudioSettings) => SnapshotStudioSettings)
  ): void => {
    const next =
      typeof updater === 'function'
        ? updater(state.snapshotSettings)
        : { ...state.snapshotSettings, ...updater };
    state = {
      ...state,
      snapshotSettings: next,
    };
    emit();
  },

  addSnapshotAnnotation: (ann: SnapshotAnnotation): void => {
    state = {
      ...state,
      snapshotAnnotations: [...state.snapshotAnnotations, ann],
      selectedSnapshotAnnotationId: ann.id,
    };
    emit();
  },

  addSnapshotTextOverlay: (preset?: Partial<SnapshotAnnotation>): string => {
    const id = `snap-txt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const count = state.snapshotAnnotations.filter((a) => a.kind === 'text').length;
    const offsetY = Math.min(0.84, 0.16 + count * 0.09);
    const newAnn: SnapshotAnnotation = {
      id,
      kind: 'text',
      coordSpace: 'canvas',
      x1: 0.5,
      y1: offsetY,
      x2: 0.5,
      y2: offsetY,
      color: '#0A84FF',
      label: 'On-Screen Text',
      fontSize: 34,
      fontFamily: 'sans',
      fontWeight: 700,
      textAlign: 'center',
      textColor: '#FFFFFF',
      backplate: 'glass-dark',
      backgroundColor: '#111116',
      backgroundOpacity: 0.86,
      shadow: true,
      ...preset,
    };
    state = {
      ...state,
      snapshotAnnotations: [...state.snapshotAnnotations, newAnn],
      selectedSnapshotAnnotationId: id,
    };
    emit();
    return id;
  },

  selectSnapshotAnnotation: (annId: string | null): void => {
    state = {
      ...state,
      selectedSnapshotAnnotationId: annId,
    };
    emit();
  },

  updateSnapshotAnnotation: (annId: string, patch: Partial<SnapshotAnnotation>): void => {
    state = {
      ...state,
      snapshotAnnotations: state.snapshotAnnotations.map((a) =>
        a.id === annId ? { ...a, ...patch } : a
      ),
    };
    emit();
  },

  deleteSnapshotAnnotation: (annId: string): void => {
    const next = state.snapshotAnnotations.filter((a) => a.id !== annId);
    state = {
      ...state,
      snapshotAnnotations: next,
      selectedSnapshotAnnotationId:
        state.selectedSnapshotAnnotationId === annId ? null : state.selectedSnapshotAnnotationId,
    };
    emit();
  },

  deleteLastSnapshotAnnotation: (): void => {
    if (state.snapshotAnnotations.length === 0) return;
    const removed = state.snapshotAnnotations[state.snapshotAnnotations.length - 1];
    state = {
      ...state,
      snapshotAnnotations: state.snapshotAnnotations.slice(0, -1),
      selectedSnapshotAnnotationId:
        state.selectedSnapshotAnnotationId === removed.id
          ? null
          : state.selectedSnapshotAnnotationId,
    };
    emit();
  },

  clearSnapshotAnnotations: (): void => {
    state = {
      ...state,
      snapshotAnnotations: [],
      selectedSnapshotAnnotationId: null,
    };
    emit();
  },

  /* ==================== VIDEO STUDIO SETTINGS, ZOOMS & CLIPS ==================== */

  updateSettings: (
    updater: Partial<StudioStyleSettings> | ((prev: StudioStyleSettings) => StudioStyleSettings),
    recordUndo = true
  ): void => {
    const history = recordUndo ? pushUndoHistory(state) : {};
    const nextSettings =
      typeof updater === 'function'
        ? updater(state.settings)
        : { ...state.settings, ...updater };
    state = {
      ...state,
      ...history,
      settings: nextSettings,
    };
    emit();
  },

  setCustomWallpaper: (dataUrl: string): void => {
    const history = pushUndoHistory(state);
    state = {
      ...state,
      ...history,
      wallpaperImageUrl: dataUrl,
      settings: {
        ...state.settings,
        background: {
          ...state.settings.background,
          type: 'image',
          presetId: 'custom-image',
          customImageDataUrl: dataUrl,
        },
      },
    };
    emit();
  },

  setPlayheadOutputMs: (ms: number): void => {
    const maxDur = getTotalOutputDurationMs(state.trimClips);
    const clamped = Math.min(Math.max(0, ms), Math.max(0, maxDur));
    state = { ...state, playheadOutputMs: clamped };
    emit();
  },

  setIsPlaying: (isPlaying: boolean): void => {
    state = { ...state, isPlaying };
    emit();
  },

  togglePlay: (): void => {
    const maxDur = getTotalOutputDurationMs(state.trimClips);
    const shouldRestart = !state.isPlaying && state.playheadOutputMs >= maxDur - 25;
    state = {
      ...state,
      isPlaying: !state.isPlaying,
      playheadOutputMs: shouldRestart ? 0 : state.playheadOutputMs,
    };
    emit();
  },

  selectZoom: (zoomId: string | null): void => {
    state = {
      ...state,
      selectedZoomId: zoomId,
      pickingManualZoomTarget: false,
    };
    emit();
  },

  selectTextOverlay: (textId: string | null): void => {
    state = {
      ...state,
      selectedTextId: textId,
      pickingManualZoomTarget: false,
    };
    emit();
  },

  addTextOverlayAtOutputTime: (
    outputMs?: number,
    preset?: Partial<TextOverlaySegment>
  ): string => {
    const totalOut = Math.max(1000, getTotalOutputDurationMs(state.trimClips));
    const anchorMs = outputMs ?? state.playheadOutputMs;
    const startMs = Math.max(0, Math.min(totalOut - 500, Math.round(anchorMs)));
    const endMs = Math.min(totalOut, Math.max(startMs + 500, startMs + 3000));
    const id = `txt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

    // Slightly offset stacked text overlays created at the same timestamp so they don't hide each other
    const activeCount = state.textOverlays.filter(
      (t) => startMs >= t.startMs && startMs <= t.endMs
    ).length;
    const defaultY = Math.min(0.86, 0.16 + activeCount * 0.1);

    const newOverlay: TextOverlaySegment = {
      id,
      text: 'On-Screen Text',
      startMs,
      endMs,
      x: 0.5,
      y: defaultY,
      fontSize: 44,
      fontWeight: 700,
      fontFamily: 'sans',
      textAlign: 'center',
      color: '#FFFFFF',
      backplate: 'glass-dark',
      backgroundColor: '#111116',
      backgroundOpacity: 0.86,
      shadow: true,
      animation: 'pop-spring',
      ...preset,
    };

    const history = pushUndoHistory(state);
    state = {
      ...state,
      ...history,
      textOverlays: [...state.textOverlays, newOverlay].sort((a, b) => a.startMs - b.startMs),
      selectedTextId: id,
    };
    emit();
    return id;
  },

  addTextOverlayAtPlayhead: (preset?: Partial<TextOverlaySegment>): string => {
    return studioActions.addTextOverlayAtOutputTime(state.playheadOutputMs, preset);
  },

  updateTextOverlay: (
    textId: string,
    patch: Partial<TextOverlaySegment>,
    recordUndo = true
  ): void => {
    const history = recordUndo ? pushUndoHistory(state) : {};
    const next = state.textOverlays
      .map((t) => {
        if (t.id !== textId) return t;
        const updated = { ...t, ...patch };
        if (updated.endMs - updated.startMs < 300) {
          updated.endMs = updated.startMs + 300;
        }
        updated.x = Math.min(0.98, Math.max(0.02, updated.x));
        updated.y = Math.min(0.96, Math.max(0.04, updated.y));
        return updated;
      })
      .sort((a, b) => a.startMs - b.startMs);

    state = {
      ...state,
      ...history,
      textOverlays: next,
    };
    emit();
  },

  duplicateTextOverlay: (textId: string): void => {
    const orig = state.textOverlays.find((t) => t.id === textId);
    if (!orig) return;
    const totalOut = Math.max(1000, getTotalOutputDurationMs(state.trimClips));
    const span = orig.endMs - orig.startMs;
    const nextStart = Math.min(Math.max(0, totalOut - span), orig.endMs + 150);
    const copy: TextOverlaySegment = {
      ...structuredClone(orig),
      id: `txt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      startMs: nextStart,
      endMs: Math.min(totalOut, nextStart + span),
      y: Math.min(0.92, orig.y + 0.06),
    };
    const history = pushUndoHistory(state);
    state = {
      ...state,
      ...history,
      textOverlays: [...state.textOverlays, copy].sort((a, b) => a.startMs - b.startMs),
      selectedTextId: copy.id,
    };
    emit();
  },

  deleteTextOverlay: (textId: string): void => {
    const history = pushUndoHistory(state);
    const next = state.textOverlays.filter((t) => t.id !== textId);
    state = {
      ...state,
      ...history,
      textOverlays: next,
      selectedTextId: state.selectedTextId === textId ? next[0]?.id ?? null : state.selectedTextId,
    };
    emit();
  },

  selectClip: (clipId: string | null): void => {
    state = { ...state, selectedClipId: clipId };
    emit();
  },

  setPickingManualZoomTarget: (picking: boolean): void => {
    state = {
      ...state,
      pickingManualZoomTarget: picking,
      cropMode: picking ? false : state.cropMode,
    };
    emit();
  },

  setCropMode: (enabled: boolean): void => {
    state = {
      ...state,
      cropMode: enabled,
      isPlaying: enabled ? false : state.isPlaying,
      pickingManualZoomTarget: enabled ? false : state.pickingManualZoomTarget,
    };
    emit();
  },

  updateVideoCrop: (patch: Partial<VideoCropInsets>, recordUndo = true): void => {
    const nextCrop = sanitizeVideoCrop({ ...state.settings.crop, ...patch });
    studioActions.updateSettings({ crop: nextCrop }, recordUndo);
  },

  resetVideoCrop: (): void => {
    studioActions.updateSettings({ crop: { ...ZERO_VIDEO_CROP } }, true);
  },

  setShowCageDebug: (show: boolean): void => {
    state = { ...state, showCageDebug: show };
    emit();
  },

  addZoomAtOutputTime: (outputMs?: number, scaleOverride?: number): void => {
    if (!state.telemetry) return;
    const anchorOut = outputMs ?? state.playheadOutputMs;
    const { sourceTimeMs } = mapOutputTimeToSource(anchorOut, state.trimClips);
    const dur = state.telemetry.durationMs;
    const startMs = Math.max(0, Math.min(dur - 800, Math.round(sourceTimeMs)));
    const endMs = Math.min(dur, startMs + 1800);
    const depth: ZoomDepthPreset = scaleOverride !== undefined ? 'custom' : state.settings.defaultZoomDepth;
    const scale = scaleOverride !== undefined ? Math.min(4.0, Math.max(1.2, scaleOverride)) : scaleForZoomDepth(depth);

    const newSeg: ZoomSegment = {
      id: `zoom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 4)}`,
      startMs,
      endMs,
      depth,
      scale,
      mode: 'follow-cursor',
      targetX: 0.5,
      targetY: 0.5,
      autoGenerated: false,
    };

    const history = pushUndoHistory(state);
    state = {
      ...state,
      ...history,
      zoomSegments: [...state.zoomSegments, newSeg].sort((a, b) => a.startMs - b.startMs),
      selectedZoomId: newSeg.id,
    };
    emit();
  },

  addZoomAtPlayhead: (): void => {
    studioActions.addZoomAtOutputTime(state.playheadOutputMs);
  },

  duplicateZoomSegment: (zoomId: string): void => {
    if (!state.telemetry) return;
    const orig = state.zoomSegments.find((z) => z.id === zoomId);
    if (!orig) return;
    const dur = state.telemetry.durationMs;
    const span = Math.max(400, orig.endMs - orig.startMs);
    const nextStart = Math.min(Math.max(0, dur - span), orig.endMs + 200);
    const copy: ZoomSegment = {
      ...orig,
      id: `zoom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 4)}`,
      startMs: nextStart,
      endMs: Math.min(dur, nextStart + span),
      autoGenerated: false,
    };
    const history = pushUndoHistory(state);
    state = {
      ...state,
      ...history,
      zoomSegments: [...state.zoomSegments, copy].sort((a, b) => a.startMs - b.startMs),
      selectedZoomId: copy.id,
    };
    emit();
  },

  updateZoomSegment: (
    zoomId: string,
    patch: Partial<ZoomSegment>,
    recordUndo = true
  ): void => {
    const history = recordUndo ? pushUndoHistory(state) : {};
    const next = state.zoomSegments
      .map((z) => {
        if (z.id !== zoomId) return z;
        const updated = { ...z, ...patch };
        if (patch.depth && patch.depth !== 'custom' && patch.scale === undefined) {
          updated.scale = scaleForZoomDepth(patch.depth, updated.scale);
        }
        if (updated.endMs - updated.startMs < 350) {
          updated.endMs = updated.startMs + 350;
        }
        return updated;
      })
      .sort((a, b) => a.startMs - b.startMs);

    state = {
      ...state,
      ...history,
      zoomSegments: next,
    };
    emit();
  },

  deleteZoomSegment: (zoomId: string): void => {
    const history = pushUndoHistory(state);
    const next = state.zoomSegments.filter((z) => z.id !== zoomId);
    state = {
      ...state,
      ...history,
      zoomSegments: next,
      selectedZoomId: state.selectedZoomId === zoomId ? next[0]?.id ?? null : state.selectedZoomId,
    };
    emit();
  },

  regenerateAutoZooms: (depthOverride?: ZoomDepthPreset): void => {
    if (!state.telemetry) return;
    const depth = depthOverride ?? state.settings.defaultZoomDepth;
    const autoZooms = generateAutoZoomSegments(
      state.telemetry.mouseEvents,
      state.telemetry.keyChords,
      state.telemetry.durationMs,
      depth,
      state.telemetry.typingEvents ?? [],
      state.telemetry.inputFocusEvents ?? []
    );
    const history = pushUndoHistory(state);
    state = {
      ...state,
      ...history,
      settings: { ...state.settings, defaultZoomDepth: depth, applyZooms: true },
      zoomSegments: autoZooms,
      selectedZoomId: autoZooms[0]?.id ?? null,
    };
    emit();
  },

  clearAllZooms: (): void => {
    const history = pushUndoHistory(state);
    state = {
      ...state,
      ...history,
      zoomSegments: [],
      selectedZoomId: null,
    };
    emit();
  },

  splitClipAtOutputMs: (outputMs: number): void => {
    const nextClips = splitClipAtOutputTime(state.trimClips, outputMs);
    if (nextClips.length === state.trimClips.length) return;
    const history = pushUndoHistory(state);
    state = {
      ...state,
      ...history,
      trimClips: nextClips,
    };
    emit();
  },

  splitClipAtPlayhead: (): void => {
    studioActions.splitClipAtOutputMs(state.playheadOutputMs);
  },

  updateTrimClip: (
    clipId: string,
    patch: Partial<TrimClipSegment>,
    recordUndo = true
  ): void => {
    const history = recordUndo ? pushUndoHistory(state) : {};
    const nextClips = state.trimClips.map((c) => {
      if (c.id !== clipId) return c;
      const updated = { ...c, ...patch };
      if (updated.sourceEndMs - updated.sourceStartMs < 250) {
        updated.sourceEndMs = updated.sourceStartMs + 250;
      }
      return updated;
    });
    const maxOut = getTotalOutputDurationMs(nextClips);
    state = {
      ...state,
      ...history,
      trimClips: nextClips,
      playheadOutputMs: Math.min(state.playheadOutputMs, maxOut),
    };
    emit();
  },

  deleteTrimClip: (clipId: string): void => {
    if (state.trimClips.length <= 1) return;
    const history = pushUndoHistory(state);
    const nextClips = state.trimClips.filter((c) => c.id !== clipId);
    const maxOut = getTotalOutputDurationMs(nextClips);
    state = {
      ...state,
      ...history,
      trimClips: nextClips,
      selectedClipId: nextClips[0]?.id ?? null,
      playheadOutputMs: Math.min(state.playheadOutputMs, maxOut),
    };
    emit();
  },

  resetTrimClips: (): void => {
    if (!state.telemetry) return;
    const history = pushUndoHistory(state);
    const clips = createDefaultTrimClips(state.telemetry.durationMs);
    state = {
      ...state,
      ...history,
      trimClips: clips,
      selectedClipId: clips[0].id,
      playheadOutputMs: 0,
    };
    emit();
  },

  undo: (): void => {
    if (state.undoStack.length === 0) return;
    const prev = state.undoStack[state.undoStack.length - 1];
    const currentSnap = makeSnapshot(state);
    state = {
      ...state,
      settings: prev.settings,
      zoomSegments: prev.zoomSegments,
      trimClips: prev.trimClips,
      audioTracks: prev.audioTracks,
      textOverlays: prev.textOverlays,
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack, currentSnap],
    };
    emit();
  },

  redo: (): void => {
    if (state.redoStack.length === 0) return;
    const next = state.redoStack[state.redoStack.length - 1];
    const currentSnap = makeSnapshot(state);
    state = {
      ...state,
      settings: next.settings,
      zoomSegments: next.zoomSegments,
      trimClips: next.trimClips,
      audioTracks: next.audioTracks,
      textOverlays: next.textOverlays,
      undoStack: [...state.undoStack, currentSnap],
      redoStack: state.redoStack.slice(0, -1),
    };
    emit();
  },
};

export function useStudioStore<T>(selector: (s: StudioState) => T): T {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => selector(state)
  );
}
