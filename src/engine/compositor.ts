import type {
  AspectRatioPreset,
  BackgroundConfig,
  ExportOptions,
  KeyChordTelemetryEvent,
  OverlayBackplateStyle,
  OverlayFontFamily,
  StudioStyleSettings,
  TextOverlaySegment,
  VideoCropInsets,
  WindowFrameStyle,
} from '../shared/types';
import { clampViewportCenter, type CameraFrameState } from './cameraCage';
import { drawClickRipples, drawStudioVectorCursor } from './cursorSkins';
import type { ClickRippleInstance, SmoothedCursorSample } from './spring';

export const ZERO_VIDEO_CROP: VideoCropInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * Clamps normalized video crop insets so at least 15% width & 15% height always remain.
 */
export function sanitizeVideoCrop(crop?: Partial<VideoCropInsets> | null): VideoCropInsets {
  if (!crop) return { ...ZERO_VIDEO_CROP };
  let left = Number.isFinite(crop.left) ? Math.min(0.85, Math.max(0, crop.left!)) : 0;
  let right = Number.isFinite(crop.right) ? Math.min(0.85, Math.max(0, crop.right!)) : 0;
  let top = Number.isFinite(crop.top) ? Math.min(0.85, Math.max(0, crop.top!)) : 0;
  let bottom = Number.isFinite(crop.bottom) ? Math.min(0.85, Math.max(0, crop.bottom!)) : 0;

  if (left + right > 0.85) {
    const excess = left + right - 0.85;
    if (right >= excess) right -= excess;
    else {
      left = Math.max(0, left - (excess - right));
      right = 0;
    }
  }
  if (top + bottom > 0.85) {
    const excess = top + bottom - 0.85;
    if (bottom >= excess) bottom -= excess;
    else {
      top = Math.max(0, top - (excess - bottom));
      bottom = 0;
    }
  }

  return {
    top: Number(top.toFixed(4)),
    right: Number(right.toFixed(4)),
    bottom: Number(bottom.toFixed(4)),
    left: Number(left.toFixed(4)),
  };
}

export function isVideoCropped(crop?: Partial<VideoCropInsets> | null): boolean {
  if (!crop) return false;
  return (
    (crop.top ?? 0) > 0.0005 ||
    (crop.right ?? 0) > 0.0005 ||
    (crop.bottom ?? 0) > 0.0005 ||
    (crop.left ?? 0) > 0.0005
  );
}

export function getCroppedSourceRect(
  sourceWidth: number,
  sourceHeight: number,
  crop?: Partial<VideoCropInsets> | null
): {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  crop: VideoCropInsets;
  cropW: number;
  cropH: number;
} {
  const safe = sanitizeVideoCrop(crop);
  const w = Math.max(1, sourceWidth);
  const h = Math.max(1, sourceHeight);
  const cropW = Math.max(0.15, 1 - safe.left - safe.right);
  const cropH = Math.max(0.15, 1 - safe.top - safe.bottom);
  return {
    sx: safe.left * w,
    sy: safe.top * h,
    sw: Math.max(1, cropW * w),
    sh: Math.max(1, cropH * h),
    crop: safe,
    cropW,
    cropH,
  };
}

export function mapSourceNormToCroppedNorm(
  nx: number,
  ny: number,
  crop?: Partial<VideoCropInsets> | null
): { x: number; y: number } {
  const safe = sanitizeVideoCrop(crop);
  const cropW = Math.max(0.15, 1 - safe.left - safe.right);
  const cropH = Math.max(0.15, 1 - safe.top - safe.bottom);
  return {
    x: (nx - safe.left) / cropW,
    y: (ny - safe.top) / cropH,
  };
}

export function mapCroppedNormToSourceNorm(
  cx: number,
  cy: number,
  crop?: Partial<VideoCropInsets> | null
): { x: number; y: number } {
  const safe = sanitizeVideoCrop(crop);
  const cropW = Math.max(0.15, 1 - safe.left - safe.right);
  const cropH = Math.max(0.15, 1 - safe.top - safe.bottom);
  return {
    x: Math.min(1, Math.max(0, safe.left + cx * cropW)),
    y: Math.min(1, Math.max(0, safe.top + cy * cropH)),
  };
}

export function computeOutputDimensions(
  aspectRatio: AspectRatioPreset,
  resolution: ExportOptions['resolution'],
  sourceWidth: number,
  sourceHeight: number,
  crop?: Partial<VideoCropInsets> | null
): { width: number; height: number } {
  const targetLongEdge =
    resolution === '4k'
      ? 3840
      : resolution === '1440p'
        ? 2560
        : resolution === '1080p'
          ? 1920
          : 1280;

  const { sw: effSrcW, sh: effSrcH } = getCroppedSourceRect(sourceWidth, sourceHeight, crop);
  let ratio = effSrcW / Math.max(1, effSrcH);
  switch (aspectRatio) {
    case '16:9':
      ratio = 16 / 9;
      break;
    case '9:16':
      ratio = 9 / 16;
      break;
    case '1:1':
      ratio = 1;
      break;
    case '4:3':
      ratio = 4 / 3;
      break;
    case '16:10':
      ratio = 16 / 10;
      break;
    case 'native':
      ratio = effSrcW / Math.max(1, effSrcH);
      break;
  }

  let width: number;
  let height: number;
  if (ratio >= 1) {
    width = targetLongEdge;
    height = Math.round(targetLongEdge / ratio);
  } else {
    height = targetLongEdge;
    width = Math.round(targetLongEdge * ratio);
  }

  // Hardware H.264 / VP9 encoders require even macroblock-friendly dimensions
  width = Math.max(320, width - (width % 2));
  height = Math.max(320, height - (height % 2));
  return { width, height };
}

function makeScratchCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  const cw = Math.max(2, Math.ceil(w));
  const ch = Math.max(2, Math.ceil(h));
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(cw, ch);
  }
  const el = document.createElement('canvas');
  el.width = cw;
  el.height = ch;
  return el;
}

let cachedGrainCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;

export function getNoisePatternCanvas(): HTMLCanvasElement | OffscreenCanvas | null {
  if (cachedGrainCanvas) return cachedGrainCanvas;
  try {
    const size = 96;
    const c = makeScratchCanvas(size, size);
    const g = c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    if (!g) return null;
    const img = g.createImageData(size, size);
    let seed = 133742;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const v = (seed >>> 24) & 255;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    cachedGrainCanvas = c;
    return c;
  } catch {
    return null;
  }
}

export function drawBackgroundStage(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  bg: BackgroundConfig,
  width: number,
  height: number,
  wallpaperImage?: HTMLImageElement | ImageBitmap | null
): void {
  if (bg.type === 'image' && wallpaperImage) {
    ctx.save();
    if (bg.wallpaperBlur > 0) {
      ctx.filter = `blur(${Math.round(bg.wallpaperBlur * (width / 1920))}px)`;
    }
    const imgW =
      'naturalWidth' in wallpaperImage
        ? wallpaperImage.naturalWidth || wallpaperImage.width
        : wallpaperImage.width;
    const imgH =
      'naturalHeight' in wallpaperImage
        ? wallpaperImage.naturalHeight || wallpaperImage.height
        : wallpaperImage.height;
    const scale = Math.max(width / Math.max(1, imgW), height / Math.max(1, imgH)) * 1.06;
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    ctx.drawImage(wallpaperImage, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
    ctx.restore();
  } else if (bg.type === 'solid') {
    ctx.fillStyle = bg.colors[0] || '#090A0F';
    ctx.fillRect(0, 0, width, height);
  } else if (bg.type === 'gradient') {
    const rad = ((bg.angleDeg || 135) * Math.PI) / 180;
    const cx = width / 2;
    const cy = height / 2;
    const r = Math.hypot(width, height) / 2;
    const grad = ctx.createLinearGradient(
      cx - Math.cos(rad) * r,
      cy - Math.sin(rad) * r,
      cx + Math.cos(rad) * r,
      cy + Math.sin(rad) * r
    );
    const cols = bg.colors.length >= 2 ? bg.colors : ['#121521', '#FF5A36'];
    cols.forEach((col, idx) => {
      grad.addColorStop(idx / Math.max(1, cols.length - 1), col);
    });
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else {
    const base = bg.colors[0] || '#0A0B10';
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, width, height);

    const meshAnchors = [
      {
        x: width * 0.18,
        y: height * 0.2,
        color: bg.colors[1] || '#C84B31',
        radius: width * 0.72,
        alpha: 0.72,
      },
      {
        x: width * 0.84,
        y: height * 0.78,
        color: bg.colors[2] || '#E89B54',
        radius: width * 0.68,
        alpha: 0.58,
      },
      {
        x: width * 0.78,
        y: height * 0.16,
        color: bg.colors[3] || '#182236',
        radius: width * 0.6,
        alpha: 0.75,
      },
    ];

    for (const orb of meshAnchors) {
      ctx.save();
      ctx.globalAlpha = orb.alpha;
      const rg = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.radius);
      rg.addColorStop(0, orb.color);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }

  if (bg.grainOpacity > 0.005) {
    const noise = getNoisePatternCanvas();
    if (noise) {
      const pattern = ctx.createPattern(noise as CanvasImageSource, 'repeat');
      if (pattern) {
        ctx.save();
        ctx.globalAlpha = bg.grainOpacity;
        ctx.globalCompositeOperation = 'overlay';
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    }
  }
}

/* ---- Pre-Baked Stage & Gaussian Drop-Shadow Caches (25× faster 60fps export & preview!) ---- */

let cachedBackdropKey = '';
let cachedBackdropCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;

function getCachedBackdrop(
  bg: BackgroundConfig,
  outW: number,
  outH: number,
  wallpaperImage?: HTMLImageElement | ImageBitmap | null
): HTMLCanvasElement | OffscreenCanvas | null {
  const imgSig = wallpaperImage
    ? 'src' in wallpaperImage
      ? `${wallpaperImage.src.length}:${wallpaperImage.src.slice(-28)}`
      : `${wallpaperImage.width}x${wallpaperImage.height}`
    : 'no-img';
  const key = `${outW}x${outH}|${bg.type}|${bg.presetId}|${bg.colors.join(',')}|${bg.angleDeg}|${bg.wallpaperBlur}|${bg.grainOpacity.toFixed(3)}|${imgSig}`;

  if (cachedBackdropCanvas && cachedBackdropKey === key) {
    return cachedBackdropCanvas;
  }

  try {
    const c = makeScratchCanvas(outW, outH);
    const g = c.getContext('2d', { alpha: false }) as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D;
    if (!g) return null;
    drawBackgroundStage(g, bg, outW, outH, wallpaperImage);
    cachedBackdropKey = key;
    cachedBackdropCanvas = c;
    return c;
  } catch {
    return null;
  }
}

let cachedShadowKey = '';
let cachedShadowCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
let cachedShadowPad = 0;

function getCachedCardShadow(
  cardW: number,
  cardH: number,
  radiusPx: number,
  shadowIntensity: number,
  uiScale: number
): { canvas: HTMLCanvasElement | OffscreenCanvas; pad: number } | null {
  const wR = Math.round(cardW);
  const hR = Math.round(cardH);
  const key = `${wR}x${hR}|${radiusPx.toFixed(1)}|${shadowIntensity.toFixed(3)}|${uiScale.toFixed(3)}`;
  if (cachedShadowCanvas && cachedShadowKey === key) {
    return { canvas: cachedShadowCanvas, pad: cachedShadowPad };
  }

  try {
    const pad = Math.ceil(110 * uiScale);
    const c = makeScratchCanvas(wR + pad * 2, hR + pad * 2);
    const g = c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    if (!g) return null;

    g.clearRect(0, 0, c.width, c.height);
    g.save();
    g.shadowColor = `rgba(0, 0, 0, ${(0.58 * shadowIntensity).toFixed(3)})`;
    g.shadowBlur = 56 * uiScale * shadowIntensity;
    g.shadowOffsetY = 22 * uiScale * shadowIntensity;
    g.fillStyle = '#0A0C12';
    g.beginPath();
    g.roundRect(pad, pad, wR, hR, radiusPx);
    g.fill();
    g.restore();

    cachedShadowKey = key;
    cachedShadowCanvas = c;
    cachedShadowPad = pad;
    return { canvas: c, pad };
  } catch {
    return null;
  }
}

export function drawWindowChromeHeader(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  style: WindowFrameStyle,
  title: string,
  x: number,
  y: number,
  width: number,
  headerHeight: number,
  scaleFactor: number
): void {
  if (style === 'none' || style === 'minimal-border' || headerHeight <= 0) return;

  const isLight = style === 'macos-light';
  ctx.fillStyle = isLight ? '#ECEEF3' : '#141722';
  ctx.fillRect(x, y, width, headerHeight);

  ctx.fillStyle = isLight ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.08)';
  ctx.fillRect(x, y + headerHeight - Math.max(1, scaleFactor), width, Math.max(1, scaleFactor));

  if (style === 'macos-dark' || style === 'macos-light') {
    const dotR = headerHeight * 0.17;
    const startX = x + headerHeight * 0.58;
    const cy = y + headerHeight * 0.5;
    const gap = dotR * 3.2;
    const dots = ['#FF5F56', '#FFBD2E', '#27C93F'];
    dots.forEach((col, idx) => {
      ctx.beginPath();
      ctx.arc(startX + idx * gap, cy, dotR, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
    });
  } else if (style === 'windows-dark') {
    const cy = y + headerHeight * 0.5;
    const rightX = x + width - headerHeight * 0.7;
    const sz = headerHeight * 0.24;
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = Math.max(1.2, 1.4 * scaleFactor);
    ctx.beginPath();
    ctx.moveTo(rightX - sz / 2, cy - sz / 2);
    ctx.lineTo(rightX + sz / 2, cy + sz / 2);
    ctx.moveTo(rightX + sz / 2, cy - sz / 2);
    ctx.lineTo(rightX - sz / 2, cy + sz / 2);
    ctx.stroke();
    const maxX = rightX - headerHeight * 1.1;
    ctx.strokeRect(maxX - sz / 2, cy - sz / 2, sz, sz);
    const minX = maxX - headerHeight * 1.1;
    ctx.beginPath();
    ctx.moveTo(minX - sz / 2, cy);
    ctx.lineTo(minX + sz / 2, cy);
    ctx.stroke();
  }

  if (title.trim()) {
    ctx.save();
    ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.72)' : 'rgba(241, 245, 249, 0.68)';
    const fontPx = Math.round(headerHeight * 0.39);
    ctx.font = `600 ${fontPx}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, x + width / 2, y + headerHeight / 2);
    ctx.restore();
  }
}

function drawKeystrokeHudPill(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  chords: KeyChordTelemetryEvent[],
  sourceTimeMs: number,
  outW: number,
  outH: number,
  uiScale: number
): void {
  const DISPLAY_WINDOW_MS = 1450;
  let latest: KeyChordTelemetryEvent | null = null;
  for (const c of chords) {
    if (c.timeMs <= sourceTimeMs && sourceTimeMs - c.timeMs <= DISPLAY_WINDOW_MS) {
      latest = c;
    }
  }
  if (!latest) return;

  const age = sourceTimeMs - latest.timeMs;
  const enter = Math.min(1, age / 130);
  const exit =
    age > DISPLAY_WINDOW_MS - 260 ? Math.max(0, (DISPLAY_WINDOW_MS - age) / 260) : 1;
  const alpha = enter * exit;
  const popScale = 0.92 + 0.08 * (1 - Math.pow(1 - enter, 3));

  const fontPx = Math.round(22 * uiScale);
  ctx.save();
  ctx.font = `600 ${fontPx}px "JetBrains Mono", monospace`;
  const textMetrics = ctx.measureText(latest.label);
  const padX = 22 * uiScale;
  const padY = 12 * uiScale;
  const boxW = textMetrics.width + padX * 2;
  const boxH = fontPx + padY * 2;
  const cx = outW / 2;
  const cy = outH - 64 * uiScale - boxH / 2;

  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  ctx.scale(popScale, popScale);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
  ctx.shadowBlur = 22 * uiScale;
  ctx.shadowOffsetY = 8 * uiScale;

  ctx.fillStyle = 'rgba(13, 15, 23, 0.88)';
  ctx.beginPath();
  ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 12 * uiScale);
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = Math.max(1, 1.5 * uiScale);
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(latest.label, 0, 1 * uiScale);
  ctx.restore();
}

function drawWebcamOverlay(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  webcamSource: CanvasImageSource,
  webcamIntrinsicW: number,
  webcamIntrinsicH: number,
  settings: StudioStyleSettings,
  cameraZoomScale: number,
  outW: number,
  outH: number,
  uiScale: number
): void {
  const camCfg = settings.webcam;
  if (!camCfg.enabled || webcamIntrinsicW <= 0 || webcamIntrinsicH <= 0) return;

  const minEdge = Math.min(outW, outH);
  const zoomDuck =
    camCfg.duckOnZoom && cameraZoomScale > 1.65
      ? Math.max(0.76, 1 - (cameraZoomScale - 1.65) * 0.18)
      : 1;

  const baseSize = minEdge * camCfg.size * zoomDuck;
  const boxW = camCfg.shape === 'landscape' ? baseSize * (16 / 10) : baseSize;
  const boxH = baseSize;
  const marginPx = minEdge * camCfg.margin;

  const x =
    camCfg.corner === 'bottom-left' || camCfg.corner === 'top-left'
      ? marginPx
      : outW - marginPx - boxW;
  const y =
    camCfg.corner === 'top-left' || camCfg.corner === 'top-right'
      ? marginPx
      : outH - marginPx - boxH;

  const radius =
    camCfg.shape === 'circle'
      ? Math.min(boxW, boxH) / 2
      : camCfg.shape === 'squircle'
        ? Math.min(boxW, boxH) * 0.24
        : 16 * uiScale;

  ctx.save();
  if (camCfg.duckOnZoom && cameraZoomScale > 2.15) {
    ctx.globalAlpha = 0.85;
  }

  if (camCfg.shadow) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
    ctx.shadowBlur = 24 * uiScale;
    ctx.shadowOffsetY = 9 * uiScale;
    ctx.fillStyle = '#0B0D14';
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, boxH, radius);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, boxW, boxH, radius);
  ctx.clip();

  const coverScale = Math.max(boxW / webcamIntrinsicW, boxH / webcamIntrinsicH);
  const drawW = webcamIntrinsicW * coverScale;
  const drawH = webcamIntrinsicH * coverScale;
  const cx = x + boxW / 2;
  const cy = y + boxH / 2;

  ctx.translate(cx, cy);
  if (camCfg.mirror) ctx.scale(-1, 1);
  ctx.drawImage(webcamSource, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  if (camCfg.borderWidth > 0) {
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, boxH, radius);
    ctx.strokeStyle = camCfg.borderColor;
    ctx.lineWidth = camCfg.borderWidth * uiScale;
    ctx.stroke();
  }

  ctx.restore();
}

export interface RenderedTextOverlayBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  const a = Math.min(1, Math.max(0, alpha));
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) || 0;
    const g = parseInt(clean[1] + clean[1], 16) || 0;
    const b = parseInt(clean[2] + clean[2], 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16) || 0;
    const g = parseInt(clean.slice(2, 4), 16) || 0;
    const b = parseInt(clean.slice(4, 6), 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
  }
  return `rgba(17, 17, 22, ${a.toFixed(3)})`;
}

export function resolveOverlayFontStack(family: OverlayFontFamily): string {
  switch (family) {
    case 'mono':
      return '"JetBrains Mono", Consolas, monospace';
    case 'serif':
      return 'Georgia, "Times New Roman", serif';
    default:
      return '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif';
  }
}

export interface DrawStyledTextBlockParams {
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  id: string;
  text: string;
  centerX: number;
  centerY: number;
  fontSizePx: number;
  fontWeight: number;
  fontFamily: OverlayFontFamily;
  textAlign: 'left' | 'center' | 'right';
  color: string;
  backplate: OverlayBackplateStyle;
  backgroundColor: string;
  backgroundOpacity: number;
  shadow: boolean;
  uiScale: number;
  opacity?: number;
  scale?: number;
  offsetY?: number;
  isSelected?: boolean;
}

/**
 * Shared studio multi-line On-Screen Text renderer used across both Video Editor/Exporter
 * and Screenshot/Code Snapshot Studio. Returns pixel bounding box for click & drag hit-testing.
 */
export function drawStyledTextOverlayBlock(
  params: DrawStyledTextBlockParams
): RenderedTextOverlayBox {
  const {
    ctx,
    id,
    text,
    centerX,
    centerY,
    fontSizePx,
    fontWeight,
    fontFamily,
    textAlign,
    color,
    backplate,
    backgroundColor,
    backgroundOpacity,
    shadow,
    uiScale,
    opacity = 1,
    scale = 1,
    offsetY = 0,
    isSelected = false,
  } = params;

  const rawLines = (text || 'Text').split(/\r?\n/);
  const lines = rawLines.length > 0 ? rawLines : ['Text'];
  const fontPx = Math.max(12, Math.round(fontSizePx));
  const lineHeight = Math.round(fontPx * 1.28);

  ctx.save();
  ctx.font = `${fontWeight} ${fontPx}px ${resolveOverlayFontStack(fontFamily)}`;

  let maxLineW = 0;
  for (const line of lines) {
    const w = ctx.measureText(line || ' ').width;
    if (w > maxLineW) maxLineW = w;
  }

  const hasBox = backplate !== 'none';
  const padX = hasBox ? Math.round(fontPx * (backplate === 'pill' ? 0.72 : 0.56)) : Math.round(8 * uiScale);
  const padY = hasBox ? Math.round(fontPx * (backplate === 'pill' ? 0.36 : 0.34)) : Math.round(6 * uiScale);
  const textBlockH = lines.length * lineHeight;
  const boxW = Math.max(32 * uiScale, maxLineW + padX * 2);
  const boxH = Math.max(24 * uiScale, textBlockH + padY * 2);

  const drawCenterY = centerY + offsetY;

  ctx.globalAlpha = Math.min(1, Math.max(0, opacity));
  ctx.translate(centerX, drawCenterY);
  if (Math.abs(scale - 1) > 0.001) {
    ctx.scale(scale, scale);
  }

  const left = -boxW / 2;
  const top = -boxH / 2;

  if (hasBox) {
    ctx.save();
    if (shadow) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
      ctx.shadowBlur = 22 * uiScale;
      ctx.shadowOffsetY = 7 * uiScale;
    }
    const radius =
      backplate === 'pill'
        ? Math.min(boxW, boxH) / 2
        : Math.max(8 * uiScale, Math.round(fontPx * 0.34));

    ctx.fillStyle = hexToRgba(
      backgroundColor || (backplate === 'solid-accent' ? '#0A84FF' : '#111116'),
      backplate === 'solid-accent' ? Math.max(0.9, backgroundOpacity) : backgroundOpacity
    );
    ctx.beginPath();
    ctx.roundRect(left, top, boxW, boxH, radius);
    ctx.fill();

    ctx.shadowColor = 'transparent';
    if (backplate === 'glass-dark' || backplate === 'pill') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = Math.max(1, 1.3 * uiScale);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Draw multi-line text
  ctx.save();
  if (!hasBox && shadow) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
    ctx.shadowBlur = 16 * uiScale;
    ctx.shadowOffsetY = 4 * uiScale;
  }
  ctx.fillStyle = color || '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.textAlign = textAlign;

  const anchorX =
    textAlign === 'left'
      ? left + padX
      : textAlign === 'right'
        ? left + boxW - padX
        : 0;

  const firstLineY = top + padY + lineHeight / 2;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], anchorX, firstLineY + i * lineHeight);
  }
  ctx.restore();

  // Interactive selection outline in preview (never drawn during export)
  if (isSelected) {
    const selPad = Math.max(4, 5 * uiScale);
    ctx.save();
    ctx.strokeStyle = '#0A84FF';
    ctx.lineWidth = Math.max(1.5, 2 * uiScale);
    ctx.setLineDash([5 * uiScale, 4 * uiScale]);
    ctx.strokeRect(left - selPad, top - selPad, boxW + selPad * 2, boxH + selPad * 2);
    ctx.setLineDash([]);

    const handleR = Math.max(3.5, 4.5 * uiScale);
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0A84FF';
    const corners = [
      [left - selPad, top - selPad],
      [left + boxW + selPad, top - selPad],
      [left - selPad, top + boxH + selPad],
      [left + boxW + selPad, top + boxH + selPad],
    ];
    for (const [hx, hy] of corners) {
      ctx.beginPath();
      ctx.arc(hx, hy, handleR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();

  return {
    id,
    x: centerX - (boxW * scale) / 2,
    y: drawCenterY - (boxH * scale) / 2,
    w: boxW * scale,
    h: boxH * scale,
  };
}

function computeTextAnimationEnvelope(
  seg: TextOverlaySegment,
  outputTimeMs: number,
  uiScale: number
): { opacity: number; scale: number; offsetY: number } {
  if (seg.animation === 'none') {
    return { opacity: 1, scale: 1, offsetY: 0 };
  }

  const elapsedIn = Math.max(0, outputTimeMs - seg.startMs);
  const remainOut = Math.max(0, seg.endMs - outputTimeMs);
  const inDur = seg.animation === 'pop-spring' ? 280 : 220;
  const outDur = 170;

  let opacity = 1;
  let scale = 1;
  let offsetY = 0;

  if (elapsedIn < inDur) {
    const u = elapsedIn / inDur;
    const easeOut = 1 - Math.pow(1 - u, 3);
    opacity = Math.min(1, u * 1.45);
    if (seg.animation === 'slide-up') {
      offsetY = (1 - easeOut) * 24 * uiScale;
    } else if (seg.animation === 'pop-spring') {
      // Damped overshoot spring curve: 0.84 -> 1.03 -> 1.00
      const spring = 1 - Math.exp(-6.2 * u) * Math.cos(8.5 * u);
      scale = 0.84 + 0.16 * spring;
    }
  }

  if (remainOut < outDur) {
    const u = remainOut / outDur;
    const ease = u * u;
    opacity *= ease;
    if (seg.animation === 'slide-up') {
      offsetY -= (1 - ease) * 12 * uiScale;
    } else if (seg.animation === 'pop-spring') {
      scale *= 0.94 + 0.06 * ease;
    }
  }

  return { opacity, scale, offsetY };
}

export interface StudioFrameLayoutInfo {
  outW: number;
  outH: number;
  baseVideoX: number;
  baseVideoY: number;
  baseVideoW: number;
  baseVideoH: number;
  camera: CameraFrameState;
  renderedTextBoxes: RenderedTextOverlayBox[];
}

export interface RenderStudioFrameParams {
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  outW: number;
  outH: number;
  videoSource: CanvasImageSource | null;
  sourceWidth: number;
  sourceHeight: number;
  webcamSource?: CanvasImageSource | null;
  webcamWidth?: number;
  webcamHeight?: number;
  wallpaperImage?: HTMLImageElement | ImageBitmap | null;
  settings: StudioStyleSettings;
  camera: CameraFrameState;
  cursor: SmoothedCursorSample;
  clicks: ClickRippleInstance[];
  keyChords: KeyChordTelemetryEvent[];
  sourceTimeMs: number;
  outputTimeMs?: number;
  textOverlays?: TextOverlaySegment[];
  selectedTextId?: string | null;
  showCageDebug?: boolean;
  /** When true (during interactive Free-Crop editing), draws the full uncropped video frame at 1x */
  ignoreCrop?: boolean;
}

/**
 * Pure, frame-deterministic studio compositor used identically by:
 * 1) Real-time 60fps interactive Studio Canvas preview
 * 2) High-speed streaming WebCodecs MP4 & WebM exporter (with pre-baked backdrop & shadow sprites)
 */
export function renderStudioFrame(params: RenderStudioFrameParams): StudioFrameLayoutInfo {
  const {
    ctx,
    outW,
    outH,
    videoSource,
    sourceWidth,
    sourceHeight,
    webcamSource,
    webcamWidth = 0,
    webcamHeight = 0,
    wallpaperImage,
    settings,
    camera,
    cursor,
    clicks,
    keyChords,
    sourceTimeMs,
    outputTimeMs = sourceTimeMs,
    textOverlays = [],
    selectedTextId = null,
    showCageDebug = false,
    ignoreCrop = false,
  } = params;

  const uiScale = Math.min(outW, outH) / 1080;

  // 1. Pre-baked Background Stage (0.1ms GPU blit vs 10ms radial+blur+grain recompute)
  const bgSprite = getCachedBackdrop(settings.background, outW, outH, wallpaperImage);
  if (bgSprite) {
    ctx.drawImage(bgSprite as CanvasImageSource, 0, 0, outW, outH);
  } else {
    drawBackgroundStage(ctx, settings.background, outW, outH, wallpaperImage);
  }

  // 2. Compute resting card + video geometry around the CROPPED video region so padding starts right from the crop
  const cropRect = getCroppedSourceRect(
    sourceWidth,
    sourceHeight,
    ignoreCrop ? ZERO_VIDEO_CROP : settings.crop
  );
  const activeCrop = cropRect.crop;
  const croppedActive = isVideoCropped(activeCrop);

  const padPx = Math.min(outW, outH) * settings.padding;
  const availW = Math.max(64, outW - padPx * 2);
  const availH = Math.max(64, outH - padPx * 2);

  const hasHeader =
    settings.windowFrame === 'macos-dark' ||
    settings.windowFrame === 'macos-light' ||
    settings.windowFrame === 'windows-dark';
  const headerH = hasHeader ? Math.round(34 * uiScale) : 0;

  const videoAspect = Math.max(0.15, cropRect.sw / Math.max(1, cropRect.sh));
  let baseVideoW = availW;
  let baseVideoH = baseVideoW / videoAspect;
  if (baseVideoH + headerH > availH) {
    baseVideoH = Math.max(48, availH - headerH);
    baseVideoW = baseVideoH * videoAspect;
  }

  const cardW = Math.round(baseVideoW);
  const cardH = Math.round(baseVideoH + headerH);
  const cardX = Math.round((outW - cardW) / 2);
  const cardY = Math.round((outH - cardH) / 2);
  const baseVideoX = cardX;
  const baseVideoY = cardY + headerH;
  const radiusPx = settings.padding <= 0.002 ? 0 : settings.cornerRadius * uiScale;

  // Map camera focal point from uncropped source space into the cropped video frame
  const S = ignoreCrop ? 1 : Math.max(1, camera.scale);
  const rawCamCenterX = (camera.centerX - activeCrop.left) / cropRect.cropW;
  const rawCamCenterY = (camera.centerY - activeCrop.top) / cropRect.cropH;
  const effCenterX = S <= 1.0001 ? 0.5 : clampViewportCenter(rawCamCenterX, S);
  const effCenterY = S <= 1.0001 ? 0.5 : clampViewportCenter(rawCamCenterY, S);
  const effectiveCamera: CameraFrameState = ignoreCrop
    ? { ...camera, scale: 1, centerX: 0.5, centerY: 0.5 }
    : { ...camera, scale: S, centerX: effCenterX, centerY: effCenterY };

  const focusX = baseVideoX + effCenterX * baseVideoW;
  const focusY = baseVideoY + effCenterY * baseVideoH;

  // 3. Camera zoom & pan transform
  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.scale(S, S);
  ctx.translate(-focusX, -focusY);

  // Pre-baked Gaussian elevation shadow sprite (avoids 56px Gaussian blur on every frame!)
  if (settings.shadowIntensity > 0.01 && settings.padding > 0.004) {
    const shadowSprite = getCachedCardShadow(
      cardW,
      cardH,
      radiusPx,
      settings.shadowIntensity,
      uiScale
    );
    if (shadowSprite) {
      ctx.drawImage(
        shadowSprite.canvas as CanvasImageSource,
        cardX - shadowSprite.pad,
        cardY - shadowSprite.pad
      );
    }
  }

  // Clipped window card (header + video)
  ctx.save();
  if (radiusPx > 0.5) {
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, radiusPx);
    ctx.clip();
  }

  if (hasHeader) {
    drawWindowChromeHeader(
      ctx,
      settings.windowFrame,
      settings.windowTitle,
      cardX,
      cardY,
      cardW,
      headerH,
      uiScale
    );
  }

  if (videoSource) {
    const camVelPxX = (camera.velX / cropRect.cropW) * baseVideoW * 16.6;
    const camVelPxY = (camera.velY / cropRect.cropH) * baseVideoH * 16.6;
    const camSpeed = Math.hypot(camVelPxX, camVelPxY);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = S > 1.25 ? 'high' : 'medium';
    if (croppedActive) {
      ctx.drawImage(
        videoSource,
        cropRect.sx,
        cropRect.sy,
        cropRect.sw,
        cropRect.sh,
        baseVideoX,
        baseVideoY,
        cardW,
        cardH - headerH
      );
    } else {
      ctx.drawImage(videoSource, baseVideoX, baseVideoY, cardW, cardH - headerH);
    }

    if (!ignoreCrop && settings.motionBlur > 0.05 && camSpeed > 8) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.28, settings.motionBlur * 0.35);
      if (croppedActive) {
        ctx.drawImage(
          videoSource,
          cropRect.sx,
          cropRect.sy,
          cropRect.sw,
          cropRect.sh,
          baseVideoX + camVelPxX * 0.35 * settings.motionBlur,
          baseVideoY + camVelPxY * 0.35 * settings.motionBlur,
          cardW,
          cardH - headerH
        );
      } else {
        ctx.drawImage(
          videoSource,
          baseVideoX + camVelPxX * 0.35 * settings.motionBlur,
          baseVideoY + camVelPxY * 0.35 * settings.motionBlur,
          cardW,
          cardH - headerH
        );
      }
      ctx.restore();
    }
  } else {
    ctx.fillStyle = '#111420';
    ctx.fillRect(baseVideoX, baseVideoY, cardW, cardH - headerH);
  }

  ctx.restore(); // end card clip

  // Specular 1px inset border on card
  if (settings.insetBorderOpacity > 0.01 && settings.padding > 0.002) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, radiusPx);
    ctx.strokeStyle = `rgba(255, 255, 255, ${settings.insetBorderOpacity.toFixed(3)})`;
    ctx.lineWidth = Math.max(1 / S, (1.4 * uiScale) / S);
    ctx.stroke();
    ctx.restore();
  }

  // 4 & 5. Click ripples & Studio vector cursor mapped into cropped video space
  const mapNormToStage = (nx: number, ny: number) => ({
    x: baseVideoX + ((nx - activeCrop.left) / cropRect.cropW) * cardW,
    y: baseVideoY + ((ny - activeCrop.top) / cropRect.cropH) * (cardH - headerH),
  });

  // When cropped, clip ripples & cursor cleanly to the visible video card so cursor over cropped-out taskbar never floats over background padding
  if (croppedActive) {
    ctx.save();
    ctx.beginPath();
    if (radiusPx > 0.5) {
      ctx.roundRect(cardX, cardY, cardW, cardH, radiusPx);
    } else {
      ctx.rect(baseVideoX, baseVideoY, cardW, cardH - headerH);
    }
    ctx.clip();
  }

  if (settings.clickRipple) {
    const rippleBasePx = (34 * uiScale * settings.clickRingSize) / Math.pow(S, 0.25);
    drawClickRipples(
      ctx,
      clicks,
      sourceTimeMs,
      mapNormToStage,
      rippleBasePx,
      settings.clickRippleColor
    );
  }

  if (settings.showCustomCursor && !settings.osCursorBakedInVideo) {
    const cursorPos = mapNormToStage(cursor.x, cursor.y);
    const cursorScalePx = (1.15 * uiScale * settings.cursorSize) / Math.pow(S, 0.28);
    drawStudioVectorCursor(ctx, {
      sample: cursor,
      stageX: cursorPos.x,
      stageY: cursorPos.y,
      baseScalePx: cursorScalePx,
      skin: settings.cursorSkin,
      enableSway: settings.cursorSway,
      enableShadow: settings.cursorShadow,
      hideIdle: settings.hideIdleCursor,
      motionBlurAmount: settings.motionBlur,
      stageWidth: cardW,
      stageHeight: cardH - headerH,
    });
  }

  if (croppedActive) {
    ctx.restore();
  }

  if (showCageDebug && S > 1.05) {
    const cw = camera.cageWidth * cardW;
    const ch = camera.cageHeight * (cardH - headerH);
    ctx.save();
    ctx.strokeStyle = 'rgba(37, 208, 230, 0.65)';
    ctx.setLineDash([6 / S, 4 / S]);
    ctx.lineWidth = 1.5 / S;
    ctx.strokeRect(focusX - cw / 2, focusY - ch / 2, cw, ch);
    ctx.restore();
  }

  ctx.restore(); // end camera zoom/pan transform

  // 6. Screen-space Keystroke / Shortcut Pill
  if (settings.showKeystrokes && keyChords.length > 0) {
    drawKeystrokeHudPill(ctx, keyChords, sourceTimeMs, outW, outH, uiScale);
  }

  // 7. Screen-space Webcam PiP overlay
  if (webcamSource && webcamWidth > 0 && webcamHeight > 0) {
    drawWebcamOverlay(
      ctx,
      webcamSource,
      webcamWidth,
      webcamHeight,
      settings,
      S,
      outW,
      outH,
      uiScale
    );
  }

  // 8. Timed On-Screen Text Overlays (Titles, Callouts & Lower-Thirds)
  const renderedTextBoxes: RenderedTextOverlayBox[] = [];
  if (textOverlays.length > 0) {
    for (const seg of textOverlays) {
      if (outputTimeMs < seg.startMs || outputTimeMs > seg.endMs) continue;
      if (!seg.text && selectedTextId !== seg.id) continue;

      const anim = computeTextAnimationEnvelope(seg, outputTimeMs, uiScale);
      const box = drawStyledTextOverlayBlock({
        ctx,
        id: seg.id,
        text: seg.text || 'Text',
        centerX: seg.x * outW,
        centerY: seg.y * outH,
        fontSizePx: seg.fontSize * uiScale,
        fontWeight: seg.fontWeight,
        fontFamily: seg.fontFamily,
        textAlign: seg.textAlign,
        color: seg.color,
        backplate: seg.backplate,
        backgroundColor: seg.backgroundColor,
        backgroundOpacity: seg.backgroundOpacity,
        shadow: seg.shadow,
        uiScale,
        opacity: anim.opacity,
        scale: anim.scale,
        offsetY: anim.offsetY,
        isSelected: selectedTextId === seg.id,
      });
      renderedTextBoxes.push(box);
    }
  }

  return {
    outW,
    outH,
    baseVideoX,
    baseVideoY,
    baseVideoW: cardW,
    baseVideoH: cardH - headerH,
    camera: effectiveCamera,
    renderedTextBoxes,
  };
}
