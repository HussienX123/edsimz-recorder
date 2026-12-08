import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  ArrowUpRight,
  Camera,
  Check,
  ClipboardText,
  Code,
  Copy,
  Crop,
  DownloadSimple,
  EyeSlash,
  FolderOpen,
  Image as ImageIcon,
  NumberCircleOne,
  Rectangle,
  Trash,
  UploadSimple,
} from '@phosphor-icons/react';
import { CURATED_BACKGROUNDS } from '../engine/presets';
import {
  CODE_THEMES,
  renderSnapshotComposition,
  type SnapshotLayoutMetrics,
} from '../engine/snapshotCompositor';
import type {
  CaptureSourceInfo,
  SnapshotAnnotation,
  SnapshotAnnotationKind,
  SnapshotBorderStyle,
  SnapshotCodeTheme,
  WindowFrameStyle,
} from '../shared/types';
import { studioActions, useStudioStore } from '../store/studioStore';
import { EdSimzLogoMark } from './VectorArtwork';

type ActiveTool = 'none' | SnapshotAnnotationKind;

export const SnapshotStudio: React.FC = () => {
  const hasVideoProject = useStudioStore((s) => Boolean(s.telemetry && s.screenVideoUrl));
  const imageDataUrl = useStudioStore((s) => s.snapshotImageDataUrl);
  const settings = useStudioStore((s) => s.snapshotSettings);
  const annotations = useStudioStore((s) => s.snapshotAnnotations);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastMetricsRef = useRef<SnapshotLayoutMetrics | null>(null);

  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [wallpaperImg, setWallpaperImg] = useState<HTMLImageElement | null>(null);
  const [sources, setSources] = useState<CaptureSourceInfo[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [activeTool, setActiveTool] = useState<ActiveTool>('none');
  const [toolColor, setToolColor] = useState<string>('#0A84FF');
  const [dragAnn, setDragAnn] = useState<SnapshotAnnotation | null>(null);

  const [saveFormat, setSaveFormat] = useState<'png' | 'webp' | 'jpg'>('png');
  const [copiedFlash, setCopiedFlash] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [capturingBusy, setCapturingBusy] = useState(false);

  const refreshCaptureSources = useCallback(async () => {
    if (!window.edsimz) return;
    try {
      const list = await window.edsimz.listCaptureSources();
      setSources(list);
      if (list.length > 0 && !list.some((s) => s.id === selectedSourceId)) {
        setSelectedSourceId(list[0].id);
      }
    } catch {}
  }, [selectedSourceId]);

  useEffect(() => {
    refreshCaptureSources();
  }, [refreshCaptureSources]);

  // Flat Apple-style vector showcase card when entering Snapshot Studio before taking a capture
  useEffect(() => {
    if (imageDataUrl) {
      const img = new Image();
      img.onload = () => setLoadedImg(img);
      img.src = imageDataUrl;
      return;
    }

    const c = document.createElement('canvas');
    c.width = 1280;
    c.height = 760;
    const g = c.getContext('2d')!;
    g.fillStyle = '#141417';
    g.fillRect(0, 0, c.width, c.height);

    g.fillStyle = '#1E1E23';
    g.beginPath();
    g.roundRect(48, 48, 1184, 106, 14);
    g.fill();
    g.strokeStyle = '#2E2E36';
    g.lineWidth = 1.5;
    g.stroke();

    g.fillStyle = '#0A84FF';
    g.beginPath();
    g.roundRect(76, 77, 46, 46, 10);
    g.fill();

    g.fillStyle = '#F5F5F7';
    g.font = '600 24px -apple-system, BlinkMacSystemFont, "Inter", sans-serif';
    g.fillText('EdSimz Snapshot Studio', 142, 98);
    g.fillStyle = '#A1A1AA';
    g.font = '400 15px -apple-system, BlinkMacSystemFont, "Inter", sans-serif';
    g.fillText(
      'Click Snip Region across any display, capture a window, paste with Ctrl+V, or switch to Code',
      142,
      126
    );

    const cards = [
      { label: 'Export Engine', value: 'Hardware WebCodecs', tag: 'Zero Stutter', col: '#0A84FF' },
      { label: 'Cursor Pipeline', value: 'Decoupled Vector', tag: 'Spring Damper', col: '#30D158' },
      { label: 'Output Resolution', value: '2× Retina PNG', tag: 'Flat Studio Frame', col: '#E4E4E7' },
    ];
    cards.forEach((m, idx) => {
      const x = 48 + idx * 404;
      const y = 186;
      g.fillStyle = '#1C1C21';
      g.beginPath();
      g.roundRect(x, y, 376, 206, 16);
      g.fill();
      g.strokeStyle = '#2E2E36';
      g.stroke();

      g.fillStyle = '#A1A1AA';
      g.font = '500 15px -apple-system, BlinkMacSystemFont, "Inter", sans-serif';
      g.fillText(m.label, x + 28, y + 46);

      g.fillStyle = '#F5F5F7';
      g.font = '600 26px -apple-system, BlinkMacSystemFont, "Inter", sans-serif';
      g.fillText(m.value, x + 28, y + 104);

      g.fillStyle = m.col;
      g.font = '500 14px "JetBrains Mono", monospace';
      g.fillText(m.tag, x + 28, y + 158);
    });

    g.fillStyle = '#1C1C21';
    g.beginPath();
    g.roundRect(48, 424, 1184, 286, 18);
    g.fill();
    g.strokeStyle = '#2E2E36';
    g.stroke();

    g.strokeStyle = '#0A84FF';
    g.lineWidth = 3.5;
    g.beginPath();
    for (let x = 0; x <= 1100; x += 10) {
      const y = 582 - Math.sin(x * 0.011) * 52 - Math.cos(x * 0.024) * 22;
      if (x === 0) g.moveTo(90 + x, y);
      else g.lineTo(90 + x, y);
    }
    g.stroke();

    const img = new Image();
    img.onload = () => setLoadedImg(img);
    img.src = c.toDataURL('image/png');
  }, [imageDataUrl]);

  useEffect(() => {
    const src = settings.background.customImageDataUrl;
    if (!src) {
      setWallpaperImg(null);
      return;
    }
    const img = new Image();
    img.onload = () => setWallpaperImg(img);
    img.src = src;
  }, [settings.background.customImageDataUrl]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const combinedAnns = dragAnn ? [...annotations, dragAnn] : annotations;
    lastMetricsRef.current = renderSnapshotComposition({
      canvas,
      settings,
      annotations: combinedAnns,
      sourceImage: loadedImg,
      wallpaperImage: wallpaperImg,
      forExport: false,
      scaleMultiplier: 1,
    });
  }, [settings, annotations, dragAnn, loadedImg, wallpaperImg]);

  const handleRegionSnip = useCallback(async () => {
    if (!window.edsimz || capturingBusy) return;
    setStatusError(null);
    setCapturingBusy(true);
    try {
      const res = await window.edsimz.captureInteractiveRegion();
      if (res.ok && res.dataUrl) {
        studioActions.openSnapshotStudioWithImage(
          res.dataUrl,
          res.width || 1280,
          res.height || 720,
          res.sourceName || 'Screen Region'
        );
      } else if (!res.canceled && res.error) {
        setStatusError(res.error);
      }
    } finally {
      setCapturingBusy(false);
    }
  }, [capturingBusy]);

  const handleCaptureSelectedSource = async () => {
    if (!window.edsimz || capturingBusy) return;
    setStatusError(null);
    setCapturingBusy(true);
    try {
      const targetId = selectedSourceId || sources[0]?.id || '';
      const res = await window.edsimz.captureSourceScreenshot({
        sourceId: targetId,
        hideWindow: true,
      });
      if (res.ok && res.dataUrl) {
        studioActions.openSnapshotStudioWithImage(
          res.dataUrl,
          res.width || 1920,
          res.height || 1080,
          res.sourceName || 'Capture'
        );
      } else if (res.error) {
        setStatusError(res.error);
      }
    } finally {
      setCapturingBusy(false);
    }
  };

  const handlePasteClipboard = useCallback(async () => {
    setStatusError(null);
    if (window.edsimz) {
      const clip = await window.edsimz.readClipboardImage();
      if (clip.hasImage && clip.dataUrl) {
        studioActions.openSnapshotStudioWithImage(
          clip.dataUrl,
          clip.width || 1280,
          clip.height || 720,
          'Clipboard Capture'
        );
        return;
      }
    }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              const probe = new Image();
              probe.onload = () =>
                studioActions.openSnapshotStudioWithImage(
                  reader.result as string,
                  probe.naturalWidth,
                  probe.naturalHeight,
                  'Clipboard Capture'
                );
              probe.src = reader.result;
            }
          };
          reader.readAsDataURL(blob);
          return;
        }
      }
      setStatusError('No image found on the clipboard.');
    } catch {
      setStatusError('Clipboard contains no image.');
    }
  }, []);

  const buildExportBlob = useCallback(
    async (format: 'png' | 'webp' | 'jpg'): Promise<Blob> => {
      const exportCanvas = document.createElement('canvas');
      renderSnapshotComposition({
        canvas: exportCanvas,
        settings,
        annotations,
        sourceImage: loadedImg,
        wallpaperImage: wallpaperImg,
        forExport: true,
        scaleMultiplier: settings.exportScale,
      });

      const mime =
        format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
      return new Promise<Blob>((resolve, reject) => {
        exportCanvas.toBlob(
          (b) => {
            if (b) resolve(b);
            else reject(new Error('Failed to encode snapshot image'));
          },
          mime,
          0.96
        );
      });
    },
    [settings, annotations, loadedImg, wallpaperImg]
  );

  const handleCopyPng = useCallback(async () => {
    setStatusError(null);
    try {
      const blob = await buildExportBlob('png');
      if (window.edsimz) {
        const ab = await blob.arrayBuffer();
        await window.edsimz.copyPngToClipboard(new Uint8Array(ab));
      } else if (navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      }
      setCopiedFlash(true);
      setTimeout(() => setCopiedFlash(false), 2000);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to copy image to clipboard');
    }
  }, [buildExportBlob]);

  const handleSaveToDisk = async () => {
    setStatusError(null);
    try {
      const blob = await buildExportBlob(saveFormat);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const slug =
        (settings.windowTitle || 'EdSimz-Snapshot')
          .replace(/[^a-zA-Z0-9_-]+/g, '-')
          .replace(/^-|-$/g, '') || 'EdSimz-Snapshot';
      const suggestedName = `${slug}-${settings.exportScale}x.${saveFormat}`;

      if (window.edsimz) {
        const res = await window.edsimz.saveBufferToDisk({
          suggestedName,
          format: saveFormat,
          bytes,
        });
        if (!res.canceled && res.filePath) {
          setSavedPath(res.filePath);
        }
        return;
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = suggestedName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to save snapshot');
    }
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === 'string') {
                const img = new Image();
                img.onload = () =>
                  studioActions.openSnapshotStudioWithImage(
                    reader.result as string,
                    img.naturalWidth,
                    img.naturalHeight,
                    'Pasted Screenshot'
                  );
                img.src = reader.result;
              }
            };
            reader.readAsDataURL(file);
            return;
          }
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleCopyPng();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        studioActions.deleteLastSnapshotAnnotation();
      }
    };

    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handleCopyPng]);

  const clientToContentNorm = (
    clientX: number,
    clientY: number
  ): { nx: number; ny: number } | null => {
    const canvas = previewCanvasRef.current;
    const m = lastMetricsRef.current;
    if (!canvas || !m) return null;
    const rect = canvas.getBoundingClientRect();
    const cx = ((clientX - rect.left) / Math.max(1, rect.width)) * canvas.width;
    const cy = ((clientY - rect.top) / Math.max(1, rect.height)) * canvas.height;
    const nx = Math.min(1, Math.max(0, (cx - m.contentX) / Math.max(1, m.contentW)));
    const ny = Math.min(1, Math.max(0, (cy - m.contentY) / Math.max(1, m.contentH)));
    return { nx, ny };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTool === 'none') return;
    const pt = clientToContentNorm(e.clientX, e.clientY);
    if (!pt) return;

    if (activeTool === 'badge') {
      const nextNum = annotations.filter((a) => a.kind === 'badge').length + 1;
      studioActions.addSnapshotAnnotation({
        id: `ann-${Date.now()}`,
        kind: 'badge',
        x1: pt.nx,
        y1: pt.ny,
        x2: pt.nx,
        y2: pt.ny,
        color: toolColor,
        label: String(nextNum),
      });
      return;
    }

    const draft: SnapshotAnnotation = {
      id: `ann-${Date.now()}`,
      kind: activeTool,
      x1: pt.nx,
      y1: pt.ny,
      x2: pt.nx,
      y2: pt.ny,
      color: toolColor,
    };
    setDragAnn(draft);

    const onMove = (ev: PointerEvent) => {
      const p2 = clientToContentNorm(ev.clientX, ev.clientY);
      if (!p2) return;
      setDragAnn((prev) => (prev ? { ...prev, x2: p2.nx, y2: p2.ny } : null));
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const p2 = clientToContentNorm(ev.clientX, ev.clientY);
      setDragAnn(null);
      if (p2 && Math.hypot(p2.nx - pt.nx, p2.ny - pt.ny) > 0.015) {
        studioActions.addSnapshotAnnotation({
          ...draft,
          x2: p2.nx,
          y2: p2.ny,
        });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleUploadImageFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const img = new Image();
        img.onload = () =>
          studioActions.openSnapshotStudioWithImage(
            reader.result as string,
            img.naturalWidth,
            img.naturalHeight,
            file.name.replace(/\.[^.]+$/, '')
          );
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUploadWallpaper = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        studioActions.updateSnapshotSettings((prev) => ({
          ...prev,
          transparentBackground: false,
          background: {
            ...prev.background,
            type: 'image',
            presetId: 'custom-image',
            customImageDataUrl: reader.result as string,
          },
        }));
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#111113] text-[#F5F5F7] overflow-hidden select-none">
      {/* Apple HIG Unified Flat Desktop Toolbar */}
      <header className="h-12 px-5 border-b border-[#2E2E34] bg-[#18181B] grid grid-cols-3 items-center gap-4 shrink-0">
        <div className="flex items-center gap-2.5">
          <EdSimzLogoMark size={26} />
          <span className="text-[13px] font-semibold tracking-[-0.01em] text-[#F5F5F7]">
            EdSimz Recorder
          </span>
        </div>

        {/* Center Segmented Navigation */}
        <nav aria-label="Workspace mode" className="justify-self-center">
          <div className="p-0.5 rounded-lg bg-[#222226] border border-[#2E2E34] flex items-center">
            <button
              type="button"
              onClick={() => studioActions.setView('recorder')}
              className="px-3.5 py-1 rounded-md text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F7] cursor-pointer"
            >
              Record
            </button>
            <button
              type="button"
              disabled={!hasVideoProject}
              onClick={() => studioActions.setView('editor')}
              className="px-3.5 py-1 rounded-md text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F7] disabled:opacity-35 cursor-pointer"
            >
              Editor
            </button>
            <button
              type="button"
              className="px-3.5 py-1 rounded-md bg-[#34343B] text-xs font-semibold text-[#F5F5F7] cursor-default"
            >
              Snapshots
            </button>
          </div>
        </nav>

        {/* Right Primary Actions: Copy & Save (Flat, zero gradients) */}
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleCopyPng}
            title="Copy high-DPI PNG directly to clipboard (Ctrl+C)"
            className={`h-8 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
              copiedFlash
                ? 'bg-[#30D158] border-[#30D158] text-[#082410] font-semibold'
                : 'bg-[#26262B] hover:bg-[#303036] border-[#34343B] text-[#F5F5F7]'
            }`}
          >
            {copiedFlash ? <Check weight="bold" size={14} /> : <Copy size={14} />}
            <span>{copiedFlash ? `Copied ${settings.exportScale}× PNG` : 'Copy Image'}</span>
          </button>

          <button
            type="button"
            onClick={handleSaveToDisk}
            className="h-8 px-3.5 rounded-lg bg-[#0A84FF] hover:bg-[#1E90FF] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <DownloadSimple weight="bold" size={14} />
            <span>Save {saveFormat.toUpperCase()}</span>
          </button>
        </div>
      </header>

      {/* Secondary Capture & Annotation Toolbar */}
      <div className="h-10 px-5 border-b border-[#2E2E34] bg-[#18181B] flex items-center justify-between gap-3 overflow-x-auto shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="p-0.5 rounded-lg bg-[#222226] border border-[#2E2E34] flex items-center">
            <button
              type="button"
              onClick={() => studioActions.updateSnapshotSettings({ mode: 'image' })}
              className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                settings.mode === 'image'
                  ? 'bg-[#34343C] text-[#F5F5F7]'
                  : 'text-[#A1A1AA] hover:text-[#F5F5F7]'
              }`}
            >
              <ImageIcon size={13} />
              <span>Screenshot</span>
            </button>
            <button
              type="button"
              onClick={() => studioActions.updateSnapshotSettings({ mode: 'code' })}
              className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                settings.mode === 'code'
                  ? 'bg-[#34343C] text-[#F5F5F7]'
                  : 'text-[#A1A1AA] hover:text-[#F5F5F7]'
              }`}
            >
              <Code size={13} />
              <span>Code Card</span>
            </button>
          </div>

          {window.edsimz && (
            <>
              <button
                type="button"
                disabled={capturingBusy}
                onClick={handleRegionSnip}
                title="Snip region across any connected display (Alt+Shift+C)"
                className="h-7 px-2.5 rounded-lg bg-[#0A84FF] hover:bg-[#1E90FF] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Crop size={13} />
                <span>Snip Region</span>
              </button>

              {sources.length > 0 && (
                <div className="flex items-center gap-1">
                  <select
                    value={selectedSourceId}
                    onChange={(e) => setSelectedSourceId(e.target.value)}
                    onFocus={refreshCaptureSources}
                    className="h-7 max-w-[190px] px-2 rounded-lg bg-[#222226] border border-[#2E2E34] text-xs text-[#E4E4E7] outline-none"
                  >
                    {sources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={capturingBusy}
                    onClick={handleCaptureSelectedSource}
                    className="h-7 px-2.5 rounded-lg bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-xs font-medium text-[#F5F5F7] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Camera size={13} />
                    <span>Capture</span>
                  </button>
                </div>
              )}
            </>
          )}

          <button
            type="button"
            onClick={handlePasteClipboard}
            title="Paste image from clipboard (Ctrl+V)"
            className="h-7 px-2.5 rounded-lg bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-xs font-medium text-[#D4D4D8] flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <ClipboardText size={13} />
            <span>Paste</span>
          </button>

          <label className="h-7 px-2.5 rounded-lg bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-xs font-medium text-[#D4D4D8] flex items-center gap-1 cursor-pointer whitespace-nowrap">
            <UploadSimple size={13} />
            <span>Open File</span>
            <input type="file" accept="image/*" onChange={handleUploadImageFile} className="hidden" />
          </label>
        </div>

        {/* Right: Annotations */}
        <div className="flex items-center gap-1.5 shrink-0">
          {(
            [
              ['arrow', 'Arrow', <ArrowUpRight key="a" size={13} />],
              ['rect', 'Box', <Rectangle key="r" size={13} />],
              ['badge', 'Step', <NumberCircleOne key="b" size={13} />],
              ['redact', 'Redact', <EyeSlash key="x" size={13} />],
            ] as Array<[SnapshotAnnotationKind, string, React.ReactNode]>
          ).map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTool((cur) => (cur === id ? 'none' : id))}
              className={`h-7 px-2 rounded-lg border text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                activeTool === id
                  ? 'bg-[#0A84FF] border-[#0A84FF] text-white'
                  : 'bg-[#222226] border-[#2E2E34] text-[#D4D4D8] hover:text-white'
              }`}
            >
              {icon}
              <span className="hidden xl:inline">{label}</span>
            </button>
          ))}

          <div className="flex items-center gap-1 ml-1">
            {['#0A84FF', '#FF453A', '#30D158', '#F5F5F7'].map((col) => (
              <button
                key={col}
                type="button"
                aria-label={`Annotation color ${col}`}
                onClick={() => setToolColor(col)}
                style={{ backgroundColor: col }}
                className={`w-4 h-4 rounded-full cursor-pointer ${
                  toolColor === col ? 'ring-2 ring-white scale-110' : 'opacity-70 hover:opacity-100'
                }`}
              />
            ))}
          </div>

          {annotations.length > 0 && (
            <>
              <button
                type="button"
                aria-label="Undo last annotation"
                title="Undo Last Annotation"
                onClick={() => studioActions.deleteLastSnapshotAnnotation()}
                className="h-7 px-2 rounded-lg hover:bg-[#26262B] text-xs text-[#A1A1AA] hover:text-white flex items-center cursor-pointer"
              >
                <ArrowCounterClockwise size={13} />
              </button>
              <button
                type="button"
                aria-label="Clear annotations"
                title="Clear All Annotations"
                onClick={() => studioActions.clearSnapshotAnnotations()}
                className="h-7 px-2 rounded-lg hover:bg-[#3A2020] text-xs text-[#A1A1AA] hover:text-[#FCA5A5] flex items-center cursor-pointer"
              >
                <Trash size={13} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#111113] relative">
          {statusError && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-4 py-1.5 rounded-full bg-[#2A1717] border border-[#FF453A]/40 text-xs text-[#FCA5A5]">
              {statusError}
            </div>
          )}

          {savedPath && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 px-4 py-2 rounded-xl bg-[#1C1C20] border border-[#34343C] text-xs text-[#30D158] flex items-center gap-2.5">
              <Check weight="bold" size={14} />
              <span className="truncate max-w-md text-[#E4E4E7]">Saved: {savedPath}</span>
              {window.edsimz && (
                <button
                  type="button"
                  onClick={() => window.edsimz?.revealInFolder(savedPath)}
                  className="px-2 py-0.5 rounded bg-[#2C2C31] hover:bg-[#36363D] text-[#F5F5F7] font-medium flex items-center gap-1 cursor-pointer"
                >
                  <FolderOpen size={13} />
                  <span>Show</span>
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setSavedPath(null)}
                className="text-[#A1A1AA] hover:text-white ml-1 cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          <div className="flex-1 min-h-0 p-6 flex items-center justify-center overflow-auto">
            <canvas
              ref={previewCanvasRef}
              onPointerDown={handleCanvasPointerDown}
              className={`max-w-full max-h-full rounded-xl border border-[#2E2E34] ${
                activeTool !== 'none' ? 'cursor-crosshair' : 'cursor-default'
              }`}
            />
          </div>
        </div>

        {/* Right Inspector */}
        <aside className="w-[348px] border-l border-[#2E2E34] bg-[#18181B] overflow-y-auto p-4 flex flex-col gap-4 shrink-0">
          {settings.mode === 'code' && (
            <div className="p-3.5 rounded-xl bg-[#222226] border border-[#2E2E34] flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="section-label">Code Snippet</span>
                <label className="flex items-center gap-1.5 text-xs text-[#D4D4D8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.showLineNumbers}
                    onChange={(e) =>
                      studioActions.updateSnapshotSettings({ showLineNumbers: e.target.checked })
                    }
                    className="accent-[#0A84FF]"
                  />
                  <span>Line Numbers</span>
                </label>
              </div>

              <textarea
                value={settings.codeText}
                onChange={(e) =>
                  studioActions.updateSnapshotSettings({ codeText: e.target.value })
                }
                rows={7}
                spellCheck={false}
                placeholder="Paste code here…"
                className="w-full p-2.5 rounded-lg bg-[#141417] border border-[#2E2E34] font-mono-code text-xs text-[#F5F5F7] outline-none resize-y select-text"
              />

              <div className="grid grid-cols-3 gap-1.5">
                {(Object.keys(CODE_THEMES) as SnapshotCodeTheme[]).map((themeKey) => {
                  const pal = CODE_THEMES[themeKey];
                  const active = settings.codeTheme === themeKey;
                  return (
                    <button
                      key={themeKey}
                      type="button"
                      onClick={() => studioActions.updateSnapshotSettings({ codeTheme: themeKey })}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border cursor-pointer flex items-center gap-1.5 ${
                        active
                          ? 'bg-[#1D2A3A] border-[#0A84FF] text-[#F5F5F7]'
                          : 'bg-[#18181B] border-[#2E2E34] text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      <span
                        style={{ backgroundColor: pal.keyword }}
                        className="w-2 h-2 rounded-full shrink-0"
                      />
                      <span className="truncate">{pal.name}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-[#D4D4D8]">
                  <span>Font Size</span>
                  <span className="font-mono-code text-[#A1A1AA]">{settings.codeFontSize} px</span>
                </div>
                <input
                  type="range"
                  min={13}
                  max={26}
                  step={1}
                  value={settings.codeFontSize}
                  onChange={(e) =>
                    studioActions.updateSnapshotSettings({ codeFontSize: Number(e.target.value) })
                  }
                />
              </div>
            </div>
          )}

          {/* Border Style */}
          <div className="flex flex-col gap-2">
            <span className="section-label">Border Frame</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['glass-ring', 'Translucent Bezel'],
                  ['double-frame', 'Double Frame'],
                  ['clean-inset', 'Crisp Hairline'],
                  ['accent-glow', 'Accent Border'],
                  ['none', 'Frameless'],
                ] as Array<[SnapshotBorderStyle, string]>
              ).map(([styleId, label]) => (
                <button
                  key={styleId}
                  type="button"
                  onClick={() => studioActions.updateSnapshotSettings({ borderStyle: styleId })}
                  className={`py-2 px-2.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    settings.borderStyle === styleId
                      ? 'bg-[#1D2A3A] border-[#0A84FF] text-[#F5F5F7]'
                      : 'bg-[#222226] border-[#2E2E34] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {settings.borderStyle !== 'none' && settings.borderStyle !== 'clean-inset' && (
              <div className="p-3 rounded-xl bg-[#222226] border border-[#2E2E34] flex flex-col gap-2">
                <div className="flex justify-between text-xs text-[#E4E4E7]">
                  <span>Frame Width</span>
                  <span className="font-mono-code text-[#A1A1AA]">{settings.borderWidth} px</span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={28}
                  step={1}
                  value={settings.borderWidth}
                  onChange={(e) =>
                    studioActions.updateSnapshotSettings({ borderWidth: Number(e.target.value) })
                  }
                />
              </div>
            )}
          </div>

          {/* Flat Studio Backdrops */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="section-label">Backdrop Color</span>
              <label className="text-xs font-medium text-[#0A84FF] hover:underline flex items-center gap-1 cursor-pointer">
                <UploadSimple size={12} />
                <span>Custom Image</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleUploadWallpaper}
                  className="hidden"
                />
              </label>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {CURATED_BACKGROUNDS.map((preset) => {
                const active =
                  !settings.transparentBackground &&
                  settings.background.presetId === preset.id;
                const c0 = preset.config.colors[0] || '#1C1C1E';
                return (
                  <button
                    key={preset.id}
                    type="button"
                    title={preset.name}
                    onClick={() =>
                      studioActions.updateSnapshotSettings({
                        transparentBackground: false,
                        background: structuredClone(preset.config),
                      })
                    }
                    style={{ backgroundColor: c0 }}
                    className={`h-9 rounded-lg border cursor-pointer ${
                      active
                        ? 'border-[#0A84FF] ring-2 ring-[#0A84FF]/40'
                        : 'border-[#34343C] hover:border-[#52525B]'
                    }`}
                  />
                );
              })}
            </div>

            <label className="flex items-center justify-between text-xs text-[#E4E4E7] cursor-pointer pt-1">
              <span>Transparent Background</span>
              <input
                type="checkbox"
                checked={settings.transparentBackground}
                onChange={(e) =>
                  studioActions.updateSnapshotSettings({ transparentBackground: e.target.checked })
                }
                className="accent-[#0A84FF] w-4 h-4"
              />
            </label>
          </div>

          {/* Padding, Radius, Shadow & Aspect */}
          <div className="p-3.5 rounded-xl bg-[#222226] border border-[#2E2E34] flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-xs text-[#E4E4E7]">
                <span>Padding</span>
                <span className="font-mono-code text-[#A1A1AA]">
                  {Math.round(settings.padding * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.02}
                max={0.22}
                step={0.005}
                value={settings.padding}
                onChange={(e) =>
                  studioActions.updateSnapshotSettings({ padding: Number(e.target.value) })
                }
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-xs text-[#E4E4E7]">
                <span>Corner Radius</span>
                <span className="font-mono-code text-[#A1A1AA]">{settings.cornerRadius} px</span>
              </div>
              <input
                type="range"
                min={0}
                max={42}
                step={1}
                value={settings.cornerRadius}
                onChange={(e) =>
                  studioActions.updateSnapshotSettings({ cornerRadius: Number(e.target.value) })
                }
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-xs text-[#E4E4E7]">
                <span>Shadow</span>
                <span className="font-mono-code text-[#A1A1AA]">
                  {Math.round(settings.shadowIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={settings.shadowIntensity}
                onChange={(e) =>
                  studioActions.updateSnapshotSettings({ shadowIntensity: Number(e.target.value) })
                }
              />
            </div>

            <div className="grid grid-cols-3 gap-1.5 pt-1">
              {(
                [
                  ['auto', 'Auto'],
                  ['16:9', '16:9'],
                  ['4:3', '4:3'],
                  ['1:1', '1:1'],
                  ['16:10', '16:10'],
                  ['9:16', '9:16'],
                ] as const
              ).map(([ratio, label]) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => studioActions.updateSnapshotSettings({ aspectRatio: ratio })}
                  className={`py-1.5 rounded-lg text-[11px] font-medium border cursor-pointer ${
                    settings.aspectRatio === ratio
                      ? 'bg-[#1D2A3A] border-[#0A84FF] text-[#F5F5F7]'
                      : 'bg-[#18181B] border-[#2E2E34] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Window Chrome & Watermark */}
          <div className="flex flex-col gap-2">
            <span className="section-label">Window Chrome &amp; Caption</span>
            <select
              value={settings.windowFrame}
              onChange={(e) =>
                studioActions.updateSnapshotSettings({
                  windowFrame: e.target.value as WindowFrameStyle,
                })
              }
              className="h-9 px-3 rounded-lg bg-[#222226] border border-[#32323A] text-xs text-[#F5F5F7] outline-none"
            >
              <option value="macos-dark">macOS Dark</option>
              <option value="macos-light">macOS Light</option>
              <option value="windows-dark">Windows Dark</option>
              <option value="none">None</option>
            </select>

            {settings.windowFrame !== 'none' && (
              <input
                type="text"
                value={settings.windowTitle}
                onChange={(e) =>
                  studioActions.updateSnapshotSettings({ windowTitle: e.target.value })
                }
                placeholder="Window or file title…"
                className="h-9 px-3 rounded-lg bg-[#222226] border border-[#32323A] text-xs text-[#F5F5F7] outline-none select-text"
              />
            )}

            <input
              type="text"
              value={settings.watermarkText}
              onChange={(e) =>
                studioActions.updateSnapshotSettings({ watermarkText: e.target.value })
              }
              placeholder="Optional corner label…"
              className="h-9 px-3 rounded-lg bg-[#222226] border border-[#32323A] text-xs text-[#F5F5F7] outline-none select-text"
            />
          </div>

          {/* Export Scale & Format */}
          <div className="p-3.5 rounded-xl bg-[#222226] border border-[#2E2E34] flex flex-col gap-2.5">
            <span className="section-label">Output Scale &amp; Format</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  [1, '1×'],
                  [2, '2× Retina'],
                  [3, '3× Ultra'],
                ] as const
              ).map(([sc, label]) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => studioActions.updateSnapshotSettings({ exportScale: sc })}
                  className={`py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    settings.exportScale === sc
                      ? 'bg-[#1D2A3A] border-[#0A84FF] text-[#F5F5F7]'
                      : 'bg-[#18181B] border-[#2E2E34] text-[#A1A1AA]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(['png', 'webp', 'jpg'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setSaveFormat(fmt)}
                  className={`py-1.5 rounded-lg text-xs font-medium uppercase border cursor-pointer ${
                    saveFormat === fmt
                      ? 'bg-[#0A84FF] border-[#0A84FF] text-white'
                      : 'bg-[#18181B] border-[#2E2E34] text-[#A1A1AA]'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
