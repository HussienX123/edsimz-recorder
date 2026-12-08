import type {
  AspectRatioPreset,
  BackgroundConfig,
  ExportOptions,
  KeyChordTelemetryEvent,
  StudioStyleSettings,
  WindowFrameStyle,
} from '../shared/types';
import type { CameraFrameState } from './cameraCage';
import { drawClickRipples, drawStudioVectorCursor } from './cursorSkins';
import type { ClickRippleInstance, SmoothedCursorSample } from './spring';

export function computeOutputDimensions(
  aspectRatio: AspectRatioPreset,
  resolution: ExportOptions['resolution'],
  sourceWidth: number,
  sourceHeight: number
): { width: number; height: number } {
  const targetLongEdge =
    resolution === '4k'
      ? 3840
      : resolution === '1440p'
        ? 2560
        : resolution === '1080p'
          ? 1920
          : 1280;

  let ratio = sourceWidth / Math.max(1, sourceHeight);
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
      ratio = sourceWidth / Math.max(1, sourceHeight);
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

export interface StudioFrameLayoutInfo {
  outW: number;
  outH: number;
  baseVideoX: number;
  baseVideoY: number;
  baseVideoW: number;
  baseVideoH: number;
  camera: CameraFrameState;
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
  showCageDebug?: boolean;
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
    showCageDebug = false,
  } = params;

  const uiScale = Math.min(outW, outH) / 1080;

  // 1. Pre-baked Background Stage (0.1ms GPU blit vs 10ms radial+blur+grain recompute)
  const bgSprite = getCachedBackdrop(settings.background, outW, outH, wallpaperImage);
  if (bgSprite) {
    ctx.drawImage(bgSprite as CanvasImageSource, 0, 0, outW, outH);
  } else {
    drawBackgroundStage(ctx, settings.background, outW, outH, wallpaperImage);
  }

  // 2. Compute resting card + video geometry inside padded stage
  const padPx = Math.min(outW, outH) * settings.padding;
  const availW = Math.max(64, outW - padPx * 2);
  const availH = Math.max(64, outH - padPx * 2);

  const hasHeader =
    settings.windowFrame === 'macos-dark' ||
    settings.windowFrame === 'macos-light' ||
    settings.windowFrame === 'windows-dark';
  const headerH = hasHeader ? Math.round(34 * uiScale) : 0;

  const videoAspect = Math.max(0.2, sourceWidth / Math.max(1, sourceHeight));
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

  // Focal point in base composition coordinates
  const S = Math.max(1, camera.scale);
  const focusX = baseVideoX + camera.centerX * baseVideoW;
  const focusY = baseVideoY + camera.centerY * baseVideoH;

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
    const camVelPxX = camera.velX * baseVideoW * 16.6;
    const camVelPxY = camera.velY * baseVideoH * 16.6;
    const camSpeed = Math.hypot(camVelPxX, camVelPxY);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = S > 1.25 ? 'high' : 'medium';
    ctx.drawImage(videoSource, baseVideoX, baseVideoY, cardW, cardH - headerH);

    if (settings.motionBlur > 0.05 && camSpeed > 8) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.28, settings.motionBlur * 0.35);
      ctx.drawImage(
        videoSource,
        baseVideoX + camVelPxX * 0.35 * settings.motionBlur,
        baseVideoY + camVelPxY * 0.35 * settings.motionBlur,
        cardW,
        cardH - headerH
      );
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

  // 4. Click ripples
  const mapNormToStage = (nx: number, ny: number) => ({
    x: baseVideoX + nx * cardW,
    y: baseVideoY + ny * (cardH - headerH),
  });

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

  // 5. Studio high-DPI vector cursor overlay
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

  return {
    outW,
    outH,
    baseVideoX,
    baseVideoY,
    baseVideoW: cardW,
    baseVideoH: cardH - headerH,
    camera,
  };
}
