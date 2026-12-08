import type { ShortcutActionId } from '../shared/shortcuts';
import type {
  CaptureSourceInfo,
  InputFocusTelemetryEvent,
  KeyChordTelemetryEvent,
  MouseTelemetryEvent,
  PauseInterval,
  RawHookEvent,
  RecordingTelemetryBundle,
  SystemAudioSourceInfo,
} from '../shared/types';
import { synthesizeDemoAudioWavBlob } from './audioUtils';

/** Audio inputs that actually carry system/desktop output on macOS & Linux. */
export const LOOPBACK_INPUT_PATTERN =
  /monitor of|\.monitor|blackhole|loopback|soundflower|stereo mix|vb-cable|cable output/i;

declare global {
  interface Window {
    edsimz?: {
      isElectron: boolean;
      platform?: string;
      listFastDisplaySources: () => Promise<CaptureSourceInfo[]>;
      listCaptureSources: (options?: {
        includeWindows?: boolean;
        forceRefresh?: boolean;
      }) => Promise<CaptureSourceInfo[]>;
      selectCaptureSource: (sourceId: string) => Promise<{ ok: boolean }>;
      getMainClockNow: () => Promise<number>;
      startTelemetry: () => Promise<{
        engine: string;
        startMainClockMs: number;
      }>;
      stopTelemetry: () => Promise<{ ok: boolean }>;
      startNativeVideoCapture: (payload: {
        sourceId: string;
        fps: 30 | 60;
        dipBounds: { x: number; y: number; width: number; height: number; scaleFactor: number };
        physicalBounds?: { x: number; y: number; width: number; height: number };
      }) => Promise<{
        ok: boolean;
        reason?: string;
        firstFrameMainClockMs?: number;
        physicalWidth?: number;
        physicalHeight?: number;
        physicalBounds?: {
          x: number;
          y: number;
          width: number;
          height: number;
        };
        dipBounds?: {
          x: number;
          y: number;
          width: number;
          height: number;
          scaleFactor: number;
        };
      }>;
      pauseNativeVideoCapture: () => Promise<{ ok: boolean }>;
      resumeNativeVideoCapture: () => Promise<{ ok: boolean }>;
      stopNativeVideoCapture: () => Promise<{
        ok: boolean;
        bytes?: Uint8Array;
        mimeType?: string;
        error?: string;
      }>;
      listSystemAudioSources: (forceRefresh?: boolean) => Promise<SystemAudioSourceInfo[]>;
      startSystemAudioLoopback: (deviceId: string) => Promise<{ ok: boolean; error?: string }>;
      pauseSystemAudioLoopback: () => Promise<{ ok: boolean }>;
      resumeSystemAudioLoopback: () => Promise<{ ok: boolean }>;
      stopSystemAudioLoopback: () => Promise<{
        ok: boolean;
        bytes?: Uint8Array;
        mimeType?: string;
        peaks?: number[];
        error?: string;
      }>;
      captureSourceScreenshot: (payload: {
        sourceId: string;
        hideWindow?: boolean;
      }) => Promise<{
        ok: boolean;
        canceled?: boolean;
        dataUrl?: string;
        width?: number;
        height?: number;
        sourceName?: string;
        error?: string;
      }>;
      captureInteractiveRegion: () => Promise<{
        ok: boolean;
        canceled?: boolean;
        dataUrl?: string;
        width?: number;
        height?: number;
        sourceName?: string;
        error?: string;
      }>;
      captureFullAllScreens: () => Promise<{
        ok: boolean;
        canceled?: boolean;
        dataUrl?: string;
        width?: number;
        height?: number;
        sourceName?: string;
        error?: string;
      }>;
      getSnipFreezeFrame: (
        displayIdx?: number
      ) => Promise<{
        dataUrl: string;
        scaleFactor: number;
        displayLabel?: string;
        totalDisplays?: number;
        physX?: number;
        physY?: number;
        physicalWidth?: number;
        physicalHeight?: number;
        virtualBounds?: { x: number; y: number; width: number; height: number };
      } | null>;
      syncSnipSelection: (sel: {
        active: boolean;
        x1: number;
        y1: number;
        x2: number;
        y2: number;
      }) => void;
      onSnipSelectionState: (
        cb: (sel: { active: boolean; x1: number; y1: number; x2: number; y2: number }) => void
      ) => () => void;
      completeRegionSnip: (rect: {
        canceled: boolean;
        mode?: 'region' | 'full-all' | 'full-display';
        displayIdx?: number;
        x?: number;
        y?: number;
        width?: number;
        height?: number;
        viewportWidth?: number;
        viewportHeight?: number;
        globalPhysRect?: { x: number; y: number; width: number; height: number };
      }) => void;
      onTriggerQuickRegionSnip: (cb: () => void) => () => void;
      updateGlobalShortcuts: (
        bindings: Partial<Record<ShortcutActionId, string>>
      ) => Promise<{ ok: boolean; failed: ShortcutActionId[] }>;
      setShortcutsSuspended: (suspended: boolean) => Promise<{ ok: boolean }>;
      onGlobalShortcutAction: (cb: (actionId: ShortcutActionId) => void) => () => void;
      copyPngToClipboard: (bytes: Uint8Array) => Promise<{ ok: boolean }>;
      readClipboardImage: () => Promise<{
        hasImage: boolean;
        dataUrl?: string;
        width?: number;
        height?: number;
      }>;
      minimizeForRecording: () => Promise<{ ok: boolean }>;
      restoreAfterRecording: () => Promise<{ ok: boolean }>;
      updateHudState: (state: {
        isRecording: boolean;
        isPaused: boolean;
        elapsedMs: number;
        sourceName: string;
      }) => void;
      sendHudAction: (action: 'stop' | 'toggle-pause' | 'expand') => void;
      onTelemetryEvent: (cb: (event: RawHookEvent) => void) => () => void;
      onRecorderCommand: (cb: (command: 'stop' | 'toggle-pause') => void) => () => void;
      onHudState: (
        cb: (state: {
          isRecording: boolean;
          isPaused: boolean;
          elapsedMs: number;
          sourceName: string;
        }) => void
      ) => () => void;
      saveBufferToDisk: (payload: {
        suggestedName: string;
        format: 'mp4' | 'webm' | 'json' | 'png' | 'webp' | 'jpg';
        bytes: Uint8Array;
      }) => Promise<{ canceled: boolean; filePath?: string }>;
      revealInFolder: (filePath: string) => Promise<boolean>;
    };
  }
}

export interface CompletedRecordingResult {
  screenBlob: Blob;
  systemAudioBlob: Blob | null;
  webcamBlob: Blob | null;
  micBlob: Blob | null;
  telemetry: RecordingTelemetryBundle;
}

export interface ActiveRecordingController {
  pause: () => void;
  resume: () => void;
  stop: () => Promise<CompletedRecordingResult>;
  getElapsedMs: () => number;
  isPaused: () => boolean;
}

/**
 * Computes pause-adjusted timeline time (ms) from a raw monotonic clock timestamp.
 */
export function computeTimelineTimeMs(
  rawTimeMs: number,
  firstFrameRawMs: number,
  pauses: PauseInterval[]
): number {
  if (rawTimeMs <= firstFrameRawMs) return 0;
  let pausedSum = 0;
  for (const p of pauses) {
    const end = Number.isFinite(p.endRawMs) ? p.endRawMs : rawTimeMs;
    if (rawTimeMs > p.startRawMs) {
      pausedSum += Math.max(0, Math.min(rawTimeMs, end) - p.startRawMs);
    }
  }
  return Math.max(0, rawTimeMs - firstFrameRawMs - pausedSum);
}

function chooseBestRecorderMimeType(): string {
  const candidates = [
    'video/mp4;codecs=avc1',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

/**
 * Synchronizes main-process `performance.now()` with renderer `performance.now()`
 * using 5 round-trip probes.
 */
async function calibrateMainToRendererOffsetMs(): Promise<number> {
  if (!window.edsimz) return 0;
  let bestRtt = Number.POSITIVE_INFINITY;
  let offset = 0;
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    const mainNow = await window.edsimz.getMainClockNow();
    const t1 = performance.now();
    const rtt = t1 - t0;
    if (rtt < bestRtt) {
      bestRtt = rtt;
      offset = (t0 + t1) / 2 - mainNow;
    }
  }
  return offset;
}

export interface StartRecordingParams {
  source: CaptureSourceInfo;
  captureSystemAudio: boolean;
  systemAudioDeviceId?: string | null;
  micDeviceId: string | null;
  webcamDeviceId: string | null;
  targetFps: 30 | 60;
  minimizeOnStart: boolean;
}

export async function startStudioRecordingSession(
  params: StartRecordingParams
): Promise<ActiveRecordingController> {
  const {
    source,
    captureSystemAudio,
    systemAudioDeviceId,
    micDeviceId,
    webcamDeviceId,
    targetFps,
    minimizeOnStart,
  } = params;
  const wantSystemAudio = captureSystemAudio && systemAudioDeviceId !== 'none';

  if (window.edsimz) {
    await window.edsimz.selectCaptureSource(source.id);
  }

  // Optional microphone stream
  let micStream: MediaStream | null = null;
  if (micDeviceId) {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: micDeviceId === 'default' ? undefined : { exact: micDeviceId },
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: false,
      });
    } catch (err) {
      console.warn('Microphone capture unavailable:', err);
    }
  }

  // Optional webcam stream
  let webcamStream: MediaStream | null = null;
  if (webcamDeviceId) {
    try {
      webcamStream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: webcamDeviceId === 'default' ? undefined : { exact: webcamDeviceId },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      });
    } catch (err) {
      console.warn('Webcam capture unavailable:', err);
    }
  }

  // Minimize main window BEFORE starting screen frames so EdSimz itself never flashes in frame 0
  if (minimizeOnStart && window.edsimz) {
    await window.edsimz.minimizeForRecording();
    await new Promise((r) => setTimeout(r, 140));
  }

  const mainClockOffsetMs = await calibrateMainToRendererOffsetMs();

  // Priority 1: Cursor-free native FFmpeg H.264 MP4 capture (`-f gdigrab -draw_mouse 0`)
  let usingNativeCursorFreeVideo = false;
  let effectiveBounds = source.bounds;
  let effectivePhysicalBounds = source.physicalBounds || null;
  let sourceWidth =
    source.physicalBounds?.width ||
    Math.round(source.bounds.width * (source.bounds.scaleFactor || 1)) ||
    1920;
  let sourceHeight =
    source.physicalBounds?.height ||
    Math.round(source.bounds.height * (source.bounds.scaleFactor || 1)) ||
    1080;
  let osCursorBaked = false;
  let firstFrameRawMs = performance.now();

  let displayStream: MediaStream | null = null;
  let systemAudioStream: MediaStream | null = null;
  let usingNativeWasapiAudio = false;

  // macOS / Linux: system audio is captured from a loopback INPUT device
  // (PulseAudio/PipeWire "Monitor of …", BlackHole, Loopback, Soundflower) selected in the recorder.
  const isWindowsHost = !window.edsimz || !window.edsimz.platform || window.edsimz.platform === 'win32';
  if (wantSystemAudio && !isWindowsHost) {
    try {
      let inputId: string | null = null;
      if (systemAudioDeviceId && systemAudioDeviceId.startsWith('input:')) {
        inputId = systemAudioDeviceId.slice('input:'.length);
      } else {
        const devs = await navigator.mediaDevices.enumerateDevices();
        const loop = devs.find(
          (d) => d.kind === 'audioinput' && LOOPBACK_INPUT_PATTERN.test(d.label || '')
        );
        inputId = loop?.deviceId || null;
      }
      if (inputId) {
        systemAudioStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { exact: inputId },
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
          video: false,
        });
      }
    } catch (err) {
      console.warn('Loopback system audio input unavailable:', err);
    }
  }

  // Start selectable Win32 WASAPI device-specific system audio loopback if enabled
  if (wantSystemAudio && isWindowsHost && window.edsimz?.startSystemAudioLoopback) {
    try {
      const wasapiRes = await window.edsimz.startSystemAudioLoopback(
        systemAudioDeviceId || 'default'
      );
      if (wasapiRes.ok) {
        usingNativeWasapiAudio = true;
      }
    } catch (err) {
      console.warn('Native WASAPI loopback unavailable, falling back to Chromium loopback:', err);
    }
  }

  if (window.edsimz) {
    const nativeRes = await window.edsimz.startNativeVideoCapture({
      sourceId: source.id,
      fps: targetFps,
      dipBounds: source.bounds,
      physicalBounds: source.physicalBounds,
    });

    if (nativeRes.ok) {
      usingNativeCursorFreeVideo = true;
      osCursorBaked = false;
      if (nativeRes.physicalWidth && nativeRes.physicalHeight) {
        sourceWidth = nativeRes.physicalWidth;
        sourceHeight = nativeRes.physicalHeight;
      }
      if (nativeRes.physicalBounds) {
        effectivePhysicalBounds = nativeRes.physicalBounds;
      }
      if (nativeRes.dipBounds) {
        effectiveBounds = nativeRes.dipBounds;
      }
      if (nativeRes.firstFrameMainClockMs !== undefined) {
        firstFrameRawMs = nativeRes.firstFrameMainClockMs + mainClockOffsetMs;
      }

      // Fallback to Chromium default loopback ONLY if native WASAPI loopback did not start
      if (wantSystemAudio && !usingNativeWasapiAudio && isWindowsHost) {
        try {
          const loopback = await navigator.mediaDevices.getDisplayMedia({
            video: {
              width: { ideal: 64, max: 64 },
              height: { ideal: 36, max: 36 },
              frameRate: { ideal: 1, max: 1 },
            } as MediaTrackConstraints,
            audio: true,
          });
          loopback.getVideoTracks().forEach((t) => t.stop());
          const sysTracks = loopback.getAudioTracks();
          if (sysTracks.length > 0) {
            systemAudioStream = new MediaStream(sysTracks);
          }
        } catch (err) {
          console.warn('System loopback audio unavailable:', err);
        }
      }
    }
  }

  // Priority 2 fallback: Chromium getDisplayMedia
  if (!usingNativeCursorFreeVideo) {
    displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: targetFps, max: targetFps },
        width: { ideal: 3840 },
        height: { ideal: 2160 },
        cursor: 'never',
      } as MediaTrackConstraints,
      audio: wantSystemAudio && !usingNativeWasapiAudio && isWindowsHost,
    });

    const videoTrack = displayStream.getVideoTracks()[0];
    try {
      await videoTrack.applyConstraints({
        frameRate: { ideal: targetFps, max: targetFps },
      });
    } catch {}

    const trackSettings = videoTrack.getSettings() as MediaTrackSettings & { cursor?: string };
    sourceWidth = trackSettings.width || source.bounds.width || 1920;
    sourceHeight = trackSettings.height || source.bounds.height || 1080;
    osCursorBaked = trackSettings.cursor !== 'never';
    firstFrameRawMs = performance.now();

    if (!usingNativeWasapiAudio && !systemAudioStream) {
      const sysTracks = displayStream.getAudioTracks();
      if (sysTracks.length > 0) {
        systemAudioStream = new MediaStream(sysTracks);
      }
    }
  }

  // Live audio waveform peak analyzers (separate System Audio & Mic Audio peak envelopes!)
  const systemWaveformPeaks: number[] = [];
  const micWaveformPeaks: number[] = [];
  const combinedPeaks: number[] = [];
  let audioCtx: AudioContext | null = null;
  let peakTimer: number | null = null;

  if (systemAudioStream || micStream) {
    try {
      audioCtx = new AudioContext();
      const sysAnalyser = systemAudioStream ? audioCtx.createAnalyser() : null;
      const micAnalyser = micStream ? audioCtx.createAnalyser() : null;

      if (sysAnalyser && systemAudioStream) {
        sysAnalyser.fftSize = 512;
        audioCtx.createMediaStreamSource(systemAudioStream).connect(sysAnalyser);
      }
      if (micAnalyser && micStream) {
        micAnalyser.fftSize = 512;
        audioCtx.createMediaStreamSource(micStream).connect(micAnalyser);
      }

      const buf = new Float32Array(512);
      const readPeak = (an: AnalyserNode | null): number => {
        if (!an) return 0;
        an.getFloatTimeDomainData(buf);
        let pk = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = Math.abs(buf[i]);
          if (v > pk) pk = v;
        }
        return Math.min(1, pk * 1.85);
      };

      peakTimer = window.setInterval(() => {
        if (paused) return;
        const sPk = readPeak(sysAnalyser);
        const mPk = readPeak(micAnalyser);
        if (sysAnalyser) systemWaveformPeaks.push(Number(sPk.toFixed(3)));
        if (micAnalyser) micWaveformPeaks.push(Number(mPk.toFixed(3)));
        combinedPeaks.push(Number(Math.max(sPk, mPk).toFixed(3)));
      }, 45);
    } catch {}
  }

  const mimeType = chooseBestRecorderMimeType();
  const audioMime =
    typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : '';

  // Fallback video MediaRecorder (only used when native FFmpeg cursor-free capture is not active)
  const screenChunks: BlobPart[] = [];
  let screenRecorder: MediaRecorder | null = null;
  if (!usingNativeCursorFreeVideo && displayStream) {
    const videoOnlyStream = new MediaStream(displayStream.getVideoTracks());
    screenRecorder = new MediaRecorder(videoOnlyStream, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: 24_000_000,
    });
    screenRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) screenChunks.push(e.data);
    };
  }

  // Dedicated System Audio recorder so System Audio is an independent audio track in editing!
  const sysAudioChunks: BlobPart[] = [];
  let sysAudioRecorder: MediaRecorder | null = null;
  if (systemAudioStream && systemAudioStream.getAudioTracks().length > 0) {
    sysAudioRecorder = new MediaRecorder(systemAudioStream, {
      ...(audioMime ? { mimeType: audioMime } : {}),
      audioBitsPerSecond: 192_000,
    });
    sysAudioRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) sysAudioChunks.push(e.data);
    };
  }

  // Optional Webcam recorder
  const webcamChunks: BlobPart[] = [];
  let webcamRecorder: MediaRecorder | null = null;
  if (webcamStream) {
    webcamRecorder = new MediaRecorder(webcamStream, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: 6_000_000,
    });
    webcamRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) webcamChunks.push(e.data);
    };
  }

  // Dedicated Microphone recorder
  const micChunks: BlobPart[] = [];
  let micRecorder: MediaRecorder | null = null;
  if (micStream) {
    micRecorder = new MediaRecorder(micStream, {
      ...(audioMime ? { mimeType: audioMime } : {}),
      audioBitsPerSecond: 192_000,
    });
    micRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) micChunks.push(e.data);
    };
  }

  const pauses: PauseInterval[] = [];
  const rawHookEvents: RawHookEvent[] = [];
  let paused = false;
  let stopped = false;

  let unsubscribeTelemetry: (() => void) | null = null;
  if (window.edsimz) {
    unsubscribeTelemetry = window.edsimz.onTelemetryEvent((ev) => {
      if (paused || stopped) return;
      rawHookEvents.push({
        ...ev,
        rawTimeMs: ev.rawTimeMs + mainClockOffsetMs,
      });
    });
    await window.edsimz.startTelemetry();
  } else {
    const onPointerMove = (e: PointerEvent) => {
      if (paused || stopped) return;
      rawHookEvents.push({
        kind: 'mouse',
        rawTimeMs: performance.now(),
        screenX: e.screenX,
        screenY: e.screenY,
        mouseType: 'move',
        cursor: 'default',
      });
    };
    const onPointerDown = (e: PointerEvent) => {
      if (paused || stopped) return;
      rawHookEvents.push({
        kind: 'mouse',
        rawTimeMs: performance.now(),
        screenX: e.screenX,
        screenY: e.screenY,
        mouseType: 'down',
        button: e.button === 2 ? 'right' : 'left',
        cursor: 'pointer',
      });
    };
    const onPointerUp = (e: PointerEvent) => {
      if (paused || stopped) return;
      rawHookEvents.push({
        kind: 'mouse',
        rawTimeMs: performance.now(),
        screenX: e.screenX,
        screenY: e.screenY,
        mouseType: 'up',
        button: e.button === 2 ? 'right' : 'left',
        cursor: 'default',
      });
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    unsubscribeTelemetry = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }

  screenRecorder?.start(200);
  sysAudioRecorder?.start(200);
  webcamRecorder?.start(200);
  micRecorder?.start(200);

  const hudInterval = window.setInterval(() => {
    if (stopped || !window.edsimz) return;
    window.edsimz.updateHudState({
      isRecording: true,
      isPaused: paused,
      elapsedMs: computeTimelineTimeMs(performance.now(), firstFrameRawMs, pauses),
      sourceName: source.name,
    });
  }, 200);

  return {
    isPaused: () => paused,
    getElapsedMs: () => computeTimelineTimeMs(performance.now(), firstFrameRawMs, pauses),

    pause: () => {
      if (paused || stopped) return;
      paused = true;
      const now = performance.now();
      pauses.push({ startRawMs: now, endRawMs: Number.POSITIVE_INFINITY });
      if (usingNativeCursorFreeVideo && window.edsimz) {
        window.edsimz.pauseNativeVideoCapture().catch(() => {});
      }
      if (usingNativeWasapiAudio && window.edsimz?.pauseSystemAudioLoopback) {
        window.edsimz.pauseSystemAudioLoopback().catch(() => {});
      }
      if (screenRecorder?.state === 'recording') screenRecorder.pause();
      if (sysAudioRecorder?.state === 'recording') sysAudioRecorder.pause();
      if (webcamRecorder?.state === 'recording') webcamRecorder.pause();
      if (micRecorder?.state === 'recording') micRecorder.pause();
    },

    resume: () => {
      if (!paused || stopped) return;
      const now = performance.now();
      const lastPause = pauses[pauses.length - 1];
      if (lastPause && !Number.isFinite(lastPause.endRawMs)) {
        lastPause.endRawMs = now;
      }
      paused = false;
      if (usingNativeCursorFreeVideo && window.edsimz) {
        window.edsimz.resumeNativeVideoCapture().catch(() => {});
      }
      if (usingNativeWasapiAudio && window.edsimz?.resumeSystemAudioLoopback) {
        window.edsimz.resumeSystemAudioLoopback().catch(() => {});
      }
      if (screenRecorder?.state === 'paused') screenRecorder.resume();
      if (sysAudioRecorder?.state === 'paused') sysAudioRecorder.resume();
      if (webcamRecorder?.state === 'paused') webcamRecorder.resume();
      if (micRecorder?.state === 'paused') micRecorder.resume();
    },

    stop: async (): Promise<CompletedRecordingResult> => {
      if (stopped) {
        throw new Error('Recording already stopped');
      }
      stopped = true;
      window.clearInterval(hudInterval);
      if (peakTimer !== null) window.clearInterval(peakTimer);

      const stopRawMs = performance.now();
      const lastPause = pauses[pauses.length - 1];
      if (lastPause && !Number.isFinite(lastPause.endRawMs)) {
        lastPause.endRawMs = stopRawMs;
      }

      unsubscribeTelemetry?.();

      const finalizeRecorder = (rec: MediaRecorder | null, chunks: BlobPart[], type: string) =>
        new Promise<Blob | null>((resolve) => {
          if (!rec || rec.state === 'inactive') {
            resolve(chunks.length ? new Blob(chunks, { type }) : null);
            return;
          }
          rec.onstop = () => {
            resolve(chunks.length ? new Blob(chunks, { type: rec.mimeType || type }) : null);
          };
          rec.stop();
        });

      const [
        nativeStopRes,
        wasapiAudioRes,
        fallbackScreenBlob,
        fallbackSystemAudioBlob,
        webcamBlob,
        micBlob,
      ] = await Promise.all([
        usingNativeCursorFreeVideo && window.edsimz
          ? window.edsimz.stopNativeVideoCapture()
          : Promise.resolve(null),
        usingNativeWasapiAudio && window.edsimz?.stopSystemAudioLoopback
          ? window.edsimz.stopSystemAudioLoopback()
          : Promise.resolve(null),
        finalizeRecorder(screenRecorder, screenChunks, 'video/webm'),
        finalizeRecorder(sysAudioRecorder, sysAudioChunks, 'audio/webm'),
        finalizeRecorder(webcamRecorder, webcamChunks, 'video/webm'),
        finalizeRecorder(micRecorder, micChunks, 'audio/webm'),
      ]);

      let systemAudioBlob: Blob | null = fallbackSystemAudioBlob;
      if (wasapiAudioRes && wasapiAudioRes.ok && wasapiAudioRes.bytes) {
        systemAudioBlob = new Blob([wasapiAudioRes.bytes as BlobPart], {
          type: wasapiAudioRes.mimeType || 'audio/wav',
        });
        if (wasapiAudioRes.peaks && wasapiAudioRes.peaks.length > 0) {
          systemWaveformPeaks.length = 0;
          systemWaveformPeaks.push(...wasapiAudioRes.peaks);
          if (combinedPeaks.length === 0) {
            combinedPeaks.push(...wasapiAudioRes.peaks);
          } else {
            for (let i = 0; i < Math.min(combinedPeaks.length, wasapiAudioRes.peaks.length); i++) {
              combinedPeaks[i] = Math.max(combinedPeaks[i], wasapiAudioRes.peaks[i]);
            }
          }
        }
      }

      if (window.edsimz) {
        await window.edsimz.stopTelemetry();
        await window.edsimz.restoreAfterRecording();
      }

      displayStream?.getTracks().forEach((t) => t.stop());
      systemAudioStream?.getTracks().forEach((t) => t.stop());
      webcamStream?.getTracks().forEach((t) => t.stop());
      micStream?.getTracks().forEach((t) => t.stop());
      await audioCtx?.close().catch(() => {});

      let finalScreenBlob: Blob;
      if (nativeStopRes && nativeStopRes.ok && nativeStopRes.bytes) {
        finalScreenBlob = new Blob([nativeStopRes.bytes as BlobPart], {
          type: nativeStopRes.mimeType || 'video/mp4',
        });
      } else if (fallbackScreenBlob) {
        finalScreenBlob = fallbackScreenBlob;
      } else {
        throw new Error(nativeStopRes?.error || 'Screen recording produced no video frames.');
      }

      const durationMs = Math.max(
        400,
        computeTimelineTimeMs(stopRawMs, firstFrameRawMs, pauses)
      );

      // Normalize mouse, key, typing & UIAutomation input-focus telemetry into [0..1] captured source bounds
      const b = effectiveBounds;
      const physRect = effectivePhysicalBounds || {
        x: Math.round(b.x * (b.scaleFactor || 1)),
        y: Math.round(b.y * (b.scaleFactor || 1)),
        width: Math.max(1, Math.round(b.width * (b.scaleFactor || 1))),
        height: Math.max(1, Math.round(b.height * (b.scaleFactor || 1))),
      };
      const mouseEvents: MouseTelemetryEvent[] = [];
      const keyChords: KeyChordTelemetryEvent[] = [];
      const typingEvents: number[] = [];
      const inputFocusEvents: InputFocusTelemetryEvent[] = [];

      for (const ev of rawHookEvents) {
        const timeMs = computeTimelineTimeMs(ev.rawTimeMs, firstFrameRawMs, pauses);
        if (timeMs < 0 || timeMs > durationMs) continue;

        if (ev.kind === 'mouse' && ev.screenX !== undefined && ev.screenY !== undefined) {
          const usePhys =
            effectivePhysicalBounds !== null &&
            ev.physX !== undefined &&
            ev.physY !== undefined;
          const normX = usePhys
            ? Math.min(
                1,
                Math.max(
                  0,
                  (ev.physX! - effectivePhysicalBounds!.x) /
                    Math.max(1, effectivePhysicalBounds!.width)
                )
              )
            : Math.min(1, Math.max(0, (ev.screenX - b.x) / Math.max(1, b.width)));
          const normY = usePhys
            ? Math.min(
                1,
                Math.max(
                  0,
                  (ev.physY! - effectivePhysicalBounds!.y) /
                    Math.max(1, effectivePhysicalBounds!.height)
                )
              )
            : Math.min(1, Math.max(0, (ev.screenY - b.y) / Math.max(1, b.height)));
          mouseEvents.push({
            timeMs,
            normX,
            normY,
            screenX: ev.screenX,
            screenY: ev.screenY,
            type: ev.mouseType || 'move',
            button: ev.button,
            wheelDeltaY: ev.wheelDeltaY,
            cursor: ev.cursor || 'default',
          });
        } else if (ev.kind === 'key' && ev.chordLabel) {
          keyChords.push({
            timeMs,
            label: ev.chordLabel,
          });
        } else if (ev.kind === 'typing') {
          typingEvents.push(Math.round(timeMs));
        } else if (
          ev.kind === 'input-focus' &&
          ev.physX !== undefined &&
          ev.physY !== undefined &&
          ev.physW !== undefined &&
          ev.physH !== undefined
        ) {
          const cx = ev.physX + ev.physW * 0.5;
          const cy = ev.physY + ev.physH * 0.5;
          // Only record input focus rectangles whose center lies inside the recorded monitor/window!
          if (
            cx >= physRect.x &&
            cx <= physRect.x + physRect.width &&
            cy >= physRect.y &&
            cy <= physRect.y + physRect.height
          ) {
            const normX = Math.min(1, Math.max(0, (cx - physRect.x) / Math.max(1, physRect.width)));
            const normY = Math.min(1, Math.max(0, (cy - physRect.y) / Math.max(1, physRect.height)));
            const normW = Math.min(1, Math.max(0.01, ev.physW / Math.max(1, physRect.width)));
            const normH = Math.min(1, Math.max(0.01, ev.physH / Math.max(1, physRect.height)));
            inputFocusEvents.push({
              timeMs: Math.round(timeMs),
              normX,
              normY,
              normW,
              normH,
              controlType: ev.controlType || 'edit',
            });
          }
        }
      }

      if (mouseEvents.length === 0) {
        mouseEvents.push({
          timeMs: 0,
          normX: 0.5,
          normY: 0.5,
          screenX: b.x + b.width / 2,
          screenY: b.y + b.height / 2,
          type: 'move',
          cursor: 'default',
        });
      }

      const hasSysAudio = Boolean(systemAudioBlob && systemAudioBlob.size > 0);
      const hasMic = Boolean(micBlob && micBlob.size > 0);

      return {
        screenBlob: finalScreenBlob,
        systemAudioBlob: hasSysAudio ? systemAudioBlob : null,
        webcamBlob,
        micBlob: hasMic ? micBlob : null,
        telemetry: {
          durationMs,
          sourceWidth,
          sourceHeight,
          sourceBounds: b,
          captureFps: targetFps,
          osCursorBaked,
          mouseEvents,
          keyChords,
          typingEvents: typingEvents.length ? typingEvents : undefined,
          inputFocusEvents: inputFocusEvents.length ? inputFocusEvents : undefined,
          waveformPeaks: combinedPeaks.length ? combinedPeaks : [0.08, 0.14, 0.1, 0.06],
          systemWaveformPeaks: systemWaveformPeaks.length ? systemWaveformPeaks : undefined,
          micWaveformPeaks: micWaveformPeaks.length ? micWaveformPeaks : undefined,
          hasSystemAudio: hasSysAudio,
          hasMicAudio: hasMic,
          hasWebcam: Boolean(webcamBlob && webcamBlob.size > 0),
        },
      };
    },
  };
}

/**
 * Generates an instant, self-contained 7.2-second 1600×900 studio demo recording
 * with cursor-free video pixels, realistic hand-jitter telemetry, clicks, keystroke chords,
 * AND a synthesized stereo WAV audio track so multi-track audio editing + fast export
 * can be auditioned in one click.
 */
export async function generateInteractiveDemoRecording(): Promise<CompletedRecordingResult> {
  const width = 1600;
  const height = 900;
  const durationMs = 7200;
  const fps = 30;
  const totalFrames = Math.round((durationMs / 1000) * fps);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const stream = canvas.captureStream(fps);
  const mimeType = chooseBestRecorderMimeType();
  const chunks: BlobPart[] = [];
  const rec = new MediaRecorder(stream, {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: 14_000_000,
  });
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const waypoints: Array<[number, number, number, boolean, MouseTelemetryEvent['cursor']]> = [
    [0, 0.5, 0.52, false, 'default'],
    [700, 0.14, 0.24, true, 'pointer'],
    [1350, 0.14, 0.34, true, 'pointer'],
    [2300, 0.48, 0.3, true, 'text'],
    [3400, 0.56, 0.3, false, 'text'],
    [4500, 0.82, 0.16, true, 'pointer'],
    [5400, 0.78, 0.68, true, 'pointer'],
    [6500, 0.5, 0.5, false, 'default'],
    [7200, 0.5, 0.5, false, 'default'],
  ];

  const samplePath = (tMs: number) => {
    for (let i = 1; i < waypoints.length; i++) {
      const [t1, x1, y1, , c1] = waypoints[i];
      if (tMs <= t1) {
        const [t0, x0, y0] = waypoints[i - 1];
        const u = Math.min(1, Math.max(0, (tMs - t0) / Math.max(1, t1 - t0)));
        const s = u * u * (3 - 2 * u);
        const jitterX = Math.sin(tMs * 0.09) * 0.0028 + Math.cos(tMs * 0.17) * 0.0016;
        const jitterY = Math.cos(tMs * 0.11) * 0.0025 + Math.sin(tMs * 0.19) * 0.0015;
        return {
          x: Math.min(0.98, Math.max(0.02, x0 + (x1 - x0) * s + jitterX)),
          y: Math.min(0.98, Math.max(0.02, y0 + (y1 - y0) * s + jitterY)),
          cursor: c1,
        };
      }
    }
    return { x: 0.5, y: 0.5, cursor: 'default' as const };
  };

  const mouseEvents: MouseTelemetryEvent[] = [];
  for (let t = 0; t <= durationMs; t += 16) {
    const pt = samplePath(t);
    mouseEvents.push({
      timeMs: t,
      normX: pt.x,
      normY: pt.y,
      screenX: pt.x * width,
      screenY: pt.y * height,
      type: 'move',
      cursor: pt.cursor,
    });
  }

  const clickTimesMs: number[] = [];
  for (const [t, x, y, isClick, cursor] of waypoints) {
    if (!isClick) continue;
    clickTimesMs.push(t);
    mouseEvents.push({
      timeMs: t,
      normX: x,
      normY: y,
      screenX: x * width,
      screenY: y * height,
      type: 'down',
      button: 'left',
      cursor,
    });
    mouseEvents.push({
      timeMs: t + 95,
      normX: x,
      normY: y,
      screenX: x * width,
      screenY: y * height,
      type: 'up',
      button: 'left',
      cursor,
    });
  }
  mouseEvents.sort((a, b) => a.timeMs - b.timeMs);

  const keyChords: KeyChordTelemetryEvent[] = [
    { timeMs: 2550, label: 'Ctrl + K' },
    { timeMs: 4650, label: 'Ctrl + Shift + E' },
    { timeMs: 5550, label: 'Ctrl + S' },
  ];

  const drawDemoDashboardFrame = (tMs: number) => {
    ctx.fillStyle = '#111113';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#18181B';
    ctx.fillRect(0, 0, 290, height);
    ctx.strokeStyle = '#2E2E34';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(290, 0);
    ctx.lineTo(290, height);
    ctx.stroke();

    ctx.fillStyle = '#24242B';
    ctx.beginPath();
    ctx.roundRect(28, 28, 36, 36, 9);
    ctx.fill();
    ctx.fillStyle = '#FF453A';
    ctx.beginPath();
    ctx.arc(46, 46, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F5F5F7';
    ctx.font = '600 19px "Inter", -apple-system, sans-serif';
    ctx.fillText('EdSimz Studio', 78, 53);

    const navItems = ['Overview', 'Interactive Labs', 'Telemetry Analytics', 'Deployment'];
    navItems.forEach((item, idx) => {
      const y = 175 + idx * 72;
      const active = (tMs < 1300 && idx === 0) || (tMs >= 1300 && idx === 1);
      if (active) {
        ctx.fillStyle = '#26262B';
        ctx.beginPath();
        ctx.roundRect(20, y, 250, 50, 10);
        ctx.fill();
        ctx.strokeStyle = '#383840';
        ctx.stroke();
      }
      ctx.fillStyle = active ? '#F5F5F7' : '#A1A1AA';
      ctx.font = `${active ? 600 : 500} 15px "Inter", -apple-system, sans-serif`;
      ctx.fillText(item, 42, y + 31);
    });

    const searchFocused = tMs >= 2300 && tMs < 4400;
    ctx.fillStyle = '#1C1C20';
    ctx.beginPath();
    ctx.roundRect(340, 228, 720, 60, 11);
    ctx.fill();
    ctx.strokeStyle = searchFocused ? '#0A84FF' : '#2E2E34';
    ctx.lineWidth = searchFocused ? 2 : 1;
    ctx.stroke();

    const typedQuery = 'physics-spring-simulation --60fps';
    const chars =
      tMs < 2450 ? 0 : Math.min(typedQuery.length, Math.floor((tMs - 2450) / 38));
    ctx.fillStyle = chars > 0 ? '#F5F5F7' : '#71717A';
    ctx.font = '500 17px "JetBrains Mono", monospace';
    ctx.fillText(
      chars > 0 ? typedQuery.slice(0, chars) : 'Search simulations and courses…',
      368,
      265
    );

    const published = tMs >= 4500;
    ctx.fillStyle = published ? '#30D158' : '#0A84FF';
    ctx.beginPath();
    ctx.roundRect(1180, 112, 250, 54, 11);
    ctx.fill();
    ctx.fillStyle = published ? '#071B11' : '#FFFFFF';
    ctx.font = '600 15px "Inter", -apple-system, sans-serif';
    ctx.fillText(published ? 'Build Published' : 'Publish Release', 1244, 145);

    const cards = [
      { title: 'Active Learners', val: '28,490', delta: '+18.4%', accent: '#0A84FF' },
      { title: 'Frame Pacing', val: '60.0 fps', delta: '0 dropped', accent: '#30D158' },
      { title: 'Spring Settling', val: '49.8 ms', delta: 'Zero-lag', accent: '#64D2FF' },
    ];
    cards.forEach((c, idx) => {
      const cx = 340 + idx * 410;
      const cy = 340;
      ctx.fillStyle = '#18181B';
      ctx.beginPath();
      ctx.roundRect(cx, cy, 380, 175, 14);
      ctx.fill();
      ctx.strokeStyle = '#2E2E34';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#A1A1AA';
      ctx.font = '500 15px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(c.title, cx + 28, cy + 44);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 36px "JetBrains Mono", monospace';
      ctx.fillText(c.val, cx + 28, cy + 104);

      ctx.fillStyle = c.accent;
      ctx.font = '600 14px "JetBrains Mono", monospace';
      ctx.fillText(c.delta, cx + 28, cy + 144);
    });

    const cardBoost = tMs >= 5400;
    ctx.fillStyle = '#141826';
    ctx.beginPath();
    ctx.roundRect(340, 555, 1200, 285, 20);
    ctx.fill();
    ctx.strokeStyle = cardBoost ? '#F5B041' : 'rgba(255,255,255,0.08)';
    ctx.lineWidth = cardBoost ? 2 : 1;
    ctx.stroke();

    ctx.fillStyle = '#F2F4FA';
    ctx.font = '600 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Real-Time Spring Trajectory & Camera Cage Telemetry', 374, 604);

    ctx.strokeStyle = '#25D0E6';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 0; x <= 740; x += 8) {
      const phase = (x / 740) * Math.PI * 3 - tMs * 0.004;
      const y = 720 + Math.sin(phase) * 46 * Math.exp(-x / 1100);
      if (x === 0) ctx.moveTo(374 + x, y);
      else ctx.lineTo(374 + x, y);
    }
    ctx.stroke();

    ctx.fillStyle = cardBoost ? '#F5B041' : '#1F263B';
    ctx.beginPath();
    ctx.roundRect(1145, 582, 215, 56, 14);
    ctx.fill();
    ctx.fillStyle = cardBoost ? '#120E04' : '#DCE1F0';
    ctx.font = '600 15px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(cardBoost ? '★ Keyframes Locked' : 'Lock Auto-Zooms', 1178, 616);
  };

  rec.start(100);
  for (let f = 0; f < totalFrames; f++) {
    const tMs = (f / fps) * 1000;
    drawDemoDashboardFrame(tMs);
    await new Promise((r) => setTimeout(r, 12));
  }

  const screenBlob = await new Promise<Blob>((resolve) => {
    rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType || 'video/webm' }));
    rec.stop();
  });
  stream.getTracks().forEach((t) => t.stop());

  const demoTypingEvents: number[] = [];
  for (let t = 2450; t <= 3780; t += 42) {
    demoTypingEvents.push(t);
  }
  const demoInputFocusEvents: InputFocusTelemetryEvent[] = [
    {
      timeMs: 2300,
      normX: (340 + 360) / width,
      normY: (228 + 30) / height,
      normW: 720 / width,
      normH: 60 / height,
      controlType: 'edit',
    },
  ];

  const demoAudio = synthesizeDemoAudioWavBlob(durationMs, clickTimesMs);

  return {
    screenBlob,
    systemAudioBlob: demoAudio.blob,
    webcamBlob: null,
    micBlob: null,
    telemetry: {
      durationMs,
      sourceWidth: width,
      sourceHeight: height,
      sourceBounds: { x: 0, y: 0, width, height, scaleFactor: 1 },
      captureFps: fps,
      osCursorBaked: false,
      mouseEvents,
      keyChords,
      typingEvents: demoTypingEvents,
      inputFocusEvents: demoInputFocusEvents,
      waveformPeaks: demoAudio.peaks,
      systemWaveformPeaks: demoAudio.peaks,
      hasSystemAudio: true,
      hasMicAudio: false,
      hasWebcam: false,
    },
  };
}
