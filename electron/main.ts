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

// Prevent Chromium background timer throttling on Windows 11 so 60fps capture never drops to 30fps
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('enable-features', 'WebCodecs');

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

/* ==================== WIN32 MULTI-MONITOR DISCOVERY, WINDOW RECTS & SCREENSHOTS ==================== */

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

/**
 * Queries ALL connected Windows monitors across all GPUs (Intel/AMD iGPU + NVIDIA dGPU)
 * directly via Win32 `Screen.AllScreens` + `GetDpiForMonitor` with `SetProcessDPIAware()`,
 * capturing live cursor-free JPEG thumbnails + exact physical pixel window RECTs in ONE fast call.
 */
async function queryWin32MonitorsAndWindows(
  hwnds: number[],
  captureDisplayThumbs: boolean
): Promise<{
  monitors: Win32PhysicalMonitorInfo[];
  panoramicThumbDataUrl: string;
  virtualBounds: { x: number; y: number; width: number; height: number } | null;
  windowRects: Map<number, { x: number; y: number; width: number; height: number }>;
}> {
  const windowRects = new Map<number, { x: number; y: number; width: number; height: number }>();
  if (process.platform !== 'win32') {
    return {
      monitors: [],
      panoramicThumbDataUrl: '',
      virtualBounds: null,
      windowRects,
    };
  }

  const validHwnds = hwnds.filter((n) => Number.isFinite(n) && n > 0);
  const hwndArrayLiteral = validHwnds.length > 0 ? validHwnds.join(',') : '';

  const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct EdSimzDevMode {
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
  public short dmSpecVersion;
  public short dmDriverVersion;
  public short dmSize;
  public short dmDriverExtra;
  public int dmFields;
  public int dmPositionX;
  public int dmPositionY;
  public int dmDisplayOrientation;
  public int dmDisplayFixedOutput;
  public short dmColor;
  public short dmDuplex;
  public short dmYResolution;
  public short dmTTOption;
  public short dmCollate;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
  public short dmLogPixels;
  public int dmBitsPerPel;
  public int dmPelsWidth;
  public int dmPelsHeight;
  public int dmDisplayFlags;
  public int dmDisplayFrequency;
  public int dmICMMethod;
  public int dmICMIntent;
  public int dmMediaType;
  public int dmDitherType;
  public int dmReserved1;
  public int dmReserved2;
  public int dmPanningWidth;
  public int dmPanningHeight;
}

public class EdSimzDisplayWin32 {
  [DllImport("user32.dll")] public static extern IntPtr SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern bool EnumDisplaySettingsW(string lpszDeviceName, int iModeNum, ref EdSimzDevMode lpDevMode);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT pt, uint dwFlags);
  [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr hmon, int dpiType, out uint dpiX, out uint dpiY);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out RECT rect, int size);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);

  public static void EnablePerMonitorV2() {
    try {
      IntPtr r = SetProcessDpiAwarenessContext(new IntPtr(-4));
      if (r == IntPtr.Zero) r = SetProcessDpiAwarenessContext(new IntPtr(-3));
      if (r == IntPtr.Zero) SetProcessDPIAware();
    } catch {
      SetProcessDPIAware();
    }
  }
}
"@
[EdSimzDisplayWin32]::EnablePerMonitorV2()
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

function Capture-ThumbBase64([int]$sx, [int]$sy, [int]$sw, [int]$sh, [int]$targetW) {
  if (-not ${captureDisplayThumbs ? '$true' : '$false'}) { return "" }
  try {
    $thW = [Math]::Max(64, $targetW)
    $thH = [Math]::Max(36, [int][Math]::Round($thW * ($sh / [double][Math]::Max(1, $sw))))
    $full = New-Object System.Drawing.Bitmap($sw, $sh, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g1 = [System.Drawing.Graphics]::FromImage($full)
    $g1.CopyFromScreen($sx, $sy, 0, 0, (New-Object System.Drawing.Size($sw, $sh)), [System.Drawing.CopyPixelOperation]::SourceCopy)
    $g1.Dispose()

    $thumb = New-Object System.Drawing.Bitmap($thW, $thH, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $g2 = [System.Drawing.Graphics]::FromImage($thumb)
    $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBilinear
    $g2.DrawImage($full, 0, 0, $thW, $thH)
    $g2.Dispose()
    $full.Dispose()

    $ms = New-Object System.IO.MemoryStream
    $thumb.Save($ms, [System.Drawing.Imaging.ImageFormat]::Jpeg)
    $thumb.Dispose()
    $b64 = [Convert]::ToBase64String($ms.ToArray())
    $ms.Dispose()
    return $b64
  } catch {
    return ""
  }
}

$screens = [System.Windows.Forms.Screen]::AllScreens | Sort-Object @{Expression={ -not $_.Primary }}, @{Expression={ $_.Bounds.Left }}, @{Expression={ $_.Bounds.Top }}
$minX = 999999; $minY = 999999; $maxX = -999999; $maxY = -999999
$monRows = @()

foreach ($s in $screens) {
  $dm = New-Object EdSimzDevMode
  $dm.dmSize = [short][System.Runtime.InteropServices.Marshal]::SizeOf($dm)
  if ([EdSimzDisplayWin32]::EnumDisplaySettingsW($s.DeviceName, -1, [ref]$dm) -and $dm.dmPelsWidth -gt 64 -and $dm.dmPelsHeight -gt 64) {
    $bx = $dm.dmPositionX
    $by = $dm.dmPositionY
    $bw = $dm.dmPelsWidth
    $bh = $dm.dmPelsHeight
  } else {
    $bx = $s.Bounds.Left
    $by = $s.Bounds.Top
    $bw = $s.Bounds.Width
    $bh = $s.Bounds.Height
  }
  if ($bx -lt $minX) { $minX = $bx }
  if ($by -lt $minY) { $minY = $by }
  if (($bx + $bw) -gt $maxX) { $maxX = $bx + $bw }
  if (($by + $bh) -gt $maxY) { $maxY = $by + $bh }

  $pt = New-Object EdSimzDisplayWin32+POINT
  $pt.X = $bx + [int]($bw / 2)
  $pt.Y = $by + [int]($bh / 2)
  $hm = [EdSimzDisplayWin32]::MonitorFromPoint($pt, 2)
  $dx = [uint32]96; $dy = [uint32]96
  [EdSimzDisplayWin32]::GetDpiForMonitor($hm, 0, [ref]$dx, [ref]$dy) | Out-Null
  $sf = [Math]::Round($dx / 96.0, 3)
  if ($sf -le 0.25) { $sf = 1.0 }
  $prim = if ($s.Primary) { "1" } else { "0" }
  $b64 = Capture-ThumbBase64 $bx $by $bw $bh 560
  $monRows += "MON|$($s.DeviceName)|$prim|$bx|$by|$bw|$bh|$sf|$b64"
}

if ($screens.Count -gt 0 -and $maxX -gt $minX -and $maxY -gt $minY) {
  $vx = $minX; $vy = $minY; $vw = $maxX - $minX; $vh = $maxY - $minY
} else {
  $vx = [EdSimzDisplayWin32]::GetSystemMetrics(76)
  $vy = [EdSimzDisplayWin32]::GetSystemMetrics(77)
  $vw = [EdSimzDisplayWin32]::GetSystemMetrics(78)
  $vh = [EdSimzDisplayWin32]::GetSystemMetrics(79)
}

$panoB64 = ""
if ($screens.Count -gt 1 -and $vw -gt 64 -and $vh -gt 64) {
  $panoB64 = Capture-ThumbBase64 $vx $vy $vw $vh 640
}
[Console]::Out.WriteLine("VIRT|$vx|$vy|$vw|$vh|$panoB64")
foreach ($row in $monRows) {
  [Console]::Out.WriteLine($row)
}

${
  hwndArrayLiteral
    ? `$ids = @(${hwndArrayLiteral})
foreach ($id in $ids) {
  $r = New-Object EdSimzDisplayWin32+RECT
  $ptr = [IntPtr]::new([int64]$id)
  $hr = [EdSimzDisplayWin32]::DwmGetWindowAttribute($ptr, 9, [ref]$r, [System.Runtime.InteropServices.Marshal]::SizeOf($r))
  if ($hr -ne 0) { [EdSimzDisplayWin32]::GetWindowRect($ptr, [ref]$r) | Out-Null }
  $w = $r.Right - $r.Left
  $h = $r.Bottom - $r.Top
  if ($w -gt 32 -and $h -gt 32) {
    [Console]::Out.WriteLine("WIN|$id|$($r.Left)|$($r.Top)|$w|$h")
  }
}`
    : ''
}
`;

  const monitors: Win32PhysicalMonitorInfo[] = [];
  let panoramicThumbDataUrl = '';
  let virtualBounds: { x: number; y: number; width: number; height: number } | null = null;

  await new Promise<void>((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps],
      { windowsHide: true, timeout: 5500, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        if (!err && stdout) {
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
            }
          }
        }
        resolve();
      }
    );
  });

  return {
    monitors,
    panoramicThumbDataUrl,
    virtualBounds,
    windowRects,
  };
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

  const w = Math.max(16, Math.round(rect.width));
  const h = Math.max(16, Math.round(rect.height));
  const x = Math.round(rect.x);
  const y = Math.round(rect.y);
  const outPath = path.join(
    os.tmpdir(),
    `edsimz-shot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`
  );
  const escapedOut = outPath.replace(/'/g, "''");

  const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class EdSimzDpi {
  [DllImport("user32.dll")] public static extern IntPtr SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static void EnablePerMonitorV2() {
    try {
      IntPtr r = SetProcessDpiAwarenessContext(new IntPtr(-4));
      if (r == IntPtr.Zero) r = SetProcessDpiAwarenessContext(new IntPtr(-3));
      if (r == IntPtr.Zero) SetProcessDPIAware();
    } catch { SetProcessDPIAware(); }
  }
}
"@
[EdSimzDpi]::EnablePerMonitorV2()
Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap(${w}, ${h}, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen(${x}, ${y}, 0, 0, (New-Object System.Drawing.Size(${w}, ${h})), [System.Drawing.CopyPixelOperation]::SourceCopy)
$g.Dispose()
$bmp.Save('${escapedOut}', [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
`;

  const ok = await new Promise<boolean>((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps],
      { windowsHide: true, timeout: 5500 },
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
 * PLUS a stitched panoramic full-desktop PNG in ONE single PowerShell call so dual/multi-monitor
 * Snipping Tool overlays open across every screen at once and support cross-monitor region drags
 * as well as 1-click Full Screen (All Screens) capture!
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
  }>;
  panoramic: {
    physX: number;
    physY: number;
    physW: number;
    physH: number;
    pngPath: string;
  } | null;
}> {
  if (process.platform !== 'win32') return { monitors: [], panoramic: null };
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'edsimz-snip-'));
  const escapedDir = tempDir.replace(/'/g, "''");

  const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct EdSimzSnipDevMode {
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
  public short dmSpecVersion;
  public short dmDriverVersion;
  public short dmSize;
  public short dmDriverExtra;
  public int dmFields;
  public int dmPositionX;
  public int dmPositionY;
  public int dmDisplayOrientation;
  public int dmDisplayFixedOutput;
  public short dmColor;
  public short dmDuplex;
  public short dmYResolution;
  public short dmTTOption;
  public short dmCollate;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
  public short dmLogPixels;
  public int dmBitsPerPel;
  public int dmPelsWidth;
  public int dmPelsHeight;
  public int dmDisplayFlags;
  public int dmDisplayFrequency;
  public int dmICMMethod;
  public int dmICMIntent;
  public int dmMediaType;
  public int dmDitherType;
  public int dmReserved1;
  public int dmReserved2;
  public int dmPanningWidth;
  public int dmPanningHeight;
}

public class EdSimzSnipAll {
  [DllImport("user32.dll")] public static extern IntPtr SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern bool EnumDisplaySettingsW(string lpszDeviceName, int iModeNum, ref EdSimzSnipDevMode lpDevMode);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT pt, uint dwFlags);
  [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr hmon, int dpiType, out uint dpiX, out uint dpiY);

  public static void EnablePerMonitorV2() {
    try {
      IntPtr r = SetProcessDpiAwarenessContext(new IntPtr(-4));
      if (r == IntPtr.Zero) r = SetProcessDpiAwarenessContext(new IntPtr(-3));
      if (r == IntPtr.Zero) SetProcessDPIAware();
    } catch { SetProcessDPIAware(); }
  }
}
"@
[EdSimzSnipAll]::EnablePerMonitorV2()
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$screens = [System.Windows.Forms.Screen]::AllScreens | Sort-Object @{Expression={ -not $_.Primary }}, @{Expression={ $_.Bounds.Left }}, @{Expression={ $_.Bounds.Top }}
$minX = 999999; $minY = 999999; $maxX = -999999; $maxY = -999999
$bitmaps = @()
$idx = 0
foreach ($s in $screens) {
  $dm = New-Object EdSimzSnipDevMode
  $dm.dmSize = [short][System.Runtime.InteropServices.Marshal]::SizeOf($dm)
  if ([EdSimzSnipAll]::EnumDisplaySettingsW($s.DeviceName, -1, [ref]$dm) -and $dm.dmPelsWidth -gt 64 -and $dm.dmPelsHeight -gt 64) {
    $bx = $dm.dmPositionX
    $by = $dm.dmPositionY
    $bw = $dm.dmPelsWidth
    $bh = $dm.dmPelsHeight
  } else {
    $bx = $s.Bounds.Left
    $by = $s.Bounds.Top
    $bw = $s.Bounds.Width
    $bh = $s.Bounds.Height
  }
  if ($bx -lt $minX) { $minX = $bx }
  if ($by -lt $minY) { $minY = $by }
  if (($bx + $bw) -gt $maxX) { $maxX = $bx + $bw }
  if (($by + $bh) -gt $maxY) { $maxY = $by + $bh }

  $pt = New-Object EdSimzSnipAll+POINT
  $pt.X = $bx + [int]($bw / 2)
  $pt.Y = $by + [int]($bh / 2)
  $hm = [EdSimzSnipAll]::MonitorFromPoint($pt, 2)
  $dx = [uint32]96; $dy = [uint32]96
  [EdSimzSnipAll]::GetDpiForMonitor($hm, 0, [ref]$dx, [ref]$dy) | Out-Null
  $sf = [Math]::Round($dx / 96.0, 3)
  if ($sf -le 0.25) { $sf = 1.0 }
  $outFile = Join-Path '${escapedDir}' ("mon_" + $idx + ".png")
  $bmp = New-Object System.Drawing.Bitmap($bw, $bh, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($bx, $by, 0, 0, (New-Object System.Drawing.Size($bw, $bh)), [System.Drawing.CopyPixelOperation]::SourceCopy)
  $g.Dispose()
  $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
  $prim = if ($s.Primary) { "1" } else { "0" }
  [Console]::Out.WriteLine("MON|$idx|$prim|$bx|$by|$bw|$bh|$sf|$outFile")
  $bitmaps += [PSCustomObject]@{ Bmp = $bmp; X = $bx; Y = $by; W = $bw; H = $bh }
  $idx++
}

if ($bitmaps.Count -gt 0 -and $maxX -gt $minX -and $maxY -gt $minY) {
  $vw = $maxX - $minX
  $vh = $maxY - $minY
  $allFile = Join-Path '${escapedDir}' "all_screens.png"
  if ($bitmaps.Count -eq 1) {
    Copy-Item -Path (Join-Path '${escapedDir}' "mon_0.png") -Destination $allFile -Force
  } else {
    $allBmp = New-Object System.Drawing.Bitmap($vw, $vh, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $ga = [System.Drawing.Graphics]::FromImage($allBmp)
    $ga.Clear([System.Drawing.Color]::FromArgb(255, 12, 12, 14))
    foreach ($item in $bitmaps) {
      $ga.DrawImage($item.Bmp, ($item.X - $minX), ($item.Y - $minY), $item.W, $item.H)
    }
    $ga.Dispose()
    $allBmp.Save($allFile, [System.Drawing.Imaging.ImageFormat]::Png)
    $allBmp.Dispose()
  }
  [Console]::Out.WriteLine("ALL|$minX|$minY|$vw|$vh|$allFile")
}
foreach ($item in $bitmaps) {
  $item.Bmp.Dispose()
}
`;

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
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps],
      { windowsHide: true, timeout: 7500 },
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
  if (fs.existsSync(icoCandidate)) return icoCandidate;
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
    backgroundColor: '#111113',
    autoHideMenuBar: true,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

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

  const psScript = `
Add-Type @"
using System;
using System.Runtime.InteropServices;

public class EdSimzCursorProbe {
  [DllImport("user32.dll")]
  public static extern IntPtr SetProcessDpiAwarenessContext(IntPtr value);

  [DllImport("user32.dll")]
  public static extern bool SetProcessDPIAware();

  public static void EnablePerMonitorV2() {
    try {
      IntPtr r = SetProcessDpiAwarenessContext(new IntPtr(-4));
      if (r == IntPtr.Zero) r = SetProcessDpiAwarenessContext(new IntPtr(-3));
      if (r == IntPtr.Zero) SetProcessDPIAware();
    } catch {
      SetProcessDPIAware();
    }
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct POINT { public int x; public int y; }

  [StructLayout(LayoutKind.Sequential)]
  public struct CURSORINFO {
    public int cbSize;
    public int flags;
    public IntPtr hCursor;
    public POINT ptScreenPos;
  }

  [DllImport("user32.dll")]
  public static extern bool GetCursorInfo(ref CURSORINFO pci);

  [DllImport("user32.dll")]
  public static extern IntPtr LoadCursor(IntPtr hInstance, int lpCursorName);

  [DllImport("user32.dll")]
  public static extern short GetAsyncKeyState(int vKey);

  private static IntPtr hArrow = LoadCursor(IntPtr.Zero, 32512);
  private static IntPtr hIBeam = LoadCursor(IntPtr.Zero, 32513);
  private static IntPtr hWait = LoadCursor(IntPtr.Zero, 32514);
  private static IntPtr hCross = LoadCursor(IntPtr.Zero, 32515);
  private static IntPtr hSizeNWSE = LoadCursor(IntPtr.Zero, 32642);
  private static IntPtr hSizeNESW = LoadCursor(IntPtr.Zero, 32643);
  private static IntPtr hSizeWE = LoadCursor(IntPtr.Zero, 32644);
  private static IntPtr hSizeNS = LoadCursor(IntPtr.Zero, 32645);
  private static IntPtr hSizeAll = LoadCursor(IntPtr.Zero, 32646);
  private static IntPtr hNo = LoadCursor(IntPtr.Zero, 32648);
  private static IntPtr hHand = LoadCursor(IntPtr.Zero, 32649);

  public static string Classify(out int x, out int y, out int buttons) {
    CURSORINFO ci = new CURSORINFO();
    ci.cbSize = Marshal.SizeOf(typeof(CURSORINFO));
    x = 0; y = 0; buttons = 0;
    if ((GetAsyncKeyState(0x01) & 0x8000) != 0) buttons |= 1;
    if ((GetAsyncKeyState(0x02) & 0x8000) != 0) buttons |= 2;
    if ((GetAsyncKeyState(0x04) & 0x8000) != 0) buttons |= 4;
    if (!GetCursorInfo(ref ci)) return "default";
    x = ci.ptScreenPos.x;
    y = ci.ptScreenPos.y;
    IntPtr h = ci.hCursor;
    if (h == hHand) return "pointer";
    if (h == hIBeam) return "text";
    if (h == hWait) return "wait";
    if (h == hCross) return "crosshair";
    if (h == hSizeWE) return "ew-resize";
    if (h == hSizeNS) return "ns-resize";
    if (h == hSizeAll || h == hSizeNWSE || h == hSizeNESW) return "move";
    if (h == hNo) return "not-allowed";
    return "default";
  }
}
"@
[EdSimzCursorProbe]::EnablePerMonitorV2()
$hasUia = $false
try {
  Add-Type -AssemblyName UIAutomationClient -ErrorAction Stop
  Add-Type -AssemblyName UIAutomationTypes -ErrorAction Stop
  $hasUia = $true
} catch {}

$prevShape = ""
$prevBtns = 0
$prevX = -99999
$prevY = -99999
$prevFocusSig = ""
$tick = 0
$fullMode = ${includeButtonsAndPosition ? '$true' : '$false'}
$focusEvery = if ($fullMode) { 10 } else { 4 }

while ($true) {
  $x = 0; $y = 0; $btns = 0
  $shape = [EdSimzCursorProbe]::Classify([ref]$x, [ref]$y, [ref]$btns)
  if ($fullMode) {
    if ($shape -ne $prevShape -or $btns -ne $prevBtns -or $x -ne $prevX -or $y -ne $prevY) {
      [Console]::Out.WriteLine("$shape|$x|$y|$btns")
      [Console]::Out.Flush()
      $prevShape = $shape; $prevBtns = $btns; $prevX = $x; $prevY = $y
    }
  } else {
    if ($shape -ne $prevShape) {
      [Console]::Out.WriteLine("SHAPE|$shape")
      [Console]::Out.Flush()
      $prevShape = $shape
    }
  }

  $tick++
  if ($hasUia -and ($tick % $focusEvery -eq 0)) {
    try {
      $el = [System.Windows.Automation.AutomationElement]::FocusedElement
      if ($null -ne $el) {
        $ct = $el.Current.ControlType.ProgrammaticName
        $kind = ""
        if ($ct -eq "ControlType.Edit") { $kind = "edit" }
        elseif ($ct -eq "ControlType.ComboBox") { $kind = "combo" }
        elseif ($ct -eq "ControlType.Document") { $kind = "document" }

        if ($kind -ne "") {
          $r = $el.Current.BoundingRectangle
          if (-not [Double]::IsInfinity($r.Width) -and -not [Double]::IsNaN($r.Width)) {
            $fx = [int][Math]::Round($r.X)
            $fy = [int][Math]::Round($r.Y)
            $fw = [int][Math]::Round($r.Width)
            $fh = [int][Math]::Round($r.Height)
            $maxH = if ($kind -eq "document") { 420 } else { 640 }
            if ($fw -ge 28 -and $fh -ge 14 -and $fw -le 2200 -and $fh -le $maxH) {
              $sig = "$kind|$fx|$fy|$fw|$fh"
              if ($sig -ne $prevFocusSig) {
                $prevFocusSig = $sig
                [Console]::Out.WriteLine("FOCUS|$sig")
                [Console]::Out.Flush()
              }
            }
          }
        } else {
          $prevFocusSig = ""
        }
      }
    } catch {}
  }

  if ($fullMode) {
    Start-Sleep -Milliseconds 12
  } else {
    Start-Sleep -Milliseconds 32
  }
}
`;

  try {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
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
        physX: e.x,
        physY: e.y,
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
        physX: e.x,
        physY: e.y,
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
        physX: e.x,
        physY: e.y,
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
        physX: e.x ?? 0,
        physY: e.y ?? 0,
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
      physX: initialPhys.x,
      physY: initialPhys.y,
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
 * Multi-GPU safe Display & Window enumeration:
 * - Enumerates ALL displays directly via Win32 `Screen.AllScreens` + `Electron screen.getAllDisplays()`
 *   so dual-GPU laptop displays (Intel/AMD internal panel + NVIDIA external monitor) ALWAYS appear
 *   with their true physical pixel resolutions (e.g. `1920×1080` and `2400×1350`) and live thumbnails!
 * - Adds a panoramic `"All Displays"` option whenever 2+ monitors are connected.
 * - Enriches individual Window sources with exact physical DWM extended frame bounds.
 */
async function listCaptureSources(): Promise<CaptureSourceInfo[]> {
  const rawCapturerSources = await desktopCapturer
    .getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 560, height: 315 },
      fetchWindowIcons: true,
    })
    .catch(() => []);

  const windowCapturerSources = rawCapturerSources.filter(
    (src) =>
      src.id.startsWith('window:') &&
      src.name !== 'EdSimz Recorder' &&
      !src.thumbnail.isEmpty()
  );
  const screenCapturerSources = rawCapturerSources.filter((src) => src.id.startsWith('screen:'));

  const windowHwnds = windowCapturerSources
    .map((s) => parseWindowHwnd(s.id))
    .filter((id): id is number => id !== null && id > 0);

  const win32Info = await queryWin32MonitorsAndWindows(windowHwnds, true);
  const electronDisplays = screen.getAllDisplays();
  const primaryDisplay = screen.getPrimaryDisplay();

  const displayItems: CaptureSourceInfo[] = [];

  if (win32Info.monitors.length > 0) {
    win32Info.monitors.forEach((mon, idx) => {
      const matchedElectronDisp = matchElectronDisplayForPhysicalRect(mon);
      const matchedCapturerThumb = screenCapturerSources.find(
        (s) =>
          String(s.display_id) === String(matchedElectronDisp.id) && !s.thumbnail.isEmpty()
      );

      const thumb =
        mon.thumbnailDataUrl ||
        (matchedCapturerThumb ? matchedCapturerThumb.thumbnail.toDataURL() : '');

      const labelPrefix = mon.isPrimary
        ? `Display ${idx + 1} • Primary`
        : `Display ${idx + 1}`;

      displayItems.push({
        id: `win32-display:${idx}`,
        name: `${labelPrefix} (${mon.width}×${mon.height})`,
        kind: 'screen',
        thumbnailDataUrl: thumb,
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
    // Cross-platform fallback: build directly from Electron screen.getAllDisplays() (never drop a display!)
    const sorted = [...electronDisplays].sort((a, b) => {
      const aPrim = a.id === primaryDisplay.id ? 0 : 1;
      const bPrim = b.id === primaryDisplay.id ? 0 : 1;
      if (aPrim !== bPrim) return aPrim - bPrim;
      return a.bounds.x - b.bounds.x;
    });

    sorted.forEach((d, idx) => {
      const phys = getElectronDisplayPhysicalRect(d);
      const isPrim = d.id === primaryDisplay.id;
      const capturerMatch =
        screenCapturerSources.find((s) => String(s.display_id) === String(d.id)) ||
        screenCapturerSources[idx];

      displayItems.push({
        id: capturerMatch?.id || `win32-display:${idx}`,
        name: `${isPrim ? `Display ${idx + 1} • Primary` : `Display ${idx + 1}`} (${phys.width}×${phys.height})`,
        kind: 'screen',
        thumbnailDataUrl:
          capturerMatch && !capturerMatch.thumbnail.isEmpty()
            ? capturerMatch.thumbnail.toDataURL()
            : '',
        displayId: String(d.id),
        bounds: {
          x: d.bounds.x,
          y: d.bounds.y,
          width: d.bounds.width,
          height: d.bounds.height,
          scaleFactor: d.scaleFactor || 1,
        },
        physicalBounds: phys,
      });
    });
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

const WASAPI_CSHARP_SOURCE = `
using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;

public static class EdSimzWasapi {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
  private class MMDeviceEnumeratorComObject { }

  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IMMDeviceCollection ppDevices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
    int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string pwstrId, out IMMDevice ppDevice);
  }

  [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IMMDeviceCollection {
    int GetCount(out uint pcDevices);
    int Item(uint nDevice, out IMMDevice ppDevice);
  }

  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IMMDevice {
    int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    int OpenPropertyStore(int stgmAccess, out IPropertyStore ppProperties);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
    int GetState(out int pdwState);
  }

  [StructLayout(LayoutKind.Sequential)]
  private struct PROPERTYKEY {
    public Guid fmtid;
    public uint pid;
  }

  [StructLayout(LayoutKind.Explicit)]
  private struct PROPVARIANT {
    [FieldOffset(0)] public ushort vt;
    [FieldOffset(8)] public IntPtr pszVal;
  }

  [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IPropertyStore {
    int GetCount(out uint cProps);
    int GetAt(uint iProp, out PROPERTYKEY pkey);
    int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
  }

  [Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IAudioClient {
    int Initialize(int ShareMode, uint StreamFlags, long hnsBufferDuration, long hnsPeriodicity, IntPtr pFormat, IntPtr AudioSessionGuid);
    int GetBufferSize(out uint pNumBufferFrames);
    int GetStreamLatency(out long phnsLatency);
    int GetCurrentPadding(out uint pNumPaddingFrames);
    int IsFormatSupported(int ShareMode, IntPtr pFormat, out IntPtr ppClosestMatch);
    int GetMixFormat(out IntPtr ppDeviceFormat);
    int GetDevicePeriod(out long phnsDefaultDevicePeriod, out long phnsMinimumDevicePeriod);
    int Start();
    int Stop();
    int Reset();
    int SetEventHandle(IntPtr eventHandle);
    int GetService(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
  }

  [Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IAudioCaptureClient {
    int GetBuffer(out IntPtr ppData, out uint pNumFramesToRead, out uint pdwFlags, out ulong pu64DevicePosition, out ulong pu64QPCPosition);
    int ReleaseBuffer(uint NumFramesRead);
    int GetNextPacketSize(out uint pNumFramesInNextPacket);
  }

  [DllImport("ole32.dll")]
  private static extern int PropVariantClear(ref PROPVARIANT pvar);

  private static string GetFriendlyName(IMMDevice dev) {
    try {
      IPropertyStore store;
      if (dev.OpenPropertyStore(0, out store) != 0 || store == null) return "System Output";
      PROPERTYKEY pkey = new PROPERTYKEY {
        fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"),
        pid = 14
      };
      PROPVARIANT pv;
      if (store.GetValue(ref pkey, out pv) == 0 && pv.vt == 31 && pv.pszVal != IntPtr.Zero) {
        string s = Marshal.PtrToStringUni(pv.pszVal);
        PropVariantClear(ref pv);
        if (!string.IsNullOrWhiteSpace(s)) return s.Trim();
      }
      PropVariantClear(ref pv);
    } catch { }
    return "System Output";
  }

  public static void PrintRenderEndpoints() {
    IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
    string defaultId = "";
    try {
      IMMDevice defDev;
      if (enumerator.GetDefaultAudioEndpoint(0, 1, out defDev) == 0 && defDev != null) {
        defDev.GetId(out defaultId);
      }
    } catch { }

    IMMDeviceCollection col;
    if (enumerator.EnumAudioEndpoints(0, 1, out col) != 0 || col == null) return;
    uint count = 0;
    col.GetCount(out count);
    for (uint i = 0; i < count; i++) {
      IMMDevice dev;
      if (col.Item(i, out dev) == 0 && dev != null) {
        string id;
        dev.GetId(out id);
        string name = GetFriendlyName(dev).Replace("|", "/");
        string isDef = (!string.IsNullOrEmpty(defaultId) && string.Equals(id, defaultId, StringComparison.OrdinalIgnoreCase)) ? "1" : "0";
        Console.Out.WriteLine("DEV|" + id + "|" + isDef + "|" + name);
      }
    }
  }

  private static volatile bool s_paused = false;
  private static volatile bool s_stopping = false;

  public static void RecordLoopbackToWav(string deviceId, string wavPath) {
    s_paused = false;
    s_stopping = false;

    Thread cmdThread = new Thread(() => {
      try {
        string line;
        while ((line = Console.In.ReadLine()) != null) {
          string cmd = line.Trim().ToUpperInvariant();
          if (cmd == "PAUSE") s_paused = true;
          else if (cmd == "RESUME") s_paused = false;
          else if (cmd == "STOP") { s_stopping = true; break; }
        }
      } catch { }
    });
    cmdThread.IsBackground = true;
    cmdThread.Start();

    IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
    IMMDevice device = null;
    if (!string.IsNullOrWhiteSpace(deviceId) && !string.Equals(deviceId, "default", StringComparison.OrdinalIgnoreCase)) {
      enumerator.GetDevice(deviceId, out device);
    }
    if (device == null) {
      int hrDef = enumerator.GetDefaultAudioEndpoint(0, 1, out device);
      if (hrDef != 0 || device == null) throw new Exception("No active system audio output found");
    }

    Guid iidAudioClient = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
    object clientObj;
    int hrAct = device.Activate(ref iidAudioClient, 23, IntPtr.Zero, out clientObj);
    if (hrAct != 0 || clientObj == null) throw new Exception("IAudioClient Activate failed: " + hrAct);
    IAudioClient client = (IAudioClient)clientObj;

    IntPtr mixFmtPtr;
    int hrFmt = client.GetMixFormat(out mixFmtPtr);
    if (hrFmt != 0 || mixFmtPtr == IntPtr.Zero) throw new Exception("GetMixFormat failed: " + hrFmt);

    ushort wFormatTag = (ushort)Marshal.ReadInt16(mixFmtPtr, 0);
    int channels = Marshal.ReadInt16(mixFmtPtr, 2);
    int sampleRate = Marshal.ReadInt32(mixFmtPtr, 4);
    int blockAlign = Marshal.ReadInt16(mixFmtPtr, 12);
    int bitsPerSample = Marshal.ReadInt16(mixFmtPtr, 14);
    bool isFloat = (wFormatTag == 3);
    if (wFormatTag == 0xFFFE) {
      byte[] subGuidBytes = new byte[16];
      Marshal.Copy(IntPtr.Add(mixFmtPtr, 24), subGuidBytes, 0, 16);
      Guid subFormat = new Guid(subGuidBytes);
      if (subFormat == new Guid("00000003-0000-0010-8000-00aa00389b71")) isFloat = true;
    }

    int outChannels = 2;
    int outBytesPerSample = 2;
    int outBlockAlign = outChannels * outBytesPerSample;

    int hrInit = client.Initialize(0, 0x00020000u, 10000000L, 0L, mixFmtPtr, IntPtr.Zero);
    if (hrInit != 0) {
      Marshal.FreeCoTaskMem(mixFmtPtr);
      throw new Exception("IAudioClient Initialize loopback failed: 0x" + hrInit.ToString("X8"));
    }

    Guid iidCapture = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
    object capObj;
    int hrCap = client.GetService(ref iidCapture, out capObj);
    if (hrCap != 0 || capObj == null) {
      Marshal.FreeCoTaskMem(mixFmtPtr);
      throw new Exception("GetService IAudioCaptureClient failed: " + hrCap);
    }
    IAudioCaptureClient capture = (IAudioCaptureClient)capObj;

    using (FileStream fs = new FileStream(wavPath, FileMode.Create, FileAccess.ReadWrite, FileShare.Read))
    using (BinaryWriter bw = new BinaryWriter(fs)) {
      bw.Write(Encoding.ASCII.GetBytes("RIFF"));
      bw.Write((uint)36);
      bw.Write(Encoding.ASCII.GetBytes("WAVE"));
      bw.Write(Encoding.ASCII.GetBytes("fmt "));
      bw.Write((uint)16);
      bw.Write((ushort)1);
      bw.Write((ushort)outChannels);
      bw.Write((uint)sampleRate);
      bw.Write((uint)(sampleRate * outBlockAlign));
      bw.Write((ushort)outBlockAlign);
      bw.Write((ushort)16);
      bw.Write(Encoding.ASCII.GetBytes("data"));
      bw.Write((uint)0);

      client.Start();
      Console.Out.WriteLine("READY|" + sampleRate);
      Console.Out.Flush();

      Stopwatch activeClock = Stopwatch.StartNew();
      bool wasPaused = false;
      long totalFramesWritten = 0;
      byte[] silenceChunk = new byte[4096 * outBlockAlign];
      long lastPeakMs = 0;
      float windowPeak = 0f;

      while (!s_stopping) {
        bool pausedNow = s_paused;
        if (pausedNow != wasPaused) {
          if (pausedNow) activeClock.Stop();
          else activeClock.Start();
          wasPaused = pausedNow;
        }

        uint packetFrames = 0;
        capture.GetNextPacketSize(out packetFrames);
        bool hadPackets = false;

        while (packetFrames > 0) {
          hadPackets = true;
          IntPtr dataPtr;
          uint numFrames;
          uint flags;
          ulong devPos, qpcPos;
          int hrBuf = capture.GetBuffer(out dataPtr, out numFrames, out flags, out devPos, out qpcPos);
          if (hrBuf != 0) break;

          if (!pausedNow && numFrames > 0) {
            bool silentFlag = (flags & 0x2) != 0;
            byte[] outBuf = new byte[numFrames * outBlockAlign];
            if (!silentFlag && dataPtr != IntPtr.Zero) {
              int rawLen = (int)numFrames * blockAlign;
              byte[] raw = new byte[rawLen];
              Marshal.Copy(dataPtr, raw, 0, rawLen);
              int bytesPerCh = Math.Max(1, bitsPerSample / 8);

              for (int f = 0; f < numFrames; f++) {
                int baseOff = f * blockAlign;
                float L = 0f, R = 0f;
                if (isFloat && bitsPerSample == 32) {
                  L = BitConverter.ToSingle(raw, baseOff);
                  R = channels > 1 ? BitConverter.ToSingle(raw, baseOff + 4) : L;
                } else if (bitsPerSample == 16) {
                  L = BitConverter.ToInt16(raw, baseOff) / 32768f;
                  R = channels > 1 ? BitConverter.ToInt16(raw, baseOff + 2) / 32768f : L;
                } else if (bitsPerSample == 32) {
                  L = BitConverter.ToInt32(raw, baseOff) / 2147483648f;
                  R = channels > 1 ? BitConverter.ToInt32(raw, baseOff + bytesPerCh) / 2147483648f : L;
                }
                float absMax = Math.Max(Math.Abs(L), Math.Abs(R));
                if (absMax > windowPeak) windowPeak = absMax;

                short sL = (short)Math.Max(-32768, Math.Min(32767, (int)Math.Round(L * 32767f)));
                short sR = (short)Math.Max(-32768, Math.Min(32767, (int)Math.Round(R * 32767f)));
                int outOff = f * 4;
                outBuf[outOff] = (byte)(sL & 0xFF);
                outBuf[outOff + 1] = (byte)((sL >> 8) & 0xFF);
                outBuf[outOff + 2] = (byte)(sR & 0xFF);
                outBuf[outOff + 3] = (byte)((sR >> 8) & 0xFF);
              }
            }
            bw.Write(outBuf);
            totalFramesWritten += numFrames;
          }

          capture.ReleaseBuffer(numFrames);
          capture.GetNextPacketSize(out packetFrames);
        }

        if (!pausedNow && !hadPackets) {
          long expectedFrames = (activeClock.ElapsedMilliseconds * sampleRate) / 1000L;
          long deficit = expectedFrames - totalFramesWritten;
          if (deficit >= (sampleRate / 25)) {
            int padFrames = (int)Math.Min(4096L, deficit);
            bw.Write(silenceChunk, 0, padFrames * outBlockAlign);
            totalFramesWritten += padFrames;
          }
        }

        if (!pausedNow && activeClock.ElapsedMilliseconds - lastPeakMs >= 45) {
          lastPeakMs = activeClock.ElapsedMilliseconds;
          float pk = Math.Min(1f, windowPeak * 1.85f);
          windowPeak = 0f;
          Console.Out.WriteLine("PEAK|" + pk.ToString("0.000", CultureInfo.InvariantCulture));
          Console.Out.Flush();
        }

        Thread.Sleep(8);
      }

      client.Stop();
      long dataBytes = totalFramesWritten * outBlockAlign;
      fs.Seek(4, SeekOrigin.Begin);
      bw.Write((uint)(36 + dataBytes));
      fs.Seek(40, SeekOrigin.Begin);
      bw.Write((uint)dataBytes);
      bw.Flush();
    }

    Marshal.FreeCoTaskMem(mixFmtPtr);
    Console.Out.WriteLine("DONE");
    Console.Out.Flush();
  }
}
`;

let cachedWasapiScriptPath: string | null = null;

async function ensureWasapiHelperScript(): Promise<string> {
  if (cachedWasapiScriptPath && fs.existsSync(cachedWasapiScriptPath)) {
    return cachedWasapiScriptPath;
  }
  const helperDir = path.join(os.tmpdir(), 'edsimz-wasapi-v2');
  await fs.promises.mkdir(helperDir, { recursive: true });
  const csPath = path.join(helperDir, 'EdSimzWasapi.cs');
  const dllPath = path.join(helperDir, 'EdSimzWasapi.dll');
  const ps1Path = path.join(helperDir, 'wasapi-runner.ps1');

  await fs.promises.writeFile(csPath, WASAPI_CSHARP_SOURCE, 'utf8');
  const ps1Body = `param([string]$Mode, [string]$DeviceId = "default", [string]$WavPath = "")
$dll = '${dllPath.replace(/'/g, "''")}'
$cs = '${csPath.replace(/'/g, "''")}'
if (-not (Test-Path $dll)) {
  Add-Type -Path $cs -OutputAssembly $dll
}
[System.Reflection.Assembly]::LoadFrom($dll) | Out-Null
if ($Mode -eq "list") {
  [EdSimzWasapi]::PrintRenderEndpoints()
} elseif ($Mode -eq "record") {
  [EdSimzWasapi]::RecordLoopbackToWav($DeviceId, $WavPath)
}
`;
  await fs.promises.writeFile(ps1Path, ps1Body, 'utf8');
  cachedWasapiScriptPath = ps1Path;
  return ps1Path;
}

async function listWasapiSystemAudioSources(): Promise<SystemAudioSourceInfo[]> {
  if (process.platform !== 'win32') return [];
  try {
    const ps1Path = await ensureWasapiHelperScript();
    const items: SystemAudioSourceInfo[] = [];
    await new Promise<void>((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps1Path, 'list'],
        { windowsHide: true, timeout: 6000 },
        (err, stdout) => {
          if (!err && stdout) {
            for (const raw of stdout.split(/\r?\n/)) {
              const line = raw.trim();
              if (!line.startsWith('DEV|')) continue;
              const p = line.split('|');
              if (p.length >= 4 && p[1]) {
                items.push({
                  id: p[1],
                  isDefault: p[2] === '1',
                  name: p.slice(3).join('|').trim() || 'System Output',
                });
              }
            }
          }
          resolve();
        }
      );
    });
    // Sort default system output first, then alphabetically
    items.sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return items;
  } catch {
    return [];
  }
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
    const ps1Path = await ensureWasapiHelperScript();
    const wavPath = path.join(
      os.tmpdir(),
      `edsimz-sysaudio-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.wav`
    );

    const proc = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        ps1Path,
        'record',
        deviceId || 'default',
        wavPath,
      ],
      { windowsHide: true }
    );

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
  ipcMain.handle('sources:list', async () => {
    return listCaptureSources();
  });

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
  ipcMain.handle('audio:listSystemSources', async () => {
    return listWasapiSystemAudioSources();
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
        const sources = await listCaptureSources();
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
      const matchedDisp = matchElectronDisplayForPhysicalRect({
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
  session.defaultSession.setDisplayMediaRequestHandler(
    async (_request, callback) => {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      const chosen =
        sources.find((s) => s.id === selectedCaptureSourceId) ||
        sources.find((s) => s.id.startsWith('screen:')) ||
        sources[0];

      if (!chosen) {
        callback({});
        return;
      }

      callback({
        video: chosen,
        audio: 'loopback',
      });
    },
    { useSystemPicker: false }
  );

  loadPersistedGlobalShortcuts();
  registerIpcHandlers();
  createMainWindow();
  applyConfiguredGlobalShortcuts();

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
