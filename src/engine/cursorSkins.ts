import type { CursorShape, CursorSkinId } from '../shared/types';
import type { ClickRippleInstance, SmoothedCursorSample } from './spring';

interface SkinPalette {
  fill: string;
  stroke: string;
  accent: string;
}

const SKIN_PALETTES: Record<CursorSkinId, SkinPalette> = {
  'studio-dark': {
    fill: '#141417',
    stroke: '#FFFFFF',
    accent: '#0A84FF',
  },
  'macos-sleek': {
    fill: '#000000',
    stroke: '#FFFFFF',
    accent: '#0A84FF',
  },
  'arctic-white': {
    fill: '#FFFFFF',
    stroke: '#111113',
    accent: '#0A84FF',
  },
  'edsimz-coral': {
    fill: '#0A84FF',
    stroke: '#FFFFFF',
    accent: '#64D2FF',
  },
};

/**
 * Draws expanding radial shockwave + pulse ring for clicks near `timeMs`.
 */
export function drawClickRipples(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  clicks: ClickRippleInstance[],
  timeMs: number,
  mapNormToStage: (nx: number, ny: number) => { x: number; y: number },
  baseRadiusPx: number,
  color: string
): void {
  const RIPPLE_DURATION_MS = 460;

  for (const click of clicks) {
    const elapsed = timeMs - click.timeMs;
    if (elapsed < 0 || elapsed > RIPPLE_DURATION_MS) continue;

    const u = elapsed / RIPPLE_DURATION_MS;
    const easeOut = 1 - Math.pow(1 - u, 3);
    const fade = Math.pow(1 - u, 1.85);
    const pt = mapNormToStage(click.x, click.y);

    ctx.save();
    // Outer shockwave ring
    const outerR = baseRadiusPx * (0.35 + easeOut * 1.45);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, outerR, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.globalAlpha = fade * 0.85;
    ctx.lineWidth = Math.max(1.5, baseRadiusPx * 0.11 * (1 - u * 0.5));
    ctx.stroke();

    // Inner soft core glow
    if (u < 0.55) {
      const coreFade = 1 - u / 0.55;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, baseRadiusPx * (0.2 + u * 0.55), 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.globalAlpha = coreFade * 0.28;
      ctx.fill();
    }
    ctx.restore();
  }
}

function traceArrowPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  sleek: boolean
): void {
  ctx.beginPath();
  if (sleek) {
    // Sleek rounded studio arrow (hotspot at 0, 0)
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 23.5);
    ctx.lineTo(6.2, 18.2);
    ctx.lineTo(10.4, 26.8);
    ctx.lineTo(13.8, 25.1);
    ctx.lineTo(9.6, 16.6);
    ctx.lineTo(17.2, 16.2);
    ctx.closePath();
  } else {
    // Classic precision studio pointer (hotspot at 0, 0)
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 24.5);
    ctx.lineTo(6.8, 18.8);
    ctx.lineTo(17.8, 18.8);
    ctx.closePath();
  }
}

function tracePointerHandPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
): void {
  // Clean geometric pointing hand with fingertip hotspot at (0, 0)
  ctx.beginPath();
  ctx.moveTo(-2.2, 1.5);
  ctx.arc(0, 1.5, 2.2, Math.PI, 0, false);
  ctx.lineTo(2.2, 10.5);
  ctx.arc(4.3, 10.5, 2.1, Math.PI, 0, false);
  ctx.lineTo(6.4, 11.8);
  ctx.arc(8.4, 11.8, 2.0, Math.PI, 0, false);
  ctx.lineTo(10.4, 13.2);
  ctx.arc(12.2, 13.2, 1.8, Math.PI, 0, false);
  ctx.lineTo(14.0, 18.5);
  ctx.quadraticCurveTo(14.0, 25.0, 7.5, 25.5);
  ctx.lineTo(2.0, 25.5);
  ctx.quadraticCurveTo(-3.2, 25.5, -5.8, 19.5);
  ctx.lineTo(-9.2, 13.8);
  ctx.quadraticCurveTo(-10.2, 11.6, -8.2, 10.6);
  ctx.quadraticCurveTo(-6.4, 9.8, -4.6, 12.2);
  ctx.lineTo(-2.2, 15.0);
  ctx.closePath();
}

function drawSingleCursorGlyph(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  shape: CursorShape,
  skin: CursorSkinId,
  timeMs: number
): void {
  const palette = SKIN_PALETTES[skin];
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (shape === 'text') {
    // High-contrast typographic I-beam centered at (0, 0)
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(-5, -11);
    ctx.lineTo(5, -11);
    ctx.moveTo(0, -11);
    ctx.lineTo(0, 11);
    ctx.moveTo(-5, 11);
    ctx.lineTo(5, 11);
    ctx.stroke();

    ctx.strokeStyle = palette.fill;
    ctx.lineWidth = 2.1;
    ctx.stroke();
    return;
  }

  if (shape === 'crosshair') {
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-11, 0);
    ctx.lineTo(11, 0);
    ctx.moveTo(0, -11);
    ctx.lineTo(0, 11);
    ctx.stroke();

    ctx.strokeStyle = palette.fill;
    ctx.lineWidth = 2;
    ctx.stroke();
    return;
  }

  if (shape === 'ew-resize' || shape === 'ns-resize' || shape === 'move') {
    ctx.save();
    if (shape === 'ns-resize') ctx.rotate(Math.PI / 2);
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-11, 0);
    ctx.lineTo(11, 0);
    ctx.moveTo(-6, -5);
    ctx.lineTo(-11, 0);
    ctx.lineTo(-6, 5);
    ctx.moveTo(6, -5);
    ctx.lineTo(11, 0);
    ctx.lineTo(6, 5);
    ctx.stroke();

    ctx.strokeStyle = palette.fill;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (shape === 'wait') {
    const angle = (timeMs * 0.008) % (Math.PI * 2);
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fillStyle = palette.fill;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = palette.stroke;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 6.2, angle, angle + Math.PI * 1.35);
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    return;
  }

  if (shape === 'pointer' || shape === 'grab' || shape === 'grabbing') {
    tracePointerHandPath(ctx);
    ctx.fillStyle = palette.fill;
    ctx.fill();
    ctx.lineWidth = 2.1;
    ctx.strokeStyle = palette.stroke;
    ctx.stroke();
    return;
  }

  // Default & fallback crisp vector arrow
  traceArrowPath(ctx, skin === 'macos-sleek');
  ctx.fillStyle = palette.fill;
  ctx.fill();
  ctx.lineWidth = 2.15;
  ctx.strokeStyle = palette.stroke;
  ctx.stroke();
}

export interface DrawVectorCursorParams {
  sample: SmoothedCursorSample;
  stageX: number;
  stageY: number;
  baseScalePx: number;
  skin: CursorSkinId;
  enableSway: boolean;
  enableShadow: boolean;
  hideIdle: boolean;
  motionBlurAmount: number;
  stageWidth: number;
  stageHeight: number;
}

/**
 * Renders the studio vector cursor with optional directional motion-blur sub-samples,
 * sway rotation around hotspot (0, 0), click press-compression, and elevation drop shadow.
 */
export function drawStudioVectorCursor(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  params: DrawVectorCursorParams
): void {
  const {
    sample,
    stageX,
    stageY,
    baseScalePx,
    skin,
    enableSway,
    enableShadow,
    hideIdle,
    motionBlurAmount,
    stageWidth,
    stageHeight,
  } = params;

  const alpha = hideIdle ? sample.idleAlpha : 1;
  if (alpha <= 0.01) return;

  const finalScale = baseScalePx * sample.pressScale;
  const rotation = enableSway ? sample.swayRad : 0;

  // Directional velocity trail (subtle motion blur when cursor sweeps fast)
  const velPxX = sample.vx * stageWidth * 16.6;
  const velPxY = sample.vy * stageHeight * 16.6;
  const speedPx = Math.hypot(velPxX, velPxY);

  if (motionBlurAmount > 0.02 && speedPx > 10) {
    const ghostSteps = 3;
    for (let g = ghostSteps; g >= 1; g--) {
      const frac = (g / (ghostSteps + 1)) * motionBlurAmount * 0.85;
      ctx.save();
      ctx.globalAlpha = alpha * (0.14 / g) * motionBlurAmount;
      ctx.translate(stageX - velPxX * frac, stageY - velPxY * frac);
      ctx.rotate(rotation);
      ctx.scale(finalScale, finalScale);
      drawSingleCursorGlyph(ctx, sample.cursor, skin, sample.timeMs);
      ctx.restore();
    }
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(stageX, stageY);
  ctx.rotate(rotation);
  ctx.scale(finalScale, finalScale);

  if (enableShadow) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.46)';
    ctx.shadowBlur = 11 * finalScale;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 4.5 * finalScale;
  }

  drawSingleCursorGlyph(ctx, sample.cursor, skin, sample.timeMs);
  ctx.restore();
}
