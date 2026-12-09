import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  powerSaveBlocker,
  screen,
  session,
  shell,
  type Display,
} from 'electron';
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  DEFAULT_SHORTCUTS,
  GLOBAL_SHORTCUT_IDS,
  type ShortcutActionId,
} from '../src/shared/shortcuts';
import type {
  CaptureSourceInfo,
  CursorShape,
  RawHookEvent,
  SystemAudioSourceInfo,
} from '../src/shared/types';

const bootT0 = performance.now();
const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const IS_LINUX = process.platform === 'linux';

// Prevent Chromium background timer throttling so 60fps capture never drops to 30fps
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
// Windows hybrid-GPU laptops (Intel/AMD iGPU + NVIDIA dGPU) stall CrGpuMain for 350-750 ms compiling
// ANGLE D3D11 Skia tile shaders on launch; CPU tile rasterization eliminates startup UI jank while
// keeping hardware GPU compositing, Canvas2D, and WebCodecs 4K H.264 video encode/decode 100% enabled.
if (IS_WIN) {
  app.commandLine.appendSwitch('disable-gpu-rasterization');
}
// Linux: enable PipeWire screen capture so recording works on Wayland desktops (GNOME/KDE) as well as X11
app.commandLine.appendSwitch(
  'enable-features',
  IS_LINUX ? 'WebCodecs,WebRTCPipeWireCapturer' : 'WebCodecs'
);

if (process.platform === 'win32') {
  app.setAppUserModelId('com.edsimz.recorder');
}

let mainWindow: BrowserWindow | null = null;
let hudWindow: BrowserWindow | null = null;
let snipWindows: BrowserWindow[] = [];
let selectedCaptureSourceId: string | null = null;
let powerSaveId: number | null = null;

let isTelemetryActive = false;
let uiohookLoaded = false;
let uiohookInstance: any = null;
let currentCursorShape: CursorShape = 'default';
let win32Sidecar: ChildProcessWithoutNullStreams | null = null;
let fallbackPollTimer: NodeJS.Timeout | null = null;

interface HudStatePayload {
  isRecording: boolean;
  isPaused: boolean;
  elapsedMs: number;
  sourceName: string;
}

let latestHudState: HudStatePayload = {
  isRecording: false,
  isPaused: false,
  elapsedMs: 0,
  sourceName: 'Display',
};

function closeAllSnipWindows(): void {
  const wins = snipWindows;
  snipWindows = [];
  for (const w of wins) {
    if (w && !w.isDestroyed()) {
      try {
        w.close();
      } catch {}
    }
  }
}

/* ==================== FFMPEG AUTO-DISCOVERY & CURSOR-FREE VIDEO CAPTURE ==================== */

let cachedFfmpegPath: string | null | undefined;

function findFfmpegInDir(baseDir: string, maxDepth = 3): string | null {
  if (!fs.existsSync(baseDir) || maxDepth < 0) return null;
  try {
    const entries = fs.readdirSync(baseDir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(baseDir, entry.name);
      if (entry.isFile() && entry.name.toLowerCase() === 'ffmpeg.exe') {
        return full;
      }
    }
    if (maxDepth > 0) {
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const found = findFfmpegInDir(path.join(baseDir, entry.name), maxDepth - 1);
          if (found) return found;
        }
      }
    }
  } catch {}
  return null;
}

async function resolveFfmpegPath(): Promise<string | null> {
  if (cachedFfmpegPath !== undefined) return cachedFfmpegPath;
  if (process.platform !== 'win32') {
    cachedFfmpegPath = null;
    return null;
  }

  const bundledCandidates = [
    path.join(process.resourcesPath || '', 'ffmpeg.exe'),
    path.join(__dirname, '..', 'bin', 'ffmpeg.exe'),
  ];
  for (const cand of bundledCandidates) {
    if (cand && fs.existsSync(cand)) {
      cachedFfmpegPath = cand;
      return cand;
    }
  }

  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const wingetLink = path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe');
  if (fs.existsSync(wingetLink)) {
    cachedFfmpegPath = wingetLink;
    return wingetLink;
  }

  const wingetPkgs = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
  if (fs.existsSync(wingetPkgs)) {
    try {
      const dirs = fs
        .readdirSync(wingetPkgs, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /ffmpeg/i.test(d.name));
      for (const d of dirs) {
        const bin = findFfmpegInDir(path.join(wingetPkgs, d.name), 3);
        if (bin) {
          cachedFfmpegPath = bin;
          return bin;
        }
      }
    } catch {}
  }

  const fromWhere = await new Promise<string | null>((resolve) => {
    execFile('where.exe', ['ffmpeg'], { windowsHide: true }, (err, stdout) => {
      if (err || !stdout) {
        resolve(null);
        return;
      }
      const first = stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find((s) => s && fs.existsSync(s));
      resolve(first || null);
    });
  });

  cachedFfmpegPath = fromWhere;
  return fromWhere;
}

interface NativeFfmpegSession {
  ffmpegPath: string;
  tempDir: string;
  fps: 30 | 60;
  physX: number;
  physY: number;
  physW: number;
  physH: number;
  segments: string[];
  activeProc: ChildProcessWithoutNullStreams | null;
  activeExitPromise: Promise<void> | null;
}

let nativeVideoSession: NativeFfmpegSession | null = null;

function getElectronDisplayPhysicalRect(d: Display): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  if (process.platform === 'win32' && typeof screen.dipToScreenRect === 'function') {
    try {
      const r = screen.dipToScreenRect(null, d.bounds);
      if (r && r.width > 0 && r.height > 0) {
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }
    } catch {}
  }
  const sf = d.scaleFactor || 1;
  return {
    x: Math.round(d.bounds.x * sf),
    y: Math.round(d.bounds.y * sf),
    width: Math.round(d.bounds.width * sf),
    height: Math.round(d.bounds.height * sf),
  };
}

function matchElectronDisplayForPhysicalRect(phys: {
  x: number;
  y: number;
  width: number;
  height: number;
}): Display {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  if (displays.length === 0) return primary;

  const cx = phys.x + phys.width / 2;
  const cy = phys.y + phys.height / 2;

  let best = displays[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const d of displays) {
    const r = getElectronDisplayPhysicalRect(d);
    const dcx = r.x + r.width / 2;
    const dcy = r.y + r.height / 2;
    const dist = Math.hypot(cx - dcx, cy - dcy);
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best;
}

function computeVirtualPhysicalDesktopBounds(
  extraRects: Array<{ x: number; y: number; width: number; height: number }> = []
): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const displays = screen.getAllDisplays();
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const d of displays) {
    const r = getElectronDisplayPhysicalRect(d);
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxX) maxX = r.x + r.width;
    if (r.y + r.height > maxY) maxY = r.y + r.height;
  }

  for (const r of extraRects) {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxX) maxX = r.x + r.width;
    if (r.y + r.height > maxY) maxY = r.y + r.height;
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 1920, maxY: 1080 };
  }
  return { minX, minY, maxX, maxY };
}

function spawnFfmpegSegment(
  sess: NativeFfmpegSession,
  allowBoundsRetry = true
): Promise<{ startedAtMs: number }> {
  return new Promise((resolve, reject) => {
    const segIdx = String(sess.segments.length).padStart(3, '0');
    const segPath = path.join(sess.tempDir, `seg_${segIdx}.mp4`);
    const gop = Math.max(15, Math.round(sess.fps / 2));

    const args = [
      '-y',
      '-hide_banner',
      '-loglevel',
      'info',
      '-thread_queue_size',
      '512',
      '-f',
      'gdigrab',
      '-draw_mouse',
      '0',
      '-framerate',
      String(sess.fps),
      '-offset_x',
      String(sess.physX),
      '-offset_y',
      String(sess.physY),
      '-video_size',
      `${sess.physW}x${sess.physH}`,
      '-i',
      'desktop',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-tune',
      'zerolatency',
      '-crf',
      '15',
      '-g',
      String(gop),
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      segPath,
    ];

    const proc = spawn(sess.ffmpegPath, args, { windowsHide: true });
    sess.activeProc = proc;

    let settled = false;
    let stderrLog = '';

    sess.activeExitPromise = new Promise<void>((resExit) => {
      proc.on('close', () => {
        if (sess.activeProc === proc) {
          sess.activeProc = null;
        }
        resExit();
      });
      proc.on('error', () => {
        if (sess.activeProc === proc) {
          sess.activeProc = null;
        }
        resExit();
      });
    });

    const startTimer = setTimeout(() => {
      if (!settled) {
        settled = true;
        sess.segments.push(segPath);
        resolve({ startedAtMs: performance.now() });
      }
    }, 2800);

    proc.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      if (stderrLog.length < 4000) stderrLog += text;
      if (!settled && (text.includes('Press [q]') || text.includes('Output #0'))) {
        settled = true;
        clearTimeout(startTimer);
        sess.segments.push(segPath);
        resolve({ startedAtMs: performance.now() });
      }
    });

    proc.on('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(startTimer);

        // Self-healing bounds clamp if a window or monitor slightly overhangs FFmpeg's desktop rect
        const boundsMatch =
          /extends outside window area \((-?\d+),(-?\d+)\),\((-?\d+),(-?\d+)\)/.exec(stderrLog);
        if (allowBoundsRetry && boundsMatch) {
          const minX = Number(boundsMatch[1]);
          const minY = Number(boundsMatch[2]);
          const maxX = Number(boundsMatch[3]);
          const maxY = Number(boundsMatch[4]);
          if (maxX - minX >= 64 && maxY - minY >= 64) {
            const nx = Math.max(minX, Math.min(maxX - 64, sess.physX));
            const ny = Math.max(minY, Math.min(maxY - 64, sess.physY));
            let nw = Math.min(sess.physW, maxX - nx);
            let nh = Math.min(sess.physH, maxY - ny);
            nw = Math.max(64, nw - (nw % 2));
            nh = Math.max(64, nh - (nh % 2));
            sess.physX = nx;
            sess.physY = ny;
            sess.physW = nw;
            sess.physH = nh;
            spawnFfmpegSegment(sess, false).then(resolve, reject);
            return;
          }
        }

        reject(new Error(`FFmpeg exited early (code ${code}): ${stderrLog.slice(-400)}`));
      }
    });

    proc.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(startTimer);
        reject(err);
      }
    });
  });
}

async function stopActiveFfmpegSegment(sess: NativeFfmpegSession): Promise<void> {
  const proc = sess.activeProc;
  const exitWait = sess.activeExitPromise;
  if (!proc || !exitWait) return;

  try {
    proc.stdin.write('q\n');
    proc.stdin.end();
  } catch {}

  await Promise.race([
    exitWait,
    new Promise<void>((resolve) =>
      setTimeout(() => {
        try {
          proc.kill('SIGINT');
        } catch {}
        resolve();
      }, 2600)
    ),
  ]);
}

/* ==================== PRECOMPILED NATIVE HELPER, DISPLAY DISCOVERY & SCREENSHOTS ==================== */

interface Win32PhysicalMonitorInfo {
  deviceName: string;
  isPrimary: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
  thumbnailDataUrl: string;
}

interface StartupNativeCache {
  monitors: Win32PhysicalMonitorInfo[];
  panoramicThumbDataUrl: string;
  virtualBounds: { x: number; y: number; width: number; height: number } | null;
  audioSources: SystemAudioSourceInfo[];
  timestampMs: number;
}

let cachedStartup: StartupNativeCache | null = null;
let startupCachePromise: Promise<StartupNativeCache | null> | null = null;

function resolveNativeHelperPath(): string {
  // When packaged inside an asar archive, executables must run from the `.asar.unpacked` mirror
  return path
    .join(__dirname, 'edsimz-native-helper.exe')
    .replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
}

function parseNativeHelperStdout(stdout: string): {
  monitors: Win32PhysicalMonitorInfo[];
  panoramicThumbDataUrl: string;
  virtualBounds: { x: number; y: number; width: number; height: number } | null;
  windowRects: Map<number, { x: number; y: number; width: number; height: number }>;
  audioSources: SystemAudioSourceInfo[];
} {
  const monitors: Win32PhysicalMonitorInfo[] = [];
  let panoramicThumbDataUrl = '';
  let virtualBounds: { x: number; y: number; width: number; height: number } | null = null;
  const windowRects = new Map<number, { x: number; y: number; width: number; height: number }>();
  const audioSources: SystemAudioSourceInfo[] = [];

  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('VIRT|')) {
      const p = line.split('|');
      if (p.length >= 6) {
        const vx = Number(p[1]);
        const vy = Number(p[2]);
        const vw = Number(p[3]);
        const vh = Number(p[4]);
        if (vw > 0 && vh > 0) {
          virtualBounds = { x: vx, y: vy, width: vw, height: vh };
        }
        if (p[5]) {
          panoramicThumbDataUrl = `data:image/jpeg;base64,${p[5]}`;
        }
      }
    } else if (line.startsWith('MON|')) {
      const p = line.split('|');
      if (p.length >= 9) {
        monitors.push({
          deviceName: p[1],
          isPrimary: p[2] === '1',
          x: Number(p[3]),
          y: Number(p[4]),
          width: Number(p[5]),
          height: Number(p[6]),
          scaleFactor: Number(p[7]) || 1,
          thumbnailDataUrl: p[8] ? `data:image/jpeg;base64,${p[8]}` : '',
        });
      }
    } else if (line.startsWith('WIN|')) {
      const p = line.split('|');
      if (p.length === 6) {
        const id = Number(p[1]);
        const x = Number(p[2]);
        const y = Number(p[3]);
        const width = Number(p[4]);
        const height = Number(p[5]);
        if (width > 32 && height > 32) {
          windowRects.set(id, { x, y, width, height });
        }
      }
    } else if (line.startsWith('DEV|')) {
      const p = line.split('|');
      if (p.length >= 4 && p[1]) {
        audioSources.push({
          id: p[1],
          isDefault: p[2] === '1',
          name: p.slice(3).join('|').trim() || 'System Output',
        });
      }
    }
  }

  audioSources.sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return {
    monitors,
    panoramicThumbDataUrl,
    virtualBounds,
    windowRects,
    audioSources,
  };
}

/**
 * Asynchronously warms live display thumbnails + WASAPI audio render endpoints in ONE 22 KB native
 * child process (`edsimz-native-helper.exe startup-init`) off the Electron main thread (~110 ms),
 * completely eliminating cold PowerShell + csc.exe compilation stalls on startup.
 */
function warmStartupNativeCache(): Promise<StartupNativeCache | null> {
  if (process.platform !== 'win32') return Promise.resolve(null);
  if (startupCachePromise) return startupCachePromise;

  const helperExe = resolveNativeHelperPath();
  if (!fs.existsSync(helperExe)) return Promise.resolve(null);

  startupCachePromise = new Promise<StartupNativeCache | null>((resolve) => {
    execFile(
      helperExe,
      ['startup-init'],
      { windowsHide: true, timeout: 4500, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        startupCachePromise = null;
        if (err || !stdout) {
          resolve(null);
          return;
        }
        const parsed = parseNativeHelperStdout(stdout);
        cachedStartup = {
          monitors: parsed.monitors,
          panoramicThumbDataUrl: parsed.panoramicThumbDataUrl,
          virtualBounds: parsed.virtualBounds,
          audioSources: parsed.audioSources,
          timestampMs: Date.now(),
        };
        resolve(cachedStartup);
      }
    );
  });

  return startupCachePromise;
}

/**
 * Queries ALL connected Windows monitors across all GPUs (Intel/AMD iGPU + NVIDIA dGPU)
 * directly via precompiled `edsimz-native-helper.exe` (`EnumDisplaySettingsW` + `GetDpiForMonitor`
 * under Per-Monitor-V2 DPI awareness), returning cached boot results in 0 ms when fresh.
 */
async function queryWin32MonitorsAndWindows(
  hwnds: number[],
  captureDisplayThumbs: boolean,
  forceRefresh = false
): Promise<{
  monitors: Win32PhysicalMonitorInfo[];
  panoramicThumbDataUrl: string;
  virtualBounds: { x: number; y: number; width: number; height: number } | null;
  windowRects: Map<number, { x: number; y: number; width: number; height: number }>;
}> {
  const emptyRects = new Map<number, { x: number; y: number; width: number; height: number }>();
  if (process.platform !== 'win32') {
    return {
      monitors: [],
      panoramicThumbDataUrl: '',
      virtualBounds: null,
      windowRects: emptyRects,
    };
  }

  const validHwnds = hwnds.filter((n) => Number.isFinite(n) && n > 0);

  if (!forceRefresh && validHwnds.length === 0) {
    if (
      cachedStartup &&
      cachedStartup.monitors.length > 0 &&
      Date.now() - cachedStartup.timestampMs < 8000 &&
      (!captureDisplayThumbs || cachedStartup.monitors.some((m) => Boolean(m.thumbnailDataUrl)))
    ) {
      return {
        monitors: cachedStartup.monitors,
        panoramicThumbDataUrl: cachedStartup.panoramicThumbDataUrl,
        virtualBounds: cachedStartup.virtualBounds,
        windowRects: emptyRects,
      };
    }
    if (startupCachePromise) {
      const warmed = await startupCachePromise;
      if (warmed && warmed.monitors.length > 0) {
        return {
          monitors: warmed.monitors,
          panoramicThumbDataUrl: warmed.panoramicThumbDataUrl,
          virtualBounds: warmed.virtualBounds,
          windowRects: emptyRects,
        };
      }
    }
  }

  const helperExe = resolveNativeHelperPath();
  if (!fs.existsSync(helperExe)) {
    return {
      monitors: [],
      panoramicThumbDataUrl: '',
      virtualBounds: null,
      windowRects: emptyRects,
    };
  }

  const hwndCsv = validHwnds.length > 0 ? validHwnds.join(',') : '';
  const args = ['monitors', captureDisplayThumbs ? '1' : '0'];
  if (hwndCsv) args.push(hwndCsv);

  return new Promise((resolve) => {
    execFile(
      helperExe,
      args,
      { windowsHide: true, timeout: 4500, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout) {
          resolve({
            monitors: [],
            panoramicThumbDataUrl: '',
            virtualBounds: null,
            windowRects: emptyRects,
          });
          return;
        }
        const parsed = parseNativeHelperStdout(stdout);
        if (captureDisplayThumbs && parsed.monitors.length > 0) {
          cachedStartup = {
            monitors: parsed.monitors,
            panoramicThumbDataUrl: parsed.panoramicThumbDataUrl,
            virtualBounds: parsed.virtualBounds,
            audioSources: cachedStartup?.audioSources || [],
            timestampMs: Date.now(),
          };
        }
        resolve({
          monitors: parsed.monitors,
          panoramicThumbDataUrl: parsed.panoramicThumbDataUrl,
          virtualBounds: parsed.virtualBounds,
          windowRects: parsed.windowRects,
        });
      }
    );
  });
}

/* ==================== macOS / LINUX CROSS-PLATFORM SCREEN CAPTURE (desktopCapturer) ==================== */

interface PortableFreezeMonitor {
  isPrimary: boolean;
  physX: number;
  physY: number;
  physW: number;
  physH: number;
  scaleFactor: number;
  pngPath: string;
  electronDisplayId?: number;
}

/** Displays sorted exactly like `listFastDisplaySources()` (primary first, then left-to-right). */
function getSortedElectronDisplays(): Display[] {
  const primary = screen.getPrimaryDisplay();
  return [...screen.getAllDisplays()].sort((a, b) => {
    const aPrim = a.id === primary.id ? 0 : 1;
    const bPrim = b.id === primary.id ? 0 : 1;
    if (aPrim !== bPrim) return aPrim - bPrim;
    if (a.bounds.x !== b.bounds.x) return a.bounds.x - b.bounds.x;
    return a.bounds.y - b.bounds.y;
  });
}

/**
 * macOS & Linux fallback for the Windows native helper: grabs full-resolution frames of every display via
 * Chromium's `desktopCapturer` (ScreenCaptureKit on macOS, X11/PipeWire on Linux), normalizes them into ONE
 * shared pixel space (DIP × highest scale factor) and stitches a panoramic all-screens PNG for cross-monitor snips.
 */
async function capturePortableFreezeFrames(): Promise<{
  monitors: PortableFreezeMonitor[];
  panoramic: { physX: number; physY: number; physW: number; physH: number; pngPath: string } | null;
}> {
  const displays = getSortedElectronDisplays();
  if (displays.length === 0) return { monitors: [], panoramic: null };

  const maxSf = Math.max(1, ...displays.map((d) => d.scaleFactor || 1));
  const rects = displays.map((d) => ({
    x: Math.round(d.bounds.x * maxSf),
    y: Math.round(d.bounds.y * maxSf),
    width: Math.round(d.bounds.width * maxSf),
    height: Math.round(d.bounds.height * maxSf),
  }));
  const thumbW = Math.max(...rects.map((r) => r.width));
  const thumbH = Math.max(...rects.map((r) => r.height));

  const sources = await desktopCapturer
    .getSources({ types: ['screen'], thumbnailSize: { width: thumbW, height: thumbH } })
    .catch(() => []);
  if (sources.length === 0) return { monitors: [], panoramic: null };

  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'edsimz-snip-'));
  const monitors: PortableFreezeMonitor[] = [];
  const bitmaps: Array<{ bmp: Buffer; rect: { x: number; y: number; width: number; height: number } }> = [];

  displays.forEach((d, idx) => {
    const src =
      sources.find((s) => String(s.display_id) === String(d.id)) ||
      (sources.length === displays.length ? sources[idx] : undefined);
    if (!src || src.thumbnail.isEmpty()) return;
    const r = rects[idx];
    let img = src.thumbnail;
    const sz = img.getSize();
    if (sz.width !== r.width || sz.height !== r.height) {
      img = img.resize({ width: r.width, height: r.height, quality: 'best' });
    }
    const pngPath = path.join(tempDir, `mon_${idx}.png`);
    fs.writeFileSync(pngPath, img.toPNG());
    monitors.push({
      isPrimary: idx === 0,
      physX: r.x,
      physY: r.y,
      physW: r.width,
      physH: r.height,
      scaleFactor: maxSf,
      pngPath,
      electronDisplayId: d.id,
    });
    bitmaps.push({ bmp: img.toBitmap(), rect: r });
  });

  if (monitors.length === 0) {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    return { monitors: [], panoramic: null };
  }

  const minX = Math.min(...monitors.map((m) => m.physX));
  const minY = Math.min(...monitors.map((m) => m.physY));
  const maxX = Math.max(...monitors.map((m) => m.physX + m.physW));
  const maxY = Math.max(...monitors.map((m) => m.physY + m.physH));
  const vw = maxX - minX;
  const vh = maxY - minY;
  const allPath = path.join(tempDir, 'all_screens.png');

  if (monitors.length === 1) {
    fs.copyFileSync(monitors[0].pngPath, allPath);
  } else {
    // Stitch BGRA bitmaps row-by-row into one panoramic canvas (dark fill where no display exists)
    const canvas = Buffer.alloc(vw * vh * 4);
    for (let i = 0; i < canvas.length; i += 4) {
      canvas[i] = 14;
      canvas[i + 1] = 12;
      canvas[i + 2] = 12;
      canvas[i + 3] = 255;
    }
    for (const { bmp, rect } of bitmaps) {
      const ox = rect.x - minX;
      const oy = rect.y - minY;
      const rowBytes = rect.width * 4;
      for (let row = 0; row < rect.height; row++) {
        const srcStart = row * rowBytes;
        if (srcStart + rowBytes > bmp.length) break;
        bmp.copy(canvas, ((oy + row) * vw + ox) * 4, srcStart, srcStart + rowBytes);
      }
    }
    const pano = nativeImage.createFromBitmap(canvas, { width: vw, height: vh });
    fs.writeFileSync(allPath, pano.toPNG());
  }

  return {
    monitors,
    panoramic: { physX: minX, physY: minY, physW: vw, physH: vh, pngPath: allPath },
  };
}

/** macOS & Linux: full-resolution capture of a single window or display by its source id. */
async function capturePortableSourceScreenshot(
  sourceId: string
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (sourceId.startsWith('window:')) {
    const maxDisp = getSortedElectronDisplays().reduce(
      (acc, d) => Math.max(acc, d.bounds.width * (d.scaleFactor || 1)),
      1920
    );
    const wins = await desktopCapturer
      .getSources({
        types: ['window'],
        thumbnailSize: { width: Math.round(maxDisp), height: Math.round(maxDisp) },
      })
      .catch(() => []);
    const win = wins.find((w) => w.id === sourceId);
    if (!win || win.thumbnail.isEmpty()) return null;
    const sz = win.thumbnail.getSize();
    return { dataUrl: win.thumbnail.toDataURL(), width: sz.width, height: sz.height };
  }

  const frames = await capturePortableFreezeFrames();
  try {
    let pngPath: string | null = null;
    if (sourceId === 'win32-display:all' && frames.panoramic) {
      pngPath = frames.panoramic.pngPath;
    } else {
      const idx = sourceId.startsWith('win32-display:') ? Number(sourceId.split(':')[1]) : 0;
      const sorted = getSortedElectronDisplays();
      const wantedId = sorted[Number.isFinite(idx) ? idx : 0]?.id;
      const mon =
        frames.monitors.find((m) => m.electronDisplayId === wantedId) || frames.monitors[0];
      pngPath = mon?.pngPath || null;
    }
    if (!pngPath || !fs.existsSync(pngPath)) return null;
    const img = nativeImage.createFromPath(pngPath);
    const sz = img.getSize();
    return { dataUrl: img.toDataURL(), width: sz.width, height: sz.height };
  } finally {
    const dir = frames.monitors[0] ? path.dirname(frames.monitors[0].pngPath) : null;
    if (dir) await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Resolves our portable `win32-display:N` ids (used on every OS) to a Chromium desktopCapturer source. */
function resolveDesktopCapturerSourceForSelection(
  sources: Electron.DesktopCapturerSource[]
): Electron.DesktopCapturerSource | undefined {
  const sel = selectedCaptureSourceId;
  if (sel) {
    const direct = sources.find((s) => s.id === sel);
    if (direct) return direct;
    if (sel.startsWith('win32-display:')) {
      const idx = Number(sel.split(':')[1]);
      const sorted = getSortedElectronDisplays();
      const disp = Number.isFinite(idx) ? sorted[idx] : sorted[0];
      if (disp) {
        const byDisplay = sources.find(
          (s) => s.id.startsWith('screen:') && String(s.display_id) === String(disp.id)
        );
        if (byDisplay) return byDisplay;
      }
    }
  }
  return sources.find((s) => s.id.startsWith('screen:')) || sources[0];
}

/**
 * Captures a crisp physical-pixel PNG of any screen rectangle on Windows WITHOUT the OS mouse cursor.
 */
async function capturePhysicalRectCursorFreePng(rect: {
  x: number;
  y: number;
  width: number;
  height: number;
}): Promise<{ pngPath: string; width: number; height: number } | null> {
  if (process.platform !== 'win32') return null;
  const helperExe = resolveNativeHelperPath();
  if (!fs.existsSync(helperExe)) return null;

  const w = Math.max(16, Math.round(rect.width));
  const h = Math.max(16, Math.round(rect.height));
  const x = Math.round(rect.x);
  const y = Math.round(rect.y);
  const outPath = path.join(
    os.tmpdir(),
    `edsimz-shot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`
  );

  const ok = await new Promise<boolean>((resolve) => {
    execFile(
      helperExe,
      ['shot-rect', String(x), String(y), String(w), String(h), outPath],
      { windowsHide: true, timeout: 4500 },
      (err) => {
        resolve(!err && fs.existsSync(outPath));
      }
    );
  });

  if (!ok) return null;
  return { pngPath: outPath, width: w, height: h };
}

/**
 * Captures full physical-resolution cursor-free PNG freeze-frames for ALL connected monitors
 * PLUS a stitched panoramic full-desktop PNG in ONE fast native call (`edsimz-native-helper.exe snip-all`).
 */
async function captureAllMonitorsFreezeFrames(): Promise<{
  monitors: Array<{
    isPrimary: boolean;
    physX: number;
    physY: number;
    physW: number;
    physH: number;
    scaleFactor: number;
    pngPath: string;
    electronDisplayId?: number;
  }>;
  panoramic: {
    physX: number;
    physY: number;
    physW: number;
    physH: number;
    pngPath: string;
  } | null;
}> {
  if (process.platform !== 'win32') return capturePortableFreezeFrames();
  const helperExe = resolveNativeHelperPath();
  if (!fs.existsSync(helperExe)) return { monitors: [], panoramic: null };

  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'edsimz-snip-'));
  const monitors: Array<{
    isPrimary: boolean;
    physX: number;
    physY: number;
    physW: number;
    physH: number;
    scaleFactor: number;
    pngPath: string;
  }> = [];
  let panoramic: {
    physX: number;
    physY: number;
    physW: number;
    physH: number;
    pngPath: string;
  } | null = null;

  await new Promise<void>((resolve) => {
    execFile(
      helperExe,
      ['snip-all', tempDir],
      { windowsHide: true, timeout: 5500 },
      (err, stdout) => {
        if (!err && stdout) {
          for (const raw of stdout.split(/\r?\n/)) {
            const line = raw.trim();
            if (line.startsWith('MON|')) {
              const p = line.split('|');
              if (p.length === 9 && fs.existsSync(p[8])) {
                monitors.push({
                  isPrimary: p[2] === '1',
                  physX: Number(p[3]),
                  physY: Number(p[4]),
                  physW: Number(p[5]),
                  physH: Number(p[6]),
                  scaleFactor: Number(p[7]) || 1,
                  pngPath: p[8],
                });
              }
            } else if (line.startsWith('ALL|')) {
              const p = line.split('|');
              if (p.length === 6 && fs.existsSync(p[5])) {
                panoramic = {
                  physX: Number(p[1]),
                  physY: Number(p[2]),
                  physW: Number(p[3]),
                  physH: Number(p[4]),
                  pngPath: p[5],
                };
              }
            }
          }
        }
        resolve();
      }
    );
  });

  if (monitors.length === 0) {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
  return { monitors, panoramic };
}

/* ==================== WINDOWS & ROUTES ==================== */

function getPreloadPath(): string {
  return path.join(__dirname, 'preload.cjs');
}

function getAppIconPath(): string | undefined {
  const icoCandidate = path.join(__dirname, '..', 'build', 'icon.ico');
  if (IS_WIN && fs.existsSync(icoCandidate)) return icoCandidate;
  const pngCandidate = path.join(__dirname, '..', 'build', 'icon.png');
  if (fs.existsSync(pngCandidate)) return pngCandidate;
  return undefined;
}

function loadRoute(win: BrowserWindow, hashRoute = ''): void {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(hashRoute ? `${devUrl}/#${hashRoute}` : devUrl);
  } else {
    const indexHtml = path.join(__dirname, '..', 'dist', 'index.html');
    win.loadFile(indexHtml, hashRoute ? { hash: hashRoute } : undefined);
  }
}

function createMainWindow(): void {
  const iconPath = getAppIconPath();
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    title: 'EdSimz Recorder',
    icon: iconPath,
    show: false,
    backgroundColor: '#111113',
    autoHideMenuBar: true,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  let revealed = false;
  const revealMainWindow = () => {
    if (revealed || !mainWindow || mainWindow.isDestroyed()) return;
    revealed = true;
    mainWindow.show();
    // Start native thumbnail + WASAPI warm-up right AFTER first frame renders so GDI/DWM
    // never contends with Chromium's initial GPU/D3D11 shader & swapchain setup!
    setTimeout(() => {
      void warmStartupNativeCache();
    }, 20);
  };

  mainWindow.once('ready-to-show', revealMainWindow);
  setTimeout(revealMainWindow, 900);

  loadRoute(mainWindow);

  mainWindow.on('closed', () => {
    mainWindow = null;
    destroyHudWindow();
    closeAllSnipWindows();
    stopTelemetryCapture();
    abortWasapiLoopbackSession();
  });
}

function ensureHudWindow(): BrowserWindow {
  if (hudWindow && !hudWindow.isDestroyed()) {
    return hudWindow;
  }

  const primary = screen.getPrimaryDisplay();
  const hudWidth = 330;
  const hudHeight = 62;
  const x = primary.workArea.x + primary.workArea.width - hudWidth - 24;
  const y = primary.workArea.y + primary.workArea.height - hudHeight - 24;

  hudWindow = new BrowserWindow({
    width: hudWidth,
    height: hudHeight,
    x,
    y,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: true,
    hasShadow: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  try {
    hudWindow.setContentProtection(true);
  } catch {}
  hudWindow.setAlwaysOnTop(true, 'screen-saver');
  loadRoute(hudWindow, '/hud');

  hudWindow.webContents.on('did-finish-load', () => {
    hudWindow?.webContents.send('hud:state', latestHudState);
  });

  hudWindow.on('closed', () => {
    hudWindow = null;
  });

  return hudWindow;
}

function destroyHudWindow(): void {
  if (hudWindow && !hudWindow.isDestroyed()) {
    hudWindow.close();
  }
  hudWindow = null;
}

function emitRawHookEvent(event: RawHookEvent): void {
  if (!isTelemetryActive || !mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('telemetry:event', event);
}

/**
 * Spawns a Per-Monitor-V2 DPI-aware Win32 C# + UIAutomation sidecar to inspect:
 * - Real OS cursor shape (`pointer`, `text` I-beam, `crosshair`, etc.)
 * - Exact physical mouse coordinates & buttons (when uIOhook fallback is active)
 * - Focused OS/browser input field bounding boxes (`Edit`, `ComboBox`, editable `Document`)
 *   so Smart Auto-Zoom locks onto input fields cleanly while typing!
 */
function startWin32CursorSidecar(includeButtonsAndPosition: boolean): void {
  if (process.platform !== 'win32' || win32Sidecar) return;
  const helperExe = resolveNativeHelperPath();
  if (!fs.existsSync(helperExe)) return;

  try {
    const child = spawn(
      helperExe,
      ['cursor-probe', includeButtonsAndPosition ? '1' : '0'],
      { windowsHide: true }
    );
    win32Sidecar = child;

    let buffer = '';
    let lastButtons = 0;

    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      let nl: number;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;

        if (line.startsWith('SHAPE|')) {
          currentCursorShape = (line.slice(6) as CursorShape) || 'default';
          continue;
        }

        if (line.startsWith('FOCUS|')) {
          const fp = line.split('|');
          if (fp.length === 6) {
            const controlType = fp[1] as 'edit' | 'combo' | 'document';
            const physX = Number(fp[2]);
            const physY = Number(fp[3]);
            const physW = Number(fp[4]);
            const physH = Number(fp[5]);
            if (
              Number.isFinite(physX) &&
              Number.isFinite(physY) &&
              physW >= 24 &&
              physH >= 14
            ) {
              emitRawHookEvent({
                kind: 'input-focus',
                rawTimeMs: performance.now(),
                physX,
                physY,
                physW,
                physH,
                controlType,
              });
            }
          }
          continue;
        }

        const parts = line.split('|');
        if (parts.length === 4) {
          const shape = (parts[0] as CursorShape) || 'default';
          const physX = Number(parts[1]);
          const physY = Number(parts[2]);
          const btns = Number(parts[3]);
          currentCursorShape = shape;

          const dip = screen.screenToDipPoint({ x: physX, y: physY });
          const now = performance.now();

          const changed = btns ^ lastButtons;
          if (changed & 1) {
            emitRawHookEvent({
              kind: 'mouse',
              rawTimeMs: now,
              screenX: dip.x,
              screenY: dip.y,
              physX,
              physY,
              mouseType: btns & 1 ? 'down' : 'up',
              button: 'left',
              cursor: shape,
            });
          } else if (changed & 2) {
            emitRawHookEvent({
              kind: 'mouse',
              rawTimeMs: now,
              screenX: dip.x,
              screenY: dip.y,
              physX,
              physY,
              mouseType: btns & 2 ? 'down' : 'up',
              button: 'right',
              cursor: shape,
            });
          } else {
            emitRawHookEvent({
              kind: 'mouse',
              rawTimeMs: now,
              screenX: dip.x,
              screenY: dip.y,
              physX,
              physY,
              mouseType: 'move',
              cursor: shape,
            });
          }
          lastButtons = btns;
        }
      }
    });

    child.on('exit', () => {
      if (win32Sidecar === child) {
        win32Sidecar = null;
      }
    });
  } catch {
    win32Sidecar = null;
  }
}

function stopWin32CursorSidecar(): void {
  if (win32Sidecar) {
    try {
      win32Sidecar.kill();
    } catch {}
    win32Sidecar = null;
  }
}

function initUiohookIfAvailable(): boolean {
  if (uiohookLoaded) return !!uiohookInstance;
  uiohookLoaded = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('uiohook-napi');
    const { uIOhook, UiohookKey } = mod;
    const keyNamesByCode: Record<number, string> = {};
    if (UiohookKey) {
      for (const [name, code] of Object.entries(UiohookKey)) {
        if (typeof code === 'number') {
          keyNamesByCode[code] = name;
        }
      }
    }

    const modifierNames = new Set([
      'Ctrl',
      'CtrlRight',
      'Alt',
      'AltRight',
      'Shift',
      'ShiftRight',
      'Meta',
      'MetaRight',
    ]);

    const toDip = (x: number, y: number) =>
      process.platform === 'win32' ? screen.screenToDipPoint({ x, y }) : { x, y };

    const mapButton = (btn: unknown): 'left' | 'right' | 'middle' => {
      if (btn === 2) return 'right';
      if (btn === 3) return 'middle';
      return 'left';
    };

    uIOhook.on('mousemove', (e: any) => {
      if (!isTelemetryActive) return;
      const pt = toDip(e.x, e.y);
      emitRawHookEvent({
        kind: 'mouse',
        rawTimeMs: performance.now(),
        screenX: pt.x,
        screenY: pt.y,
        physX: IS_WIN ? e.x : undefined,
        physY: IS_WIN ? e.y : undefined,
        mouseType: 'move',
        cursor: currentCursorShape,
      });
    });

    uIOhook.on('mousedown', (e: any) => {
      if (!isTelemetryActive) return;
      const pt = toDip(e.x, e.y);
      emitRawHookEvent({
        kind: 'mouse',
        rawTimeMs: performance.now(),
        screenX: pt.x,
        screenY: pt.y,
        physX: IS_WIN ? e.x : undefined,
        physY: IS_WIN ? e.y : undefined,
        mouseType: 'down',
        button: mapButton(e.button),
        cursor: currentCursorShape,
      });
    });

    uIOhook.on('mouseup', (e: any) => {
      if (!isTelemetryActive) return;
      const pt = toDip(e.x, e.y);
      emitRawHookEvent({
        kind: 'mouse',
        rawTimeMs: performance.now(),
        screenX: pt.x,
        screenY: pt.y,
        physX: IS_WIN ? e.x : undefined,
        physY: IS_WIN ? e.y : undefined,
        mouseType: 'up',
        button: mapButton(e.button),
        cursor: currentCursorShape,
      });
    });

    uIOhook.on('wheel', (e: any) => {
      if (!isTelemetryActive) return;
      const pt = toDip(e.x ?? 0, e.y ?? 0);
      emitRawHookEvent({
        kind: 'mouse',
        rawTimeMs: performance.now(),
        screenX: pt.x,
        screenY: pt.y,
        physX: IS_WIN ? e.x ?? 0 : undefined,
        physY: IS_WIN ? e.y ?? 0 : undefined,
        mouseType: 'wheel',
        wheelDeltaY: Number(e.rotation ?? 0),
        cursor: currentCursorShape,
      });
    });

    let lastChordAt = 0;
    let lastTypingAt = 0;
    uIOhook.on('keydown', (e: any) => {
      if (!isTelemetryActive) return;
      const keyName = keyNamesByCode[e.keycode] || '';
      if (!keyName || modifierNames.has(keyName)) return;

      const now = performance.now();
      const hasMainMod = Boolean(e.ctrlKey || e.altKey || e.metaKey);
      const isSpecialKey =
        /^F\d+$/.test(keyName) ||
        keyName === 'Escape' ||
        keyName === 'Enter' ||
        keyName === 'Tab';

      // Privacy-safe typing activity pulse for Smart Auto-Zoom input-field hold (NEVER records characters!)
      const isNavOnlyArrow =
        keyName === 'PageUp' ||
        keyName === 'PageDown' ||
        keyName === 'ArrowUp' ||
        keyName === 'ArrowDown';
      if (!hasMainMod && !/^F\d+$/.test(keyName) && !isNavOnlyArrow) {
        if (now - lastTypingAt >= 36) {
          lastTypingAt = now;
          const navKey =
            keyName === 'Tab' || keyName === 'Enter' || keyName === 'Escape'
              ? keyName
              : undefined;
          emitRawHookEvent({
            kind: 'typing',
            rawTimeMs: now,
            navKey,
          });
        }
      }

      if (!hasMainMod && !isSpecialKey) return;
      if (now - lastChordAt < 120) return;
      lastChordAt = now;

      const parts: string[] = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.metaKey) parts.push(process.platform === 'darwin' ? 'Cmd' : 'Win');
      if (e.altKey) parts.push('Alt');
      if (e.shiftKey) parts.push('Shift');
      parts.push(keyName.replace('Arrow', ''));

      emitRawHookEvent({
        kind: 'key',
        rawTimeMs: now,
        chordLabel: parts.join(' + '),
      });
    });

    uIOhook.start();
    uiohookInstance = uIOhook;
    return true;
  } catch (err) {
    console.warn('[EdSimz Recorder] uiohook-napi unavailable, using Win32 native probe fallback:', err);
    uiohookInstance = null;
    return false;
  }
}

function startTelemetryCapture(): {
  engine: 'uiohook+win32' | 'win32-probe' | 'electron-poller';
  startMainClockMs: number;
} {
  isTelemetryActive = true;

  if (powerSaveId === null) {
    powerSaveId = powerSaveBlocker.start('prevent-app-suspension');
  }

  const hasUiohook = initUiohookIfAvailable();

  if (process.platform === 'win32') {
    startWin32CursorSidecar(!hasUiohook);
  } else if (!hasUiohook && !fallbackPollTimer) {
    let lastX = -99999;
    let lastY = -99999;
    fallbackPollTimer = setInterval(() => {
      if (!isTelemetryActive) return;
      const pt = screen.getCursorScreenPoint();
      if (pt.x !== lastX || pt.y !== lastY) {
        lastX = pt.x;
        lastY = pt.y;
        emitRawHookEvent({
          kind: 'mouse',
          rawTimeMs: performance.now(),
          screenX: pt.x,
          screenY: pt.y,
          mouseType: 'move',
          cursor: 'default',
        });
      }
    }, 12);
  }

  const initialPt = screen.getCursorScreenPoint();
  const initialPhys =
    process.platform === 'win32' && typeof screen.dipToScreenPoint === 'function'
      ? screen.dipToScreenPoint(initialPt)
      : initialPt;
  const startMainClockMs = performance.now();
  setImmediate(() => {
    emitRawHookEvent({
      kind: 'mouse',
      rawTimeMs: performance.now(),
      screenX: initialPt.x,
      screenY: initialPt.y,
      physX: IS_WIN ? initialPhys.x : undefined,
      physY: IS_WIN ? initialPhys.y : undefined,
      mouseType: 'move',
      cursor: currentCursorShape,
    });
  });

  return {
    engine: hasUiohook
      ? 'uiohook+win32'
      : process.platform === 'win32'
        ? 'win32-probe'
        : 'electron-poller',
    startMainClockMs,
  };
}

function stopTelemetryCapture(): void {
  isTelemetryActive = false;
  stopWin32CursorSidecar();
  if (fallbackPollTimer) {
    clearInterval(fallbackPollTimer);
    fallbackPollTimer = null;
  }
  if (powerSaveId !== null && powerSaveBlocker.isStarted(powerSaveId)) {
    powerSaveBlocker.stop(powerSaveId);
    powerSaveId = null;
  }
}

function parseWindowHwnd(sourceId: string): number | null {
  const m = /^window:(\d+):/.exec(sourceId);
  return m ? Number(m[1]) : null;
}

/**
 * Instant (< 1 ms, zero main-thread block, zero child-process wait) Display source list
 * built directly from Electron C++ `screen.getAllDisplays()` so the Display grid renders on Frame 1!
 */
function listFastDisplaySources(): CaptureSourceInfo[] {
  const electronDisplays = screen.getAllDisplays();
  const primaryDisplay = screen.getPrimaryDisplay();

  const sorted = [...electronDisplays].sort((a, b) => {
    const aPrim = a.id === primaryDisplay.id ? 0 : 1;
    const bPrim = b.id === primaryDisplay.id ? 0 : 1;
    if (aPrim !== bPrim) return aPrim - bPrim;
    if (a.bounds.x !== b.bounds.x) return a.bounds.x - b.bounds.x;
    return a.bounds.y - b.bounds.y;
  });

  const cachedMons = cachedStartup?.monitors || [];
  let minPhysX = Number.POSITIVE_INFINITY;
  let minPhysY = Number.POSITIVE_INFINITY;
  let maxPhysX = Number.NEGATIVE_INFINITY;
  let maxPhysY = Number.NEGATIVE_INFINITY;

  let minDipX = Number.POSITIVE_INFINITY;
  let minDipY = Number.POSITIVE_INFINITY;
  let maxDipX = Number.NEGATIVE_INFINITY;
  let maxDipY = Number.NEGATIVE_INFINITY;

  const items: CaptureSourceInfo[] = sorted.map((d, idx) => {
    const phys = getElectronDisplayPhysicalRect(d);
    const isPrim = d.id === primaryDisplay.id;
    if (phys.x < minPhysX) minPhysX = phys.x;
    if (phys.y < minPhysY) minPhysY = phys.y;
    if (phys.x + phys.width > maxPhysX) maxPhysX = phys.x + phys.width;
    if (phys.y + phys.height > maxPhysY) maxPhysY = phys.y + phys.height;

    if (d.bounds.x < minDipX) minDipX = d.bounds.x;
    if (d.bounds.y < minDipY) minDipY = d.bounds.y;
    if (d.bounds.x + d.bounds.width > maxDipX) maxDipX = d.bounds.x + d.bounds.width;
    if (d.bounds.y + d.bounds.height > maxDipY) maxDipY = d.bounds.y + d.bounds.height;

    const cachedMatch =
      cachedMons.find(
        (m) => Math.abs(m.x - phys.x) < 120 && Math.abs(m.y - phys.y) < 120
      ) || cachedMons[idx];

    return {
      id: `win32-display:${idx}`,
      name: `${isPrim ? `Display ${idx + 1} • Primary` : `Display ${idx + 1}`} (${
        cachedMatch?.width || phys.width
      }×${cachedMatch?.height || phys.height})`,
      kind: 'screen',
      thumbnailDataUrl: cachedMatch?.thumbnailDataUrl || '',
      displayId: String(d.id),
      bounds: {
        x: d.bounds.x,
        y: d.bounds.y,
        width: d.bounds.width,
        height: d.bounds.height,
        scaleFactor: cachedMatch?.scaleFactor || d.scaleFactor || 1,
      },
      physicalBounds: cachedMatch
        ? {
            x: cachedMatch.x,
            y: cachedMatch.y,
            width: cachedMatch.width,
            height: cachedMatch.height,
          }
        : phys,
    };
  });

  if (IS_WIN && sorted.length > 1 && Number.isFinite(minPhysX) && maxPhysX > minPhysX) {
    const vb = cachedStartup?.virtualBounds || {
      x: minPhysX,
      y: minPhysY,
      width: maxPhysX - minPhysX,
      height: maxPhysY - minPhysY,
    };
    items.push({
      id: 'win32-display:all',
      name: `All Displays • Combined (${vb.width}×${vb.height})`,
      kind: 'screen',
      thumbnailDataUrl: cachedStartup?.panoramicThumbDataUrl || '',
      displayId: 'all',
      bounds: {
        x: Number.isFinite(minDipX) ? minDipX : 0,
        y: Number.isFinite(minDipY) ? minDipY : 0,
        width: Number.isFinite(maxDipX - minDipX) ? maxDipX - minDipX : vb.width,
        height: Number.isFinite(maxDipY - minDipY) ? maxDipY - minDipY : vb.height,
        scaleFactor: primaryDisplay.scaleFactor || 1,
      },
      physicalBounds: vb,
    });
  }

  return items;
}

/**
 * Multi-GPU safe Display & Window enumeration:
 * - When `includeWindows === false`, skips `desktopCapturer.getSources` completely (`0 ms` main-thread stall!)
 *   and populates live cursor-free display thumbnails from the precompiled native helper.
 * - When `includeWindows !== false`, enumerates Windows lazily with lightweight `320×180` thumbnails
 *   and `fetchWindowIcons: false` so startup never freezes.
 */
async function listCaptureSources(options?: {
  includeWindows?: boolean;
  forceRefresh?: boolean;
}): Promise<CaptureSourceInfo[]> {
  const includeWindows = options?.includeWindows !== false;
  const forceRefresh = Boolean(options?.forceRefresh);

  const rawCapturerSources = includeWindows
    ? await desktopCapturer
        .getSources({
          types: ['window'],
          thumbnailSize: { width: 320, height: 180 },
          fetchWindowIcons: false,
        })
        .catch(() => [])
    : [];

  const windowCapturerSources = rawCapturerSources.filter(
    (src) =>
      src.id.startsWith('window:') &&
      src.name !== 'EdSimz Recorder' &&
      !src.thumbnail.isEmpty()
  );

  const windowHwnds = windowCapturerSources
    .map((s) => parseWindowHwnd(s.id))
    .filter((id): id is number => id !== null && id > 0);

  const win32Info = await queryWin32MonitorsAndWindows(windowHwnds, true, forceRefresh);
  const electronDisplays = screen.getAllDisplays();
  const primaryDisplay = screen.getPrimaryDisplay();

  const displayItems: CaptureSourceInfo[] = [];

  if (win32Info.monitors.length > 0) {
    win32Info.monitors.forEach((mon, idx) => {
      const matchedElectronDisp = matchElectronDisplayForPhysicalRect(mon);
      const labelPrefix = mon.isPrimary
        ? `Display ${idx + 1} • Primary`
        : `Display ${idx + 1}`;

      displayItems.push({
        id: `win32-display:${idx}`,
        name: `${labelPrefix} (${mon.width}×${mon.height})`,
        kind: 'screen',
        thumbnailDataUrl: mon.thumbnailDataUrl || '',
        displayId: String(matchedElectronDisp.id),
        bounds: {
          x: matchedElectronDisp.bounds.x,
          y: matchedElectronDisp.bounds.y,
          width: matchedElectronDisp.bounds.width,
          height: matchedElectronDisp.bounds.height,
          scaleFactor: mon.scaleFactor || matchedElectronDisp.scaleFactor || 1,
        },
        physicalBounds: {
          x: mon.x,
          y: mon.y,
          width: mon.width,
          height: mon.height,
        },
      });
    });

    // When 2+ displays are connected, also offer a combined Panoramic All-Displays surface!
    if (win32Info.monitors.length > 1 && win32Info.virtualBounds) {
      const vb = win32Info.virtualBounds;
      let minDipX = Number.POSITIVE_INFINITY;
      let minDipY = Number.POSITIVE_INFINITY;
      let maxDipX = Number.NEGATIVE_INFINITY;
      let maxDipY = Number.NEGATIVE_INFINITY;
      for (const d of electronDisplays) {
        if (d.bounds.x < minDipX) minDipX = d.bounds.x;
        if (d.bounds.y < minDipY) minDipY = d.bounds.y;
        if (d.bounds.x + d.bounds.width > maxDipX) maxDipX = d.bounds.x + d.bounds.width;
        if (d.bounds.y + d.bounds.height > maxDipY) maxDipY = d.bounds.y + d.bounds.height;
      }

      displayItems.push({
        id: 'win32-display:all',
        name: `All Displays • Combined (${vb.width}×${vb.height})`,
        kind: 'screen',
        thumbnailDataUrl: win32Info.panoramicThumbDataUrl || displayItems[0]?.thumbnailDataUrl || '',
        displayId: 'all',
        bounds: {
          x: Number.isFinite(minDipX) ? minDipX : 0,
          y: Number.isFinite(minDipY) ? minDipY : 0,
          width: Number.isFinite(maxDipX - minDipX) ? maxDipX - minDipX : vb.width,
          height: Number.isFinite(maxDipY - minDipY) ? maxDipY - minDipY : vb.height,
          scaleFactor: primaryDisplay.scaleFactor || 1,
        },
        physicalBounds: {
          x: vb.x,
          y: vb.y,
          width: vb.width,
          height: vb.height,
        },
      });
    }
  } else {
    displayItems.push(...listFastDisplaySources());

    // macOS / Linux: attach live display thumbnails from Chromium desktopCapturer (cheap, screens only)
    if (!IS_WIN && displayItems.length > 0) {
      const screenSources = await desktopCapturer
        .getSources({ types: ['screen'], thumbnailSize: { width: 384, height: 216 } })
        .catch(() => []);
      const sorted = getSortedElectronDisplays();
      displayItems.forEach((item, idx) => {
        if (item.displayId === 'all') return;
        const disp = sorted[idx];
        const src =
          (disp && screenSources.find((s) => String(s.display_id) === String(disp.id))) ||
          (screenSources.length === sorted.length ? screenSources[idx] : undefined);
        if (src && !src.thumbnail.isEmpty()) {
          item.thumbnailDataUrl = src.thumbnail.toDataURL();
        }
      });
      const allItem = displayItems.find((i) => i.displayId === 'all');
      if (allItem && !allItem.thumbnailDataUrl) {
        allItem.thumbnailDataUrl = displayItems[0]?.thumbnailDataUrl || '';
      }
    }
  }

  if (!includeWindows) {
    return displayItems;
  }

  const windowItems: CaptureSourceInfo[] = windowCapturerSources.map((src) => {
    const hwnd = parseWindowHwnd(src.id);
    const physWin = hwnd ? win32Info.windowRects.get(hwnd) : undefined;
    const fallbackPhys = getElectronDisplayPhysicalRect(primaryDisplay);
    const physicalBounds = physWin || fallbackPhys;

    const matchedDisp = matchElectronDisplayForPhysicalRect(physicalBounds);
    const sf = matchedDisp.scaleFactor || 1;
    let dipBounds = {
      x: matchedDisp.bounds.x,
      y: matchedDisp.bounds.y,
      width: matchedDisp.bounds.width,
      height: matchedDisp.bounds.height,
      scaleFactor: sf,
    };

    if (physWin) {
      const tlDip = screen.screenToDipPoint({ x: physWin.x, y: physWin.y });
      const brDip = screen.screenToDipPoint({
        x: physWin.x + physWin.width,
        y: physWin.y + physWin.height,
      });
      dipBounds = {
        x: tlDip.x,
        y: tlDip.y,
        width: Math.max(64, brDip.x - tlDip.x),
        height: Math.max(64, brDip.y - tlDip.y),
        scaleFactor: sf,
      };
    }

    return {
      id: src.id,
      name: src.name,
      kind: 'window',
      thumbnailDataUrl: src.thumbnail.toDataURL(),
      appIconDataUrl: src.appIcon && !src.appIcon.isEmpty() ? src.appIcon.toDataURL() : undefined,
      displayId: String(matchedDisp.id),
      bounds: dipBounds,
      physicalBounds,
    };
  });

  return [...displayItems, ...windowItems];
}

/* ==================== MULTI-MONITOR INTERACTIVE REGION SNIPPER STATE ==================== */

interface SnipMonitorFrame {
  dataUrl: string;
  scaleFactor: number;
  displayLabel: string;
  totalDisplays: number;
  physX: number;
  physY: number;
  physicalWidth: number;
  physicalHeight: number;
  virtualBounds: { x: number; y: number; width: number; height: number };
}

const pendingSnipFramesByIdx = new Map<number, SnipMonitorFrame>();
let pendingPanoramicFrame: {
  dataUrl: string;
  physX: number;
  physY: number;
  physW: number;
  physH: number;
} | null = null;

/* ==================== PERSISTENT CUSTOMIZABLE GLOBAL SHORTCUTS ==================== */

let configuredGlobalShortcuts: Record<ShortcutActionId, string> = { ...DEFAULT_SHORTCUTS };
let shortcutsSuspended = false;

function getShortcutsConfigFilePath(): string {
  return path.join(app.getPath('userData'), 'shortcuts.json');
}

function loadPersistedGlobalShortcuts(): void {
  try {
    const file = getShortcutsConfigFilePath();
    if (!fs.existsSync(file)) return;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<
      Record<ShortcutActionId, string>
    >;
    for (const id of GLOBAL_SHORTCUT_IDS) {
      if (typeof parsed[id] === 'string') {
        configuredGlobalShortcuts[id] = parsed[id]!;
      }
    }
  } catch {}
}

function savePersistedGlobalShortcuts(): void {
  try {
    fs.writeFileSync(
      getShortcutsConfigFilePath(),
      JSON.stringify(configuredGlobalShortcuts, null, 2),
      'utf8'
    );
  } catch {}
}

function applyConfiguredGlobalShortcuts(): ShortcutActionId[] {
  try {
    globalShortcut.unregisterAll();
  } catch {}

  if (shortcutsSuspended) return [];

  const failed: ShortcutActionId[] = [];
  for (const actionId of GLOBAL_SHORTCUT_IDS) {
    const rawAccel = (configuredGlobalShortcuts[actionId] || '').trim();
    if (!rawAccel) continue;
    const electronAccel = rawAccel.replace(/\bCtrl\b/gi, 'CommandOrControl');
    try {
      const ok = globalShortcut.register(electronAccel, () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        mainWindow.webContents.send('shortcuts:triggered', actionId);
      });
      if (!ok) {
        failed.push(actionId);
      }
    } catch {
      failed.push(actionId);
    }
  }
  return failed;
}
let pendingSnipResolver:
  | ((res: {
      ok: boolean;
      canceled?: boolean;
      dataUrl?: string;
      width?: number;
      height?: number;
      sourceName?: string;
    }) => void)
  | null = null;

/* ==================== WIN32 WASAPI SYSTEM AUDIO ENDPOINTS & LOOPBACK WAV RECORDER ==================== */

async function listWasapiSystemAudioSources(
  forceRefresh = false
): Promise<SystemAudioSourceInfo[]> {
  if (process.platform !== 'win32') return [];

  if (!forceRefresh) {
    if (
      cachedStartup &&
      cachedStartup.audioSources.length > 0 &&
      Date.now() - cachedStartup.timestampMs < 15_000
    ) {
      return cachedStartup.audioSources;
    }
    if (startupCachePromise) {
      const warmed = await startupCachePromise;
      if (warmed && warmed.audioSources.length > 0) {
        return warmed.audioSources;
      }
    }
  }

  const helperExe = resolveNativeHelperPath();
  if (!fs.existsSync(helperExe)) return [];

  return new Promise((resolve) => {
    execFile(
      helperExe,
      ['audio-list'],
      { windowsHide: true, timeout: 4000 },
      (err, stdout) => {
        if (err || !stdout) {
          resolve([]);
          return;
        }
        const parsed = parseNativeHelperStdout(stdout);
        if (cachedStartup && parsed.audioSources.length > 0) {
          cachedStartup.audioSources = parsed.audioSources;
        }
        resolve(parsed.audioSources);
      }
    );
  });
}

interface ActiveWasapiSession {
  proc: ChildProcessWithoutNullStreams;
  wavPath: string;
  peaks: number[];
  donePromise: Promise<void>;
}

let activeWasapiSession: ActiveWasapiSession | null = null;

function abortWasapiLoopbackSession(): void {
  const sess = activeWasapiSession;
  activeWasapiSession = null;
  if (!sess) return;
  try {
    sess.proc.kill();
  } catch {}
  fs.promises.rm(sess.wavPath, { force: true }).catch(() => {});
}

async function startWasapiLoopbackSession(
  deviceId: string
): Promise<{ ok: boolean; error?: string }> {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'WASAPI loopback is only available on Windows' };
  }
  abortWasapiLoopbackSession();

  try {
    const helperExe = resolveNativeHelperPath();
    if (!fs.existsSync(helperExe)) {
      return { ok: false, error: 'Native helper binary missing' };
    }
    const wavPath = path.join(
      os.tmpdir(),
      `edsimz-sysaudio-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.wav`
    );

    const proc = spawn(helperExe, ['audio-record', deviceId || 'default', wavPath], {
      windowsHide: true,
    });

    const peaks: number[] = [];
    let buffer = '';
    let readySettled = false;
    let stderrLog = '';

    let resolveDone!: () => void;
    const donePromise = new Promise<void>((res) => {
      resolveDone = res;
    });

    const readyPromise = new Promise<{ ok: boolean; error?: string }>((resolveReady) => {
      const startTimer = setTimeout(() => {
        if (!readySettled) {
          readySettled = true;
          resolveReady({ ok: false, error: 'WASAPI loopback start timed out' });
        }
      }, 4000);

      proc.stdout.on('data', (chunk: Buffer) => {
        buffer += chunk.toString('utf8');
        let nl: number;
        while ((nl = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          if (line.startsWith('READY|') && !readySettled) {
            readySettled = true;
            clearTimeout(startTimer);
            resolveReady({ ok: true });
          } else if (line.startsWith('PEAK|')) {
            const val = Number(line.slice(5));
            if (Number.isFinite(val)) {
              peaks.push(Math.min(1, Math.max(0, val)));
            }
          } else if (line === 'DONE') {
            resolveDone();
          }
        }
      });

      proc.stderr.on('data', (chunk: Buffer) => {
        if (stderrLog.length < 2000) stderrLog += chunk.toString('utf8');
      });

      proc.on('close', () => {
        resolveDone();
        if (!readySettled) {
          readySettled = true;
          clearTimeout(startTimer);
          resolveReady({
            ok: false,
            error: stderrLog.trim() || 'WASAPI loopback exited before ready',
          });
        }
      });

      proc.on('error', (err) => {
        resolveDone();
        if (!readySettled) {
          readySettled = true;
          clearTimeout(startTimer);
          resolveReady({ ok: false, error: err.message });
        }
      });
    });

    const startRes = await readyPromise;
    if (!startRes.ok) {
      try {
        proc.kill();
      } catch {}
      await fs.promises.rm(wavPath, { force: true }).catch(() => {});
      return startRes;
    }

    activeWasapiSession = {
      proc,
      wavPath,
      peaks,
      donePromise,
    };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function stopWasapiLoopbackSession(): Promise<{
  ok: boolean;
  bytes?: Uint8Array;
  mimeType?: string;
  peaks?: number[];
  error?: string;
}> {
  const sess = activeWasapiSession;
  activeWasapiSession = null;
  if (!sess) {
    return { ok: false, error: 'No active WASAPI loopback session' };
  }

  try {
    try {
      sess.proc.stdin.write('STOP\n');
      sess.proc.stdin.end();
    } catch {}

    await Promise.race([
      sess.donePromise,
      new Promise<void>((resolve) =>
        setTimeout(() => {
          try {
            sess.proc.kill();
          } catch {}
          resolve();
        }, 3500)
      ),
    ]);

    if (!fs.existsSync(sess.wavPath)) {
      return { ok: false, error: 'WASAPI loopback output file missing' };
    }
    const buf = await fs.promises.readFile(sess.wavPath);
    if (buf.length <= 44) {
      return { ok: false, error: 'WASAPI loopback recorded zero frames' };
    }
    return {
      ok: true,
      bytes: new Uint8Array(buf),
      mimeType: 'audio/wav',
      peaks: sess.peaks,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    await fs.promises.rm(sess.wavPath, { force: true }).catch(() => {});
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('sources:listFast', () => {
    return listFastDisplaySources();
  });

  ipcMain.handle(
    'sources:list',
    async (
      _event,
      options?: {
        includeWindows?: boolean;
        forceRefresh?: boolean;
      }
    ) => {
      return listCaptureSources(options);
    }
  );

  ipcMain.handle('sources:select', (_event, sourceId: string) => {
    selectedCaptureSourceId = sourceId;
    return { ok: true };
  });

  ipcMain.handle('clock:now', () => performance.now());

  ipcMain.handle('telemetry:start', () => {
    return startTelemetryCapture();
  });

  ipcMain.handle('telemetry:stop', () => {
    stopTelemetryCapture();
    return { ok: true };
  });

  /* ---- Selectable Win32 WASAPI System Audio Endpoints & Loopback WAV Capture ---- */
  ipcMain.handle('audio:listSystemSources', async (_event, forceRefresh?: boolean) => {
    return listWasapiSystemAudioSources(Boolean(forceRefresh));
  });

  ipcMain.handle('audio:startSystemLoopback', async (_event, deviceId: string) => {
    return startWasapiLoopbackSession(deviceId || 'default');
  });

  ipcMain.handle('audio:pauseSystemLoopback', () => {
    if (!activeWasapiSession) return { ok: false };
    try {
      activeWasapiSession.proc.stdin.write('PAUSE\n');
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle('audio:resumeSystemLoopback', () => {
    if (!activeWasapiSession) return { ok: false };
    try {
      activeWasapiSession.proc.stdin.write('RESUME\n');
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle('audio:stopSystemLoopback', async () => {
    return stopWasapiLoopbackSession();
  });

  /* ---- Native Cursor-Free FFmpeg Video Capture (`-f gdigrab -draw_mouse 0`) ---- */
  ipcMain.handle(
    'capture:startNativeVideo',
    async (
      _event,
      payload: {
        sourceId: string;
        fps: 30 | 60;
        dipBounds: { x: number; y: number; width: number; height: number; scaleFactor: number };
        physicalBounds?: { x: number; y: number; width: number; height: number };
      }
    ) => {
      const ffmpegPath = await resolveFfmpegPath();
      if (!ffmpegPath) {
        return { ok: false, reason: 'FFmpeg not found on system; falling back to Chromium capture' };
      }

      if (nativeVideoSession) {
        await stopActiveFfmpegSegment(nativeVideoSession).catch(() => {});
        nativeVideoSession = null;
      }

      const sf = payload.dipBounds.scaleFactor || 1;
      let rawPhys = payload.physicalBounds || {
        x: Math.round(payload.dipBounds.x * sf),
        y: Math.round(payload.dipBounds.y * sf),
        width: Math.round(payload.dipBounds.width * sf),
        height: Math.round(payload.dipBounds.height * sf),
      };

      const hwnd = parseWindowHwnd(payload.sourceId);
      const win32Check = await queryWin32MonitorsAndWindows(hwnd ? [hwnd] : [], false);
      if (hwnd) {
        const fresh = win32Check.windowRects.get(hwnd);
        if (fresh) rawPhys = fresh;
      } else if (payload.sourceId === 'win32-display:all' && win32Check.virtualBounds) {
        rawPhys = win32Check.virtualBounds;
      } else if (payload.sourceId.startsWith('win32-display:')) {
        const mIdx = Number(payload.sourceId.split(':')[1]);
        if (Number.isFinite(mIdx) && win32Check.monitors[mIdx]) {
          const m = win32Check.monitors[mIdx];
          rawPhys = { x: m.x, y: m.y, width: m.width, height: m.height };
        }
      }

      const desk = win32Check.virtualBounds
        ? {
            minX: win32Check.virtualBounds.x,
            minY: win32Check.virtualBounds.y,
            maxX: win32Check.virtualBounds.x + win32Check.virtualBounds.width,
            maxY: win32Check.virtualBounds.y + win32Check.virtualBounds.height,
          }
        : computeVirtualPhysicalDesktopBounds([rawPhys]);

      const clampedX = Math.max(desk.minX, Math.min(desk.maxX - 64, rawPhys.x));
      const clampedY = Math.max(desk.minY, Math.min(desk.maxY - 64, rawPhys.y));
      let clampedW = Math.min(rawPhys.width, desk.maxX - clampedX);
      let clampedH = Math.min(rawPhys.height, desk.maxY - clampedY);
      clampedW = Math.max(64, clampedW - (clampedW % 2));
      clampedH = Math.max(64, clampedH - (clampedH % 2));

      const tlDip = screen.screenToDipPoint({ x: clampedX, y: clampedY });
      const brDip = screen.screenToDipPoint({ x: clampedX + clampedW, y: clampedY + clampedH });
      const effectiveDipBounds = {
        x: tlDip.x,
        y: tlDip.y,
        width: Math.max(32, brDip.x - tlDip.x),
        height: Math.max(32, brDip.y - tlDip.y),
        scaleFactor: sf,
      };
      const effectivePhysicalBounds = {
        x: clampedX,
        y: clampedY,
        width: clampedW,
        height: clampedH,
      };

      const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'edsimz-rec-'));
      const sess: NativeFfmpegSession = {
        ffmpegPath,
        tempDir,
        fps: payload.fps,
        physX: clampedX,
        physY: clampedY,
        physW: clampedW,
        physH: clampedH,
        segments: [],
        activeProc: null,
        activeExitPromise: null,
      };

      try {
        const { startedAtMs } = await spawnFfmpegSegment(sess);
        nativeVideoSession = sess;
        const finalTlDip = screen.screenToDipPoint({ x: sess.physX, y: sess.physY });
        const finalBrDip = screen.screenToDipPoint({
          x: sess.physX + sess.physW,
          y: sess.physY + sess.physH,
        });
        return {
          ok: true,
          firstFrameMainClockMs: startedAtMs,
          physicalWidth: sess.physW,
          physicalHeight: sess.physH,
          physicalBounds: {
            x: sess.physX,
            y: sess.physY,
            width: sess.physW,
            height: sess.physH,
          },
          dipBounds: {
            x: finalTlDip.x,
            y: finalTlDip.y,
            width: Math.max(32, finalBrDip.x - finalTlDip.x),
            height: Math.max(32, finalBrDip.y - finalTlDip.y),
            scaleFactor: sf,
          },
        };
      } catch (err) {
        await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
        return {
          ok: false,
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    }
  );

  ipcMain.handle('capture:pauseNativeVideo', async () => {
    if (!nativeVideoSession) return { ok: false };
    await stopActiveFfmpegSegment(nativeVideoSession);
    return { ok: true };
  });

  ipcMain.handle('capture:resumeNativeVideo', async () => {
    if (!nativeVideoSession) return { ok: false };
    await spawnFfmpegSegment(nativeVideoSession);
    return { ok: true };
  });

  ipcMain.handle('capture:stopNativeVideo', async () => {
    const sess = nativeVideoSession;
    nativeVideoSession = null;
    if (!sess) return { ok: false, error: 'No native video session active' };

    try {
      await stopActiveFfmpegSegment(sess);

      const validSegments = sess.segments.filter(
        (p) => fs.existsSync(p) && fs.statSync(p).size > 256
      );
      if (validSegments.length === 0) {
        return { ok: false, error: 'No video frames were written by native capture' };
      }

      let finalMp4Path = validSegments[0];
      if (validSegments.length > 1) {
        const listPath = path.join(sess.tempDir, 'concat.txt');
        const listBody = validSegments
          .map((seg) => `file '${seg.replace(/'/g, "'\\''")}'`)
          .join('\n');
        await fs.promises.writeFile(listPath, listBody, 'utf8');
        const mergedPath = path.join(sess.tempDir, 'merged.mp4');

        await new Promise<void>((resolve, reject) => {
          execFile(
            sess.ffmpegPath,
            [
              '-y',
              '-hide_banner',
              '-loglevel',
              'error',
              '-f',
              'concat',
              '-safe',
              '0',
              '-i',
              listPath,
              '-c',
              'copy',
              '-movflags',
              '+faststart',
              mergedPath,
            ],
            { windowsHide: true, timeout: 15_000 },
            (err) => {
              if (err || !fs.existsSync(mergedPath)) reject(err || new Error('Concat failed'));
              else resolve();
            }
          );
        });
        finalMp4Path = mergedPath;
      }

      const buf = await fs.promises.readFile(finalMp4Path);
      return {
        ok: true,
        bytes: new Uint8Array(buf),
        mimeType: 'video/mp4',
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      await fs.promises.rm(sess.tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  /* ---- Native High-DPI Cursor-Free Screenshots & Multi-Monitor Freeze-Frame Region Snip ---- */
  ipcMain.handle(
    'screenshot:captureSource',
    async (_event, payload: { sourceId: string; hideWindow?: boolean }) => {
      const shouldHide = payload.hideWindow !== false && mainWindow && mainWindow.isVisible();
      if (shouldHide && mainWindow) {
        mainWindow.hide();
        await new Promise((r) => setTimeout(r, 180));
      }

      try {
        if (!IS_WIN) {
          const portable = await capturePortableSourceScreenshot(payload.sourceId);
          if (portable) {
            return { ok: true, ...portable, sourceName: 'Screenshot' };
          }
          return { ok: false, error: 'Screenshot capture failed (check Screen Recording permission)' };
        }

        const sources = await listCaptureSources({
          includeWindows: payload.sourceId.startsWith('window:'),
        });
        const chosen =
          sources.find((s) => s.id === payload.sourceId) ||
          sources.find((s) => s.kind === 'screen') ||
          sources[0];

        if (!chosen) {
          return { ok: false, error: 'No display or window found to capture' };
        }

        const phys = chosen.physicalBounds || {
          x: Math.round(chosen.bounds.x * (chosen.bounds.scaleFactor || 1)),
          y: Math.round(chosen.bounds.y * (chosen.bounds.scaleFactor || 1)),
          width: Math.round(chosen.bounds.width * (chosen.bounds.scaleFactor || 1)),
          height: Math.round(chosen.bounds.height * (chosen.bounds.scaleFactor || 1)),
        };

        const nativeShot = await capturePhysicalRectCursorFreePng(phys);
        if (nativeShot) {
          const pngBuf = await fs.promises.readFile(nativeShot.pngPath);
          await fs.promises.rm(nativeShot.pngPath, { force: true }).catch(() => {});
          const dataUrl = `data:image/png;base64,${pngBuf.toString('base64')}`;
          return {
            ok: true,
            dataUrl,
            width: nativeShot.width,
            height: nativeShot.height,
            sourceName: chosen.name,
          };
        }

        if (chosen.thumbnailDataUrl) {
          return {
            ok: true,
            dataUrl: chosen.thumbnailDataUrl,
            width: phys.width,
            height: phys.height,
            sourceName: chosen.name,
          };
        }

        return { ok: false, error: 'Screenshot capture failed' };
      } finally {
        if (shouldHide && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    }
  );

  /* ---- Customizable Global Shortcuts ---- */
  ipcMain.handle(
    'shortcuts:updateGlobal',
    (_event, bindings: Partial<Record<ShortcutActionId, string>>) => {
      for (const id of GLOBAL_SHORTCUT_IDS) {
        if (typeof bindings[id] === 'string') {
          configuredGlobalShortcuts[id] = bindings[id]!;
        }
      }
      savePersistedGlobalShortcuts();
      const failed = applyConfiguredGlobalShortcuts();
      return { ok: failed.length === 0, failed };
    }
  );

  ipcMain.handle('shortcuts:setSuspended', (_event, suspended: boolean) => {
    shortcutsSuspended = Boolean(suspended);
    applyConfiguredGlobalShortcuts();
    return { ok: true };
  });

  ipcMain.handle('screenshot:captureFullAllScreens', async () => {
    const wasVisible = Boolean(mainWindow && mainWindow.isVisible() && !mainWindow.isMinimized());
    if (wasVisible && mainWindow) {
      mainWindow.hide();
      await new Promise((r) => setTimeout(r, 175));
    }

    try {
      const freezeBundle = await captureAllMonitorsFreezeFrames();
      let tempDirToClean: string | null = null;
      if (freezeBundle.monitors[0]) {
        tempDirToClean = path.dirname(freezeBundle.monitors[0].pngPath);
      }

      if (freezeBundle.panoramic && fs.existsSync(freezeBundle.panoramic.pngPath)) {
        const pngBuf = await fs.promises.readFile(freezeBundle.panoramic.pngPath);
        if (tempDirToClean) {
          await fs.promises.rm(tempDirToClean, { recursive: true, force: true }).catch(() => {});
        }
        return {
          ok: true,
          dataUrl: `data:image/png;base64,${pngBuf.toString('base64')}`,
          width: freezeBundle.panoramic.physW,
          height: freezeBundle.panoramic.physH,
          sourceName:
            freezeBundle.monitors.length > 1
              ? `Full All Screens (${freezeBundle.panoramic.physW}×${freezeBundle.panoramic.physH})`
              : `Full Screen (${freezeBundle.panoramic.physW}×${freezeBundle.panoramic.physH})`,
        };
      }

      if (tempDirToClean) {
        await fs.promises.rm(tempDirToClean, { recursive: true, force: true }).catch(() => {});
      }
      return { ok: false, error: 'Full screen capture failed' };
    } finally {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    }
  });

  ipcMain.handle('screenshot:captureRegion', async () => {
    if (snipWindows.length > 0) {
      snipWindows[0]?.focus();
      return { ok: false, canceled: true };
    }

    const wasVisible = Boolean(mainWindow && mainWindow.isVisible() && !mainWindow.isMinimized());
    if (wasVisible && mainWindow) {
      mainWindow.hide();
      await new Promise((r) => setTimeout(r, 175));
    }

    const freezeBundle = await captureAllMonitorsFreezeFrames();
    const capturedMonitors = freezeBundle.monitors;
    if (capturedMonitors.length === 0) {
      if (wasVisible && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
      }
      return { ok: false, error: 'Could not capture display freeze-frames for region selection' };
    }

    pendingSnipFramesByIdx.clear();
    pendingPanoramicFrame = null;
    let tempDirToClean: string | null = null;

    let vMinX = Number.POSITIVE_INFINITY;
    let vMinY = Number.POSITIVE_INFINITY;
    let vMaxX = Number.NEGATIVE_INFINITY;
    let vMaxY = Number.NEGATIVE_INFINITY;
    for (const m of capturedMonitors) {
      if (m.physX < vMinX) vMinX = m.physX;
      if (m.physY < vMinY) vMinY = m.physY;
      if (m.physX + m.physW > vMaxX) vMaxX = m.physX + m.physW;
      if (m.physY + m.physH > vMaxY) vMaxY = m.physY + m.physH;
    }
    const virtualBounds = freezeBundle.panoramic
      ? {
          x: freezeBundle.panoramic.physX,
          y: freezeBundle.panoramic.physY,
          width: freezeBundle.panoramic.physW,
          height: freezeBundle.panoramic.physH,
        }
      : {
          x: vMinX,
          y: vMinY,
          width: Math.max(64, vMaxX - vMinX),
          height: Math.max(64, vMaxY - vMinY),
        };

    if (freezeBundle.panoramic && fs.existsSync(freezeBundle.panoramic.pngPath)) {
      const panoBuf = await fs.promises.readFile(freezeBundle.panoramic.pngPath);
      pendingPanoramicFrame = {
        dataUrl: `data:image/png;base64,${panoBuf.toString('base64')}`,
        physX: freezeBundle.panoramic.physX,
        physY: freezeBundle.panoramic.physY,
        physW: freezeBundle.panoramic.physW,
        physH: freezeBundle.panoramic.physH,
      };
    }

    const overlayTargets: Array<{ idx: number; dipBounds: Electron.Rectangle }> = [];
    for (let i = 0; i < capturedMonitors.length; i++) {
      const m = capturedMonitors[i];
      tempDirToClean = path.dirname(m.pngPath);
      const pngBuf = await fs.promises.readFile(m.pngPath);
      const dataUrl = `data:image/png;base64,${pngBuf.toString('base64')}`;
      const matchedDisp =
        (m.electronDisplayId !== undefined
          ? screen.getAllDisplays().find((d) => d.id === m.electronDisplayId)
          : undefined) ||
        matchElectronDisplayForPhysicalRect({
          x: m.physX,
          y: m.physY,
          width: m.physW,
          height: m.physH,
        });

      pendingSnipFramesByIdx.set(i, {
        dataUrl,
        scaleFactor: m.scaleFactor || matchedDisp.scaleFactor || 1,
        displayLabel: `${m.isPrimary ? `Display ${i + 1} (Primary)` : `Display ${i + 1}`} • ${m.physW}×${m.physH}`,
        totalDisplays: capturedMonitors.length,
        physX: m.physX,
        physY: m.physY,
        physicalWidth: m.physW,
        physicalHeight: m.physH,
        virtualBounds,
      });

      overlayTargets.push({
        idx: i,
        dipBounds: matchedDisp.bounds,
      });
    }

    if (tempDirToClean) {
      await fs.promises.rm(tempDirToClean, { recursive: true, force: true }).catch(() => {});
    }

    return new Promise((resolve) => {
      pendingSnipResolver = (result) => {
        pendingSnipFramesByIdx.clear();
        pendingPanoramicFrame = null;
        closeAllSnipWindows();
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
        resolve(result);
      };

      // Spawn a synchronized borderless freeze-frame snip overlay on EVERY connected display!
      // Keep `fullscreen: false` + `enableLargerThanScreen: true` + explicit `setBounds`
      // so Windows never snaps secondary-monitor windows back onto the primary monitor!
      for (const target of overlayTargets) {
        const b = target.dipBounds;
        const win = new BrowserWindow({
          x: b.x,
          y: b.y,
          width: b.width,
          height: b.height,
          frame: false,
          fullscreen: false,
          enableLargerThanScreen: true,
          alwaysOnTop: true,
          skipTaskbar: true,
          resizable: false,
          movable: false,
          hasShadow: false,
          show: false,
          backgroundColor: '#000000',
          webPreferences: {
            preload: getPreloadPath(),
            contextIsolation: true,
            nodeIntegration: false,
          },
        });

        snipWindows.push(win);
        win.setBounds(b);
        win.setAlwaysOnTop(true, 'screen-saver');
        loadRoute(win, `/snip/${target.idx}`);

        let shown = false;
        const revealOnTargetMonitor = () => {
          if (shown || win.isDestroyed()) return;
          shown = true;
          win.setBounds(b);
          win.show();
          win.setBounds(b);
          win.setAlwaysOnTop(true, 'screen-saver');
        };

        win.webContents.once('did-finish-load', revealOnTargetMonitor);
        setTimeout(revealOnTargetMonitor, 260);

        win.on('closed', () => {
          snipWindows = snipWindows.filter((w) => w !== win);
          if (snipWindows.length === 0 && pendingSnipResolver) {
            const r = pendingSnipResolver;
            pendingSnipResolver = null;
            r({ ok: false, canceled: true });
          }
        });
      }
    });
  });

  ipcMain.handle('screenshot:getSnipFreezeFrame', (_event, displayIdx?: number) => {
    const idx = typeof displayIdx === 'number' && Number.isFinite(displayIdx) ? displayIdx : 0;
    return pendingSnipFramesByIdx.get(idx) || pendingSnipFramesByIdx.get(0) || null;
  });

  ipcMain.on(
    'screenshot:syncSnipSelection',
    (_event, sel: { active: boolean; x1: number; y1: number; x2: number; y2: number }) => {
      for (const w of snipWindows) {
        if (w && !w.isDestroyed()) {
          w.webContents.send('screenshot:snipSelectionState', sel);
        }
      }
    }
  );

  ipcMain.on(
    'screenshot:completeRegionSnip',
    (
      _event,
      rect: {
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
      }
    ) => {
      const resolver = pendingSnipResolver;
      pendingSnipResolver = null;
      if (!resolver) return;

      if (rect.canceled) {
        resolver({ ok: false, canceled: true });
        return;
      }

      // 1. 1-click Full Screen (All Screens) from the Snipping Tool floating menu
      if (rect.mode === 'full-all') {
        if (pendingPanoramicFrame) {
          resolver({
            ok: true,
            dataUrl: pendingPanoramicFrame.dataUrl,
            width: pendingPanoramicFrame.physW,
            height: pendingPanoramicFrame.physH,
            sourceName:
              pendingSnipFramesByIdx.size > 1
                ? `Full All Screens (${pendingPanoramicFrame.physW}×${pendingPanoramicFrame.physH})`
                : `Full Screen (${pendingPanoramicFrame.physW}×${pendingPanoramicFrame.physH})`,
          });
          return;
        }
        const first = pendingSnipFramesByIdx.get(0);
        if (first) {
          resolver({
            ok: true,
            dataUrl: first.dataUrl,
            width: first.physicalWidth,
            height: first.physicalHeight,
            sourceName: `Full Screen (${first.physicalWidth}×${first.physicalHeight})`,
          });
          return;
        }
      }

      const idx =
        typeof rect.displayIdx === 'number' && Number.isFinite(rect.displayIdx)
          ? rect.displayIdx
          : 0;
      const freeze = pendingSnipFramesByIdx.get(idx) || pendingSnipFramesByIdx.get(0);

      // 2. 1-click Full Display capture for a specific screen
      if (rect.mode === 'full-display' && freeze) {
        resolver({
          ok: true,
          dataUrl: freeze.dataUrl,
          width: freeze.physicalWidth,
          height: freeze.physicalHeight,
          sourceName: `Display ${idx + 1} (${freeze.physicalWidth}×${freeze.physicalHeight})`,
        });
        return;
      }

      // 3. Cross-screen / multi-monitor global physical region selection cropped from panoramic frame
      if (rect.globalPhysRect && pendingPanoramicFrame) {
        const gr = rect.globalPhysRect;
        if (gr.width >= 8 && gr.height >= 8) {
          try {
            const panoImg = nativeImage.createFromDataURL(pendingPanoramicFrame.dataUrl);
            const sz = panoImg.getSize();
            const relX = gr.x - pendingPanoramicFrame.physX;
            const relY = gr.y - pendingPanoramicFrame.physY;
            const cx = Math.max(0, Math.min(sz.width - 4, Math.round(relX)));
            const cy = Math.max(0, Math.min(sz.height - 4, Math.round(relY)));
            const cw = Math.max(4, Math.min(sz.width - cx, Math.round(gr.width)));
            const ch = Math.max(4, Math.min(sz.height - cy, Math.round(gr.height)));
            const cropped = panoImg.crop({ x: cx, y: cy, width: cw, height: ch });
            resolver({
              ok: true,
              dataUrl: cropped.toDataURL(),
              width: cw,
              height: ch,
              sourceName: `Snip (${cw}×${ch})`,
            });
            return;
          } catch {}
        }
      }

      if (!freeze || !rect.width || !rect.height) {
        resolver({ ok: false, canceled: true });
        return;
      }

      try {
        const img = nativeImage.createFromDataURL(freeze.dataUrl);
        const sz = img.getSize();

        const scaleX =
          rect.viewportWidth && rect.viewportWidth > 0
            ? sz.width / rect.viewportWidth
            : freeze.scaleFactor || 1;
        const scaleY =
          rect.viewportHeight && rect.viewportHeight > 0
            ? sz.height / rect.viewportHeight
            : freeze.scaleFactor || 1;

        const cx = Math.max(0, Math.min(sz.width - 4, Math.round((rect.x || 0) * scaleX)));
        const cy = Math.max(0, Math.min(sz.height - 4, Math.round((rect.y || 0) * scaleY)));
        const cw = Math.max(4, Math.min(sz.width - cx, Math.round(rect.width * scaleX)));
        const ch = Math.max(4, Math.min(sz.height - cy, Math.round(rect.height * scaleY)));

        const cropped = img.crop({ x: cx, y: cy, width: cw, height: ch });
        resolver({
          ok: true,
          dataUrl: cropped.toDataURL(),
          width: cw,
          height: ch,
          sourceName: `Snip (${cw}×${ch})`,
        });
      } catch {
        resolver({ ok: false, canceled: true });
      }
    }
  );

  /* ---- System Clipboard Image Read / Write ---- */
  ipcMain.handle('clipboard:writePng', (_event, bytes: Uint8Array) => {
    const img = nativeImage.createFromBuffer(Buffer.from(bytes));
    clipboard.writeImage(img);
    return { ok: !img.isEmpty() };
  });

  ipcMain.handle('clipboard:readImage', () => {
    const img = clipboard.readImage();
    if (img.isEmpty()) {
      return { hasImage: false };
    }
    const sz = img.getSize();
    return {
      hasImage: true,
      dataUrl: img.toDataURL(),
      width: sz.width,
      height: sz.height,
    };
  });

  /* ---- Recording Window & HUD Controls ---- */
  ipcMain.handle('window:minimizeForRecording', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
    const hud = ensureHudWindow();
    hud.showInactive();
    return { ok: true };
  });

  ipcMain.handle('window:restoreAfterRecording', () => {
    destroyHudWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
    return { ok: true };
  });

  ipcMain.on('hud:updateState', (_event, payload: HudStatePayload) => {
    latestHudState = payload;
    if (hudWindow && !hudWindow.isDestroyed()) {
      hudWindow.webContents.send('hud:state', payload);
    }
  });

  ipcMain.on('hud:action', (_event, action: 'stop' | 'toggle-pause' | 'expand') => {
    if (action === 'expand') {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
      return;
    }
    mainWindow?.webContents.send('recorder:command', action);
  });

  ipcMain.handle(
    'export:saveBuffer',
    async (
      _event,
      payload: {
        suggestedName: string;
        format: 'mp4' | 'webm' | 'json' | 'png' | 'webp' | 'jpg';
        bytes: Uint8Array;
      }
    ) => {
      if (!mainWindow) return { canceled: true };
      const filterMap: Record<
        typeof payload.format,
        Array<{ name: string; extensions: string[] }>
      > = {
        mp4: [{ name: 'MP4 Video', extensions: ['mp4'] }],
        webm: [{ name: 'WebM Video', extensions: ['webm'] }],
        json: [{ name: 'EdSimz Project', extensions: ['json'] }],
        png: [{ name: 'PNG Image', extensions: ['png'] }],
        webp: [{ name: 'WebP Image', extensions: ['webp'] }],
        jpg: [{ name: 'JPEG Image', extensions: ['jpg', 'jpeg'] }],
      };

      const isImage =
        payload.format === 'png' || payload.format === 'webp' || payload.format === 'jpg';
      const defaultDir = app.getPath(isImage ? 'pictures' : 'videos');
      const result = await dialog.showSaveDialog(mainWindow, {
        title: isImage ? 'Save Studio Snapshot' : 'Save Exported Recording',
        defaultPath: path.join(defaultDir, payload.suggestedName),
        filters: filterMap[payload.format],
      });

      if (result.canceled || !result.filePath) {
        return { canceled: true };
      }

      const tempPath = `${result.filePath}.part`;
      await fs.promises.writeFile(tempPath, Buffer.from(payload.bytes));
      await fs.promises.rename(tempPath, result.filePath);
      return { canceled: false, filePath: result.filePath };
    }
  );

  ipcMain.handle('export:revealInFolder', (_event, filePath: string) => {
    if (filePath && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath);
      return true;
    }
    return false;
  });
}

app.whenReady().then(() => {
  const tAppReadyMs = Math.round(performance.now() - bootT0);

  session.defaultSession.setDisplayMediaRequestHandler(
    async (_request, callback) => {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      const chosen = resolveDesktopCapturerSourceForSelection(sources);

      if (!chosen) {
        callback({});
        return;
      }

      // System-audio loopback through Chromium is Windows-only; macOS/Linux record system audio via
      // loopback input devices (BlackHole / PulseAudio-PipeWire "Monitor of …") picked in the recorder.
      callback(IS_WIN ? { video: chosen, audio: 'loopback' } : { video: chosen });
    },
    { useSystemPicker: false }
  );

  loadPersistedGlobalShortcuts();
  registerIpcHandlers();
  createMainWindow();
  const tWindowCreatedMs = Math.round(performance.now() - bootT0);
  applyConfiguredGlobalShortcuts();

  const benchOut = process.env.EDSIMZ_BENCHMARK_OUT;
  if (benchOut && mainWindow) {
    const win = mainWindow;
    let tDomReadyMs = -1;
    win.webContents.once('dom-ready', () => {
      tDomReadyMs = Math.round(performance.now() - bootT0);
    });
    win.webContents.once('did-finish-load', async () => {
      const tDidFinishLoadMs = Math.round(performance.now() - bootT0);
      await win.webContents.executeJavaScript(`
        new Promise((resolve) => {
          const check = () => {
            const txt = document.body ? document.body.innerText : '';
            if (txt.includes('Start Recording') && txt.includes('Display 1')) {
              resolve(true);
            } else {
              requestAnimationFrame(check);
            }
          };
          check();
        })
      `);
      const tUiDisplaysVisibleMs = Math.round(performance.now() - bootT0);
      await warmStartupNativeCache();
      await win.webContents.executeJavaScript(`
        new Promise((resolve) => {
          const check = () => {
            const imgs = document.querySelectorAll('img[src^="data:image/jpeg"]');
            if (imgs.length >= 1) resolve(imgs.length);
            else requestAnimationFrame(check);
          };
          setTimeout(() => resolve(0), 1500);
          check();
        })
      `);
      const tLiveThumbsAndAudioReadyMs = Math.round(performance.now() - bootT0);
      fs.writeFileSync(
        benchOut,
        JSON.stringify(
          {
            appReadyMs: tAppReadyMs,
            windowCreatedMs: tWindowCreatedMs,
            domReadyMs: tDomReadyMs,
            didFinishLoadMs: tDidFinishLoadMs,
            uiDisplaysVisibleMs: tUiDisplaysVisibleMs,
            liveThumbsAndWasapiReadyMs: tLiveThumbsAndAudioReadyMs,
            displaysDetected: cachedStartup?.monitors.length ?? 0,
            wasapiOutputsDetected: cachedStartup?.audioSources.length ?? 0,
          },
          null,
          2
        ),
        'utf8'
      );
      win.destroy();
      app.quit();
    });
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('will-quit', () => {
  stopTelemetryCapture();
  abortWasapiLoopbackSession();
  closeAllSnipWindows();
  try {
    globalShortcut.unregisterAll();
  } catch {}
  if (uiohookInstance) {
    try {
      uiohookInstance.stop();
    } catch {}
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
