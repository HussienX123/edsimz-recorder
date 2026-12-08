import type {
  SnapshotAnnotation,
  SnapshotCodeTheme,
  SnapshotStudioSettings,
} from '../shared/types';
import {
  drawBackgroundStage,
  drawStyledTextOverlayBlock,
  drawWindowChromeHeader,
  type RenderedTextOverlayBox,
} from './compositor';

export interface CodeThemePalette {
  name: string;
  cardBg: string;
  headerStyle: 'dark' | 'light';
  lineNumber: string;
  plain: string;
  keyword: string;
  func: string;
  string: string;
  number: string;
  comment: string;
  type: string;
}

export const CODE_THEMES: Record<SnapshotCodeTheme, CodeThemePalette> = {
  'tokyo-night': {
    name: 'Tokyo Night',
    cardBg: '#1A1B26',
    headerStyle: 'dark',
    lineNumber: '#4B527E',
    plain: '#C0CAF5',
    keyword: '#BB9AF7',
    func: '#7AA2F7',
    string: '#9ECE6A',
    number: '#FF9E64',
    comment: '#565F89',
    type: '#2AC3DE',
  },
  catppuccin: {
    name: 'Catppuccin',
    cardBg: '#1E1E2E',
    headerStyle: 'dark',
    lineNumber: '#585B70',
    plain: '#CDD6F4',
    keyword: '#CBA6F7',
    func: '#89B4FA',
    string: '#A6E3A1',
    number: '#FAB387',
    comment: '#6C7086',
    type: '#94E2D5',
  },
  'github-dark': {
    name: 'GitHub Dark',
    cardBg: '#0D1117',
    headerStyle: 'dark',
    lineNumber: '#484F58',
    plain: '#E6EDF3',
    keyword: '#FF7B72',
    func: '#D2A8FF',
    string: '#A5D6FF',
    number: '#79C0FF',
    comment: '#8B949E',
    type: '#FFA657',
  },
  dracula: {
    name: 'Dracula',
    cardBg: '#282A36',
    headerStyle: 'dark',
    lineNumber: '#6272A4',
    plain: '#F8F8F2',
    keyword: '#FF79C6',
    func: '#50FA7B',
    string: '#F1FA8C',
    number: '#BD93F9',
    comment: '#6272A4',
    type: '#8BE9FD',
  },
  nord: {
    name: 'Nord Polar',
    cardBg: '#2E3440',
    headerStyle: 'dark',
    lineNumber: '#4C566A',
    plain: '#ECEFF4',
    keyword: '#81A1C1',
    func: '#88C0D0',
    string: '#A3BE8C',
    number: '#B48EAD',
    comment: '#616E88',
    type: '#8FBCBB',
  },
  daylight: {
    name: 'Daylight',
    cardBg: '#F8FAFC',
    headerStyle: 'light',
    lineNumber: '#94A3B8',
    plain: '#0F172A',
    keyword: '#CF222E',
    func: '#8250DF',
    string: '#0A3069',
    number: '#0550AE',
    comment: '#64748B',
    type: '#116329',
  },
};

const KEYWORDS = new Set([
  'import',
  'from',
  'export',
  'default',
  'function',
  'return',
  'const',
  'let',
  'var',
  'if',
  'else',
  'for',
  'while',
  'await',
  'async',
  'class',
  'interface',
  'type',
  'extends',
  'implements',
  'new',
  'try',
  'catch',
  'finally',
  'throw',
  'switch',
  'case',
  'break',
  'continue',
  'true',
  'false',
  'null',
  'undefined',
  'def',
  'fn',
  'pub',
  'struct',
  'enum',
  'match',
  'use',
  'mod',
  'impl',
  'select',
  'where',
  'join',
  'insert',
  'update',
  'delete',
]);

interface SyntaxToken {
  text: string;
  kind: 'plain' | 'keyword' | 'func' | 'string' | 'number' | 'comment' | 'type';
}

function tokenizeCodeLine(line: string): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  let i = 0;
  const n = line.length;

  while (i < n) {
    // Single-line comments (// or #)
    if ((line[i] === '/' && line[i + 1] === '/') || line[i] === '#') {
      tokens.push({ text: line.slice(i), kind: 'comment' });
      break;
    }

    // String literals
    const ch = line[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < n) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === ch) {
          j++;
          break;
        }
        j++;
      }
      tokens.push({ text: line.slice(i, j), kind: 'string' });
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) && (i === 0 || !/[a-zA-Z_$]/.test(line[i - 1]))) {
      let j = i;
      while (j < n && /[0-9._xXa-fA-Fn]/.test(line[j])) j++;
      tokens.push({ text: line.slice(i, j), kind: 'number' });
      i = j;
      continue;
    }

    // Identifiers & Keywords
    if (/[a-zA-Z_$]/.test(ch)) {
      let j = i;
      while (j < n && /[a-zA-Z0-9_$]/.test(line[j])) j++;
      const word = line.slice(i, j);
      const nextChar = line[j];
      if (KEYWORDS.has(word) || KEYWORDS.has(word.toLowerCase())) {
        tokens.push({ text: word, kind: 'keyword' });
      } else if (nextChar === '(') {
        tokens.push({ text: word, kind: 'func' });
      } else if (/^[A-Z]/.test(word)) {
        tokens.push({ text: word, kind: 'type' });
      } else {
        tokens.push({ text: word, kind: 'plain' });
      }
      i = j;
      continue;
    }

    // Whitespace & punctuation
    let j = i + 1;
    while (
      j < n &&
      !/[a-zA-Z0-9_$"'`#]/.test(line[j]) &&
      !(line[j] === '/' && line[j + 1] === '/')
    ) {
      j++;
    }
    tokens.push({ text: line.slice(i, j), kind: 'plain' });
    i = j;
  }

  return tokens;
}

/**
 * Renders a crisp syntax-highlighted Code Snapshot card onto an offscreen canvas
 * at the target pixel scale (`1×`, `2×`, or `3×`).
 */
export function renderCodeCardSurface(
  settings: SnapshotStudioSettings,
  pixelScale: number
): HTMLCanvasElement {
  const palette = CODE_THEMES[settings.codeTheme] || CODE_THEMES['tokyo-night'];
  const rawCode = settings.codeText.replace(/\t/g, '  ') || '// Paste your code here';
  const lines = rawCode.split(/\r?\n/).slice(0, 140);

  const fontPx = Math.round(settings.codeFontSize * pixelScale);
  const lineHeight = Math.round(fontPx * 1.62);
  const padX = Math.round(32 * pixelScale);
  const padY = Math.round(26 * pixelScale);

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d')!;
  const fontSpec = `500 ${fontPx}px "JetBrains Mono", Consolas, monospace`;
  mCtx.font = fontSpec;

  const lineNumDigits = Math.max(2, String(lines.length).length);
  const gutterWidth = settings.showLineNumbers
    ? Math.ceil(mCtx.measureText('0'.repeat(lineNumDigits)).width + 26 * pixelScale)
    : 0;

  let maxLinePx = Math.round(340 * pixelScale);
  for (const line of lines) {
    const w = Math.ceil(mCtx.measureText(line).width);
    if (w > maxLinePx) maxLinePx = w;
  }

  const cardW = Math.min(Math.round(2400 * pixelScale), padX * 2 + gutterWidth + maxLinePx + Math.round(14 * pixelScale));
  const cardH = Math.max(Math.round(120 * pixelScale), padY * 2 + lines.length * lineHeight);

  const c = document.createElement('canvas');
  c.width = cardW;
  c.height = cardH;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = palette.cardBg;
  ctx.fillRect(0, 0, cardW, cardH);

  ctx.font = fontSpec;
  ctx.textBaseline = 'middle';

  lines.forEach((line, idx) => {
    const cy = padY + idx * lineHeight + lineHeight * 0.5;

    if (settings.showLineNumbers) {
      ctx.fillStyle = palette.lineNumber;
      ctx.textAlign = 'right';
      ctx.fillText(String(idx + 1), padX + gutterWidth - 18 * pixelScale, cy);
    }

    ctx.textAlign = 'left';
    let cursorX = padX + gutterWidth;
    const tokens = tokenizeCodeLine(line);

    for (const tok of tokens) {
      ctx.fillStyle = palette[tok.kind] || palette.plain;
      ctx.fillText(tok.text, cursorX, cy);
      cursorX += ctx.measureText(tok.text).width;
    }
  });

  return c;
}

function drawChequeredTransparency(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  const cell = 18;
  ctx.fillStyle = '#12151E';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#1A1F2C';
  for (let y = 0; y < height; y += cell) {
    for (let x = ((y / cell) % 2) * cell; x < width; x += cell * 2) {
      ctx.fillRect(x, y, cell, cell);
    }
  }
}

function pixelateRegion(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  blockSize: number
): void {
  const rx = Math.max(0, Math.round(Math.min(x, x + w)));
  const ry = Math.max(0, Math.round(Math.min(y, y + h)));
  const rw = Math.max(4, Math.round(Math.abs(w)));
  const rh = Math.max(4, Math.round(Math.abs(h)));
  const step = Math.max(6, Math.round(blockSize));

  try {
    const imgData = ctx.getImageData(rx, ry, rw, rh);
    const data = imgData.data;
    for (let py = 0; py < rh; py += step) {
      for (let px = 0; px < rw; px += step) {
        const sampleX = Math.min(rw - 1, px + Math.floor(step / 2));
        const sampleY = Math.min(rh - 1, py + Math.floor(step / 2));
        const idx = (sampleY * rw + sampleX) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(rx + px, ry + py, Math.min(step, rw - px), Math.min(step, rh - py));
      }
    }
  } catch {}
}

function drawAnnotationsOnContent(
  ctx: CanvasRenderingContext2D,
  annotations: SnapshotAnnotation[],
  contentX: number,
  contentY: number,
  contentW: number,
  contentH: number,
  uiScale: number
): void {
  let badgeCounter = 1;

  for (const ann of annotations) {
    const x1 = contentX + ann.x1 * contentW;
    const y1 = contentY + ann.y1 * contentH;
    const x2 = contentX + ann.x2 * contentW;
    const y2 = contentY + ann.y2 * contentH;

    if (ann.kind === 'redact') {
      pixelateRegion(ctx, x1, y1, x2 - x1, y2 - y1, 14 * uiScale);
      continue;
    }

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.42)';
    ctx.shadowBlur = 10 * uiScale;
    ctx.shadowOffsetY = 3 * uiScale;

    if (ann.kind === 'rect') {
      const rx = Math.min(x1, x2);
      const ry = Math.min(y1, y2);
      const rw = Math.max(8, Math.abs(x2 - x1));
      const rh = Math.max(8, Math.abs(y2 - y1));
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = Math.max(2, 3.5 * uiScale);
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, 10 * uiScale);
      ctx.stroke();
    } else if (ann.kind === 'arrow') {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len > 6) {
        const angle = Math.atan2(dy, dx);
        const headLen = Math.min(len * 0.45, 22 * uiScale);
        ctx.strokeStyle = ann.color;
        ctx.fillStyle = ann.color;
        ctx.lineWidth = Math.max(2.5, 4 * uiScale);
        ctx.lineCap = 'round';

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2 - Math.cos(angle) * headLen * 0.55, y2 - Math.sin(angle) * headLen * 0.55);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(
          x2 - headLen * Math.cos(angle - Math.PI / 6.2),
          y2 - headLen * Math.sin(angle - Math.PI / 6.2)
        );
        ctx.lineTo(
          x2 - headLen * Math.cos(angle + Math.PI / 6.2),
          y2 - headLen * Math.sin(angle + Math.PI / 6.2)
        );
        ctx.closePath();
        ctx.fill();
      }
    } else if (ann.kind === 'badge') {
      const r = 17 * uiScale;
      ctx.fillStyle = ann.color;
      ctx.beginPath();
      ctx.arc(x1, y1, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = Math.max(1.5, 2 * uiScale);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${Math.round(15 * uiScale)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ann.label || String(badgeCounter), x1, y1 + 0.5 * uiScale);
      badgeCounter++;
    } else if (ann.kind === 'text' && ann.label) {
      const fontPx = Math.round(18 * uiScale);
      ctx.font = `700 ${fontPx}px "Plus Jakarta Sans", sans-serif`;
      const m = ctx.measureText(ann.label);
      const px = 14 * uiScale;
      const py = 8 * uiScale;
      ctx.fillStyle = 'rgba(13, 15, 23, 0.9)';
      ctx.beginPath();
      ctx.roundRect(x1, y1, m.width + px * 2, fontPx + py * 2, 10 * uiScale);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = Math.max(1.5, 2 * uiScale);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'middle';
      ctx.fillText(ann.label, x1 + px, y1 + (fontPx + py * 2) / 2);
    }

    ctx.restore();
  }
}

export interface SnapshotLayoutMetrics {
  outW: number;
  outH: number;
  contentX: number;
  contentY: number;
  contentW: number;
  contentH: number;
  renderedTextBoxes: RenderedTextOverlayBox[];
}

export interface RenderSnapshotParams {
  canvas: HTMLCanvasElement;
  settings: SnapshotStudioSettings;
  annotations: SnapshotAnnotation[];
  selectedAnnotationId?: string | null;
  sourceImage: HTMLImageElement | HTMLCanvasElement | null;
  wallpaperImage: HTMLImageElement | null;
  /** True when rendering final PNG/WebP file (keeps alpha=0 when transparentBackground is enabled) */
  forExport: boolean;
  scaleMultiplier?: number;
}

export function renderSnapshotComposition(
  params: RenderSnapshotParams
): SnapshotLayoutMetrics {
  const {
    canvas,
    settings,
    annotations,
    selectedAnnotationId = null,
    sourceImage,
    wallpaperImage,
    forExport,
    scaleMultiplier = 1,
  } = params;

  const contentSurface: HTMLImageElement | HTMLCanvasElement | null =
    settings.mode === 'code'
      ? renderCodeCardSurface(settings, scaleMultiplier)
      : sourceImage;

  const rawContentW = contentSurface
    ? 'naturalWidth' in contentSurface
      ? (contentSurface.naturalWidth || contentSurface.width) * (settings.mode === 'image' ? 1 : 1)
      : contentSurface.width
    : 1280 * scaleMultiplier;
  const rawContentH = contentSurface
    ? 'naturalHeight' in contentSurface
      ? contentSurface.naturalHeight || contentSurface.height
      : contentSurface.height
    : 760 * scaleMultiplier;

  // Normalize reference scale so controls behave consistently across low-res & 4K inputs
  const targetContentBaseLongEdge =
    settings.mode === 'code'
      ? Math.max(rawContentW, rawContentH)
      : Math.min(Math.max(960 * scaleMultiplier, Math.max(rawContentW, rawContentH)), 1920 * scaleMultiplier);

  const contentScale =
    settings.mode === 'code'
      ? 1
      : targetContentBaseLongEdge / Math.max(1, Math.max(rawContentW, rawContentH));

  let drawContentW = Math.round(rawContentW * contentScale);
  let drawContentH = Math.round(rawContentH * contentScale);

  const uiScale = Math.max(0.65, Math.min(drawContentW, drawContentH) / 780);
  const hasHeader =
    settings.windowFrame === 'macos-dark' ||
    settings.windowFrame === 'macos-light' ||
    settings.windowFrame === 'windows-dark';
  const headerH = hasHeader ? Math.round(38 * uiScale) : 0;

  let cardW = drawContentW;
  let cardH = drawContentH + headerH;

  const padRef = Math.max(cardW, cardH) * settings.padding;
  const ringPx =
    settings.borderStyle === 'none' || settings.borderStyle === 'clean-inset'
      ? 0
      : Math.round(settings.borderWidth * uiScale);

  let outW = Math.round(cardW + (padRef + ringPx) * 2);
  let outH = Math.round(cardH + (padRef + ringPx) * 2);

  if (settings.aspectRatio !== 'auto') {
    const ratioMap: Record<Exclude<SnapshotStudioSettings['aspectRatio'], 'auto'>, number> = {
      '16:9': 16 / 9,
      '4:3': 4 / 3,
      '1:1': 1,
      '16:10': 16 / 10,
      '9:16': 9 / 16,
    };
    const targetRatio = ratioMap[settings.aspectRatio];
    const currentRatio = outW / Math.max(1, outH);
    if (currentRatio < targetRatio) {
      outW = Math.round(outH * targetRatio);
    } else {
      outH = Math.round(outW / targetRatio);
    }
  }

  outW = Math.max(320, outW + (outW % 2));
  outH = Math.max(240, outH + (outH % 2));

  // Ensure card fits inside fixed aspect ratio with breathing room
  const maxInnerW = outW - (padRef + ringPx) * 2;
  const maxInnerH = outH - (padRef + ringPx) * 2;
  if (cardW > maxInnerW || cardH > maxInnerH) {
    const fit = Math.min(maxInnerW / Math.max(1, cardW), (maxInnerH - headerH) / Math.max(1, drawContentH));
    drawContentW = Math.max(120, Math.round(drawContentW * fit));
    drawContentH = Math.max(80, Math.round(drawContentH * fit));
    cardW = drawContentW;
    cardH = drawContentH + headerH;
  }

  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { alpha: true })!;
  ctx.clearRect(0, 0, outW, outH);

  // 1. Background stage (or transparent alpha / preview checkerboard)
  if (settings.transparentBackground) {
    if (!forExport) {
      drawChequeredTransparency(ctx, outW, outH);
    }
  } else {
    drawBackgroundStage(ctx, settings.background, outW, outH, wallpaperImage);
  }

  const cardX = Math.round((outW - cardW) / 2);
  const cardY = Math.round((outH - cardH) / 2);
  const contentX = cardX;
  const contentY = cardY + headerH;
  const radiusPx = Math.round(settings.cornerRadius * uiScale);
  const outerRadiusPx = radiusPx + ringPx;

  // 2. Deep studio elevation shadow (and colored ambient glow when `accent-glow` is selected)
  if (settings.shadowIntensity > 0.01) {
    ctx.save();
    if (settings.borderStyle === 'accent-glow') {
      ctx.shadowColor = settings.borderColor;
      ctx.shadowBlur = 64 * uiScale * settings.shadowIntensity;
      ctx.shadowOffsetY = 8 * uiScale;
    } else {
      ctx.shadowColor = `rgba(0, 0, 0, ${(0.58 * settings.shadowIntensity).toFixed(3)})`;
      ctx.shadowBlur = 68 * uiScale * settings.shadowIntensity;
      ctx.shadowOffsetY = 26 * uiScale * settings.shadowIntensity;
    }
    ctx.fillStyle = 'rgba(10, 12, 18, 0.92)';
    ctx.beginPath();
    ctx.roundRect(
      cardX - ringPx,
      cardY - ringPx,
      cardW + ringPx * 2,
      cardH + ringPx * 2,
      outerRadiusPx
    );
    ctx.fill();
    ctx.restore();
  }

  // 3. Signature Outer Bezel / Frame Styles (Code Snapshot / Ray.so / Xnapper style!)
  if (settings.borderStyle === 'glass-ring' && ringPx > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    ctx.roundRect(
      cardX - ringPx,
      cardY - ringPx,
      cardW + ringPx * 2,
      cardH + ringPx * 2,
      outerRadiusPx
    );
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.lineWidth = Math.max(1, 1.5 * uiScale);
    ctx.stroke();
    ctx.restore();
  } else if (settings.borderStyle === 'double-frame' && ringPx > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(10, 13, 22, 0.55)';
    ctx.beginPath();
    ctx.roundRect(
      cardX - ringPx,
      cardY - ringPx,
      cardW + ringPx * 2,
      cardH + ringPx * 2,
      outerRadiusPx
    );
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = Math.max(1, 1.6 * uiScale);
    ctx.stroke();
    ctx.restore();
  } else if (settings.borderStyle === 'accent-glow' && ringPx > 0) {
    ctx.save();
    ctx.fillStyle = settings.borderColor;
    ctx.globalAlpha = 0.24;
    ctx.beginPath();
    ctx.roundRect(
      cardX - ringPx,
      cardY - ringPx,
      cardW + ringPx * 2,
      cardH + ringPx * 2,
      outerRadiusPx
    );
    ctx.fill();
    ctx.globalAlpha = 0.78;
    ctx.strokeStyle = settings.borderColor;
    ctx.lineWidth = Math.max(1.5, 2.2 * uiScale);
    ctx.stroke();
    ctx.restore();
  }

  // 4. Clipped Inner Card (Window Chrome Header + Screenshot/Code Surface + Annotations)
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, radiusPx);
  ctx.clip();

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

  if (contentSurface) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(contentSurface, contentX, contentY, drawContentW, drawContentH);
  } else {
    ctx.fillStyle = '#131724';
    ctx.fillRect(contentX, contentY, drawContentW, drawContentH);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = `600 ${Math.round(18 * uiScale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      'Snap a screen region, pick a window, or press Ctrl + V to paste an image',
      contentX + drawContentW / 2,
      contentY + drawContentH / 2
    );
  }

  const innerCardAnnotations = annotations.filter((a) => a.kind !== 'text');
  const textAnnotations = annotations.filter((a) => a.kind === 'text');

  if (innerCardAnnotations.length > 0) {
    drawAnnotationsOnContent(
      ctx,
      innerCardAnnotations,
      contentX,
      contentY,
      drawContentW,
      drawContentH,
      uiScale
    );
  }

  ctx.restore();

  // Inner crisp 1px specular border around card
  if (settings.borderStyle !== 'none') {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, radiusPx);
    ctx.strokeStyle =
      settings.borderStyle === 'clean-inset'
        ? 'rgba(255, 255, 255, 0.28)'
        : 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = Math.max(1, 1.4 * uiScale);
    ctx.stroke();
    ctx.restore();
  }

  // 5. Full-Stage On-Screen Text Overlays (movable anywhere on screenshot, code card, or gradient stage!)
  const renderedTextBoxes: RenderedTextOverlayBox[] = [];
  if (textAnnotations.length > 0) {
    for (const ann of textAnnotations) {
      const isCanvasCoords = ann.coordSpace === 'canvas';
      const cx = isCanvasCoords ? ann.x1 * outW : contentX + ann.x1 * drawContentW;
      const cy = isCanvasCoords ? ann.y1 * outH : contentY + ann.y1 * drawContentH;
      const box = drawStyledTextOverlayBlock({
        ctx,
        id: ann.id,
        text: ann.label || 'Text',
        centerX: cx,
        centerY: cy,
        fontSizePx: (ann.fontSize ?? 32) * uiScale,
        fontWeight: ann.fontWeight ?? 700,
        fontFamily: ann.fontFamily ?? 'sans',
        textAlign: ann.textAlign ?? 'center',
        color: ann.textColor || '#FFFFFF',
        backplate: ann.backplate ?? 'glass-dark',
        backgroundColor: ann.backgroundColor || '#111116',
        backgroundOpacity: ann.backgroundOpacity ?? 0.86,
        shadow: ann.shadow ?? true,
        uiScale,
        isSelected: !forExport && selectedAnnotationId === ann.id,
      });
      renderedTextBoxes.push(box);
    }
  }

  // 6. Optional Watermark / Creator Signature Pill
  if (settings.watermarkText.trim()) {
    ctx.save();
    const fontPx = Math.round(14 * uiScale);
    ctx.font = `600 ${fontPx}px -apple-system, BlinkMacSystemFont, "Inter", sans-serif`;
    const txt = settings.watermarkText.trim();
    const tw = ctx.measureText(txt).width;
    const px = 14 * uiScale;
    const py = 7 * uiScale;
    const bw = tw + px * 2;
    const bh = fontPx + py * 2;
    const bx = outW - bw - Math.max(18 * uiScale, padRef * 0.38);
    const by = outH - bh - Math.max(14 * uiScale, padRef * 0.3);

    ctx.fillStyle = 'rgba(10, 12, 18, 0.52)';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, bh / 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = Math.max(1, uiScale);
    ctx.stroke();

    ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, bx + bw / 2, by + bh / 2 + 0.5);
    ctx.restore();
  }

  return {
    outW,
    outH,
    contentX,
    contentY,
    contentW: drawContentW,
    contentH: drawContentH,
    renderedTextBoxes,
  };
}
