import { contextBridge, ipcRenderer } from 'electron';
import type { ShortcutActionId } from '../src/shared/shortcuts';
import type {
  CaptureSourceInfo,
  RawHookEvent,
  SystemAudioSourceInfo,
} from '../src/shared/types';

export interface HudStatePayload {
  isRecording: boolean;
  isPaused: boolean;
  elapsedMs: number;
  sourceName: string;
}

export interface NativeVideoCaptureStartResult {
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
}

export interface NativeScreenshotResult {
  ok: boolean;
  canceled?: boolean;
  dataUrl?: string;
  width?: number;
  height?: number;
  sourceName?: string;
  error?: string;
}

const edsimzBridge = {
  isElectron: true,
  platform: process.platform as 'win32' | 'darwin' | 'linux' | string,

  listFastDisplaySources: (): Promise<CaptureSourceInfo[]> =>
    ipcRenderer.invoke('sources:listFast'),

  listCaptureSources: (options?: {
    includeWindows?: boolean;
    forceRefresh?: boolean;
  }): Promise<CaptureSourceInfo[]> => ipcRenderer.invoke('sources:list', options),

  selectCaptureSource: (sourceId: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('sources:select', sourceId),

  getMainClockNow: (): Promise<number> => ipcRenderer.invoke('clock:now'),

  startTelemetry: (): Promise<{
    engine: 'uiohook+win32' | 'win32-probe' | 'electron-poller';
    startMainClockMs: number;
  }> => ipcRenderer.invoke('telemetry:start'),

  stopTelemetry: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('telemetry:stop'),

  /* ---- Cursor-Free Native FFmpeg Video Capture (`-draw_mouse 0`) ---- */
  startNativeVideoCapture: (payload: {
    sourceId: string;
    fps: 30 | 60;
    dipBounds: { x: number; y: number; width: number; height: number; scaleFactor: number };
    physicalBounds?: { x: number; y: number; width: number; height: number };
  }): Promise<NativeVideoCaptureStartResult> =>
    ipcRenderer.invoke('capture:startNativeVideo', payload),

  pauseNativeVideoCapture: (): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('capture:pauseNativeVideo'),

  resumeNativeVideoCapture: (): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('capture:resumeNativeVideo'),

  stopNativeVideoCapture: (): Promise<{ ok: boolean; bytes?: Uint8Array; mimeType?: string; error?: string }> =>
    ipcRenderer.invoke('capture:stopNativeVideo'),

  /* ---- Selectable Win32 WASAPI System Audio Loopback Sources ---- */
  listSystemAudioSources: (forceRefresh?: boolean): Promise<SystemAudioSourceInfo[]> =>
    ipcRenderer.invoke('audio:listSystemSources', forceRefresh),

  startSystemAudioLoopback: (deviceId: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('audio:startSystemLoopback', deviceId),

  pauseSystemAudioLoopback: (): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('audio:pauseSystemLoopback'),

  resumeSystemAudioLoopback: (): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('audio:resumeSystemLoopback'),

  stopSystemAudioLoopback: (): Promise<{
    ok: boolean;
    bytes?: Uint8Array;
    mimeType?: string;
    peaks?: number[];
    error?: string;
  }> => ipcRenderer.invoke('audio:stopSystemLoopback'),

  /* ---- High-DPI Cursor-Free Native Screenshot & Interactive Region Snip ---- */
  captureSourceScreenshot: (payload: {
    sourceId: string;
    hideWindow?: boolean;
  }): Promise<NativeScreenshotResult> => ipcRenderer.invoke('screenshot:captureSource', payload),

  captureInteractiveRegion: (): Promise<NativeScreenshotResult> =>
    ipcRenderer.invoke('screenshot:captureRegion'),

  captureFullAllScreens: (): Promise<NativeScreenshotResult> =>
    ipcRenderer.invoke('screenshot:captureFullAllScreens'),

  getSnipFreezeFrame: (
    displayIdx?: number
  ): Promise<{
    dataUrl: string;
    scaleFactor: number;
    displayLabel?: string;
    totalDisplays?: number;
    physX?: number;
    physY?: number;
    physicalWidth?: number;
    physicalHeight?: number;
    virtualBounds?: { x: number; y: number; width: number; height: number };
  } | null> => ipcRenderer.invoke('screenshot:getSnipFreezeFrame', displayIdx),

  syncSnipSelection: (sel: {
    active: boolean;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }): void => {
    ipcRenderer.send('screenshot:syncSnipSelection', sel);
  },

  onSnipSelectionState: (
    cb: (sel: { active: boolean; x1: number; y1: number; x2: number; y2: number }) => void
  ): (() => void) => {
    const listener = (
      _e: unknown,
      payload: { active: boolean; x1: number; y1: number; x2: number; y2: number }
    ) => cb(payload);
    ipcRenderer.on('screenshot:snipSelectionState', listener);
    return () => ipcRenderer.removeListener('screenshot:snipSelectionState', listener);
  },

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
  }): void => {
    ipcRenderer.send('screenshot:completeRegionSnip', rect);
  },

  onTriggerQuickRegionSnip: (cb: () => void): (() => void) => {
    const listener = () => cb();
    ipcRenderer.on('screenshot:quickSnipShortcut', listener);
    return () => ipcRenderer.removeListener('screenshot:quickSnipShortcut', listener);
  },

  /* ---- Customizable Global Shortcuts ---- */
  updateGlobalShortcuts: (
    bindings: Partial<Record<ShortcutActionId, string>>
  ): Promise<{ ok: boolean; failed: ShortcutActionId[] }> =>
    ipcRenderer.invoke('shortcuts:updateGlobal', bindings),

  setShortcutsSuspended: (suspended: boolean): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('shortcuts:setSuspended', suspended),

  onGlobalShortcutAction: (cb: (actionId: ShortcutActionId) => void): (() => void) => {
    const listener = (_e: unknown, actionId: ShortcutActionId) => cb(actionId);
    ipcRenderer.on('shortcuts:triggered', listener);
    return () => ipcRenderer.removeListener('shortcuts:triggered', listener);
  },

  /* ---- System Clipboard for Snapshot Studio ---- */
  copyPngToClipboard: (bytes: Uint8Array): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('clipboard:writePng', bytes),

  readClipboardImage: (): Promise<{
    hasImage: boolean;
    dataUrl?: string;
    width?: number;
    height?: number;
  }> => ipcRenderer.invoke('clipboard:readImage'),

  minimizeForRecording: (): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('window:minimizeForRecording'),

  restoreAfterRecording: (): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('window:restoreAfterRecording'),

  updateHudState: (state: HudStatePayload): void => {
    ipcRenderer.send('hud:updateState', state);
  },

  sendHudAction: (action: 'stop' | 'toggle-pause' | 'expand'): void => {
    ipcRenderer.send('hud:action', action);
  },

  onTelemetryEvent: (cb: (event: RawHookEvent) => void): (() => void) => {
    const listener = (_e: unknown, payload: RawHookEvent) => cb(payload);
    ipcRenderer.on('telemetry:event', listener);
    return () => ipcRenderer.removeListener('telemetry:event', listener);
  },

  onRecorderCommand: (cb: (command: 'stop' | 'toggle-pause') => void): (() => void) => {
    const listener = (_e: unknown, command: 'stop' | 'toggle-pause') => cb(command);
    ipcRenderer.on('recorder:command', listener);
    return () => ipcRenderer.removeListener('recorder:command', listener);
  },

  onHudState: (cb: (state: HudStatePayload) => void): (() => void) => {
    const listener = (_e: unknown, state: HudStatePayload) => cb(state);
    ipcRenderer.on('hud:state', listener);
    return () => ipcRenderer.removeListener('hud:state', listener);
  },

  saveBufferToDisk: (payload: {
    suggestedName: string;
    format: 'mp4' | 'webm' | 'json' | 'png' | 'webp' | 'jpg';
    bytes: Uint8Array;
  }): Promise<{ canceled: boolean; filePath?: string }> =>
    ipcRenderer.invoke('export:saveBuffer', payload),

  revealInFolder: (filePath: string): Promise<boolean> =>
    ipcRenderer.invoke('export:revealInFolder', filePath),
};

contextBridge.exposeInMainWorld('edsimz', edsimzBridge);
