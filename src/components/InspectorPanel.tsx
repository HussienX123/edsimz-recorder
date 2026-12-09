import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  CheckCircle,
  Copy,
  Crop,
  Crosshair,
  Export,
  FolderOpen,
  Plus,
  TextT,
  Trash,
  UploadSimple,
} from '@phosphor-icons/react';
import { scaleForZoomDepth } from '../engine/autoZoom';
import { isVideoCropped, sanitizeVideoCrop } from '../engine/compositor';
import { backgroundConfigToCss, CURATED_BACKGROUNDS } from '../engine/presets';
import { formatTimecode } from '../engine/timelineMath';
import type {
  AspectRatioPreset,
  BackgroundPresetType,
  CursorSkinId,
  ExportOptions,
  ExportProgress,
  OverlayAnimationStyle,
  OverlayBackplateStyle,
  OverlayFontFamily,
  SmoothingPreset,
  WebcamCorner,
  WebcamShape,
  WindowFrameStyle,
  ZoomDepthPreset,
} from '../shared/types';
import { studioActions, useStudioStore } from '../store/studioStore';

type InspectorTab = 'frame' | 'text' | 'cursor' | 'zoom' | 'export';

export const InspectorPanel: React.FC = () => {
  const [activeTab, setActiveTab] = useState<InspectorTab>('frame');

  const projectName = useStudioStore((s) => s.projectName);
  const screenVideoUrl = useStudioStore((s) => s.screenVideoUrl);
  const screenBlob = useStudioStore((s) => s.screenBlob);
  const webcamVideoUrl = useStudioStore((s) => s.webcamVideoUrl);
  const webcamBlob = useStudioStore((s) => s.webcamBlob);
  const micBlob = useStudioStore((s) => s.micBlob);
  const audioTracks = useStudioStore((s) => s.audioTracks);
  const wallpaperImageUrl = useStudioStore((s) => s.wallpaperImageUrl);
  const telemetry = useStudioStore((s) => s.telemetry);
  const settings = useStudioStore((s) => s.settings);
  const zoomSegments = useStudioStore((s) => s.zoomSegments);
  const trimClips = useStudioStore((s) => s.trimClips);
  const textOverlays = useStudioStore((s) => s.textOverlays);
  const selectedZoomId = useStudioStore((s) => s.selectedZoomId);
  const selectedTextId = useStudioStore((s) => s.selectedTextId);
  const pickingManualZoomTarget = useStudioStore((s) => s.pickingManualZoomTarget);
  const cropMode = useStudioStore((s) => s.cropMode);
  const saveOrExportSignal = useStudioStore((s) => s.saveOrExportSignal);

  const activeCrop = sanitizeVideoCrop(settings.crop);
  const hasCrop = isVideoCropped(activeCrop);

  const selectedZoom = zoomSegments.find((z) => z.id === selectedZoomId) || null;
  const selectedText = textOverlays.find((t) => t.id === selectedTextId) || null;

  useEffect(() => {
    if (selectedTextId) {
      setActiveTab('text');
    }
  }, [selectedTextId]);

  const [exportOptions, setExportOptions] = useState<ExportOptions>({
    format: 'mp4',
    resolution: '1080p',
    fps: 60,
    quality: 'high',
  });
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const abortExportRef = useRef<AbortController | null>(null);

  const handleWallpaperUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        studioActions.setCustomWallpaper(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleStartExport = async () => {
    if (!screenVideoUrl || !telemetry || isExporting) return;
    studioActions.setIsPlaying(false);
    setIsExporting(true);
    const ac = new AbortController();
    abortExportRef.current = ac;

    try {
      const { runDeterministicStudioExport } = await import('../engine/exporter');
      const res = await runDeterministicStudioExport({
        projectName,
        screenVideoUrl,
        screenBlob,
        webcamVideoUrl,
        webcamBlob,
        micBlob,
        audioTracks,
        wallpaperImageUrl,
        telemetry,
        settings,
        zoomSegments,
        trimClips,
        textOverlays,
        options: exportOptions,
        signal: ac.signal,
        onProgress: (p) => setExportProgress(p),
      });
      if (res.canceled) {
        setExportProgress(null);
      }
    } catch (err) {
      setExportProgress({
        phase: 'error',
        renderedFrames: 0,
        totalFrames: 1,
        percent: 0,
        etaSeconds: 0,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsExporting(false);
      abortExportRef.current = null;
    }
  };

  const exportStartFnRef = useRef<() => void>(() => {});
  exportStartFnRef.current = () => {
    setActiveTab('export');
    handleStartExport();
  };

  const initialExportSigRef = useRef(saveOrExportSignal);
  useEffect(() => {
    if (saveOrExportSignal !== initialExportSigRef.current) {
      initialExportSigRef.current = saveOrExportSignal;
      exportStartFnRef.current();
    }
  }, [saveOrExportSignal]);

  const tabs: Array<{ id: InspectorTab; label: string }> = [
    { id: 'frame', label: 'Frame' },
    { id: 'text', label: 'Text' },
    { id: 'cursor', label: 'Cursor' },
    { id: 'zoom', label: 'Audio' },
    { id: 'export', label: 'Export' },
  ];

  return (
    <aside className="w-[356px] border-l border-[#2E2E34] bg-[#18181B] flex flex-col shrink-0 select-none overflow-hidden">
      {/* Apple HIG Segmented Control */}
      <div className="p-2.5 border-b border-[#2E2E34] shrink-0">
        <div className="p-0.5 rounded-lg bg-[#222226] border border-[#2E2E34] grid grid-cols-5 gap-0.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`py-1.5 px-1 rounded-md text-[11px] font-medium cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[#34343C] text-[#F5F5F7] font-semibold'
                  : 'text-[#A1A1AA] hover:text-[#F5F5F7]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-4">
        {/* ==================== TAB 1: FRAME ==================== */}
        {activeTab === 'frame' && (
          <>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="section-label">Gradient &amp; Solid Backdrops</span>
                <label className="text-xs font-medium text-[#0A84FF] hover:underline flex items-center gap-1 cursor-pointer">
                  <UploadSimple size={12} />
                  <span>Custom Image</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleWallpaperUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {CURATED_BACKGROUNDS.map((preset) => {
                  const active = settings.background.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.name}
                      onClick={() =>
                        studioActions.updateSettings({ background: structuredClone(preset.config) })
                      }
                      style={{ background: backgroundConfigToCss(preset.config) }}
                      className={`h-10 rounded-lg border cursor-pointer ${
                        active
                          ? 'border-[#0A84FF] ring-2 ring-[#0A84FF]/40'
                          : 'border-[#34343C] hover:border-[#52525B]'
                      }`}
                    />
                  );
                })}
              </div>

              {/* Custom Gradient / Mesh / Solid Color Builder */}
              {settings.background.type !== 'image' && (
                <div className="p-3 rounded-xl bg-[#222226] border border-[#2E2E34] flex flex-col gap-2.5 mt-1">
                  <div className="grid grid-cols-3 gap-1 bg-[#18181B] p-0.5 rounded-lg border border-[#2E2E34]">
                    {(
                      [
                        ['gradient', 'Gradient'],
                        ['mesh', 'Mesh'],
                        ['solid', 'Solid'],
                      ] as Array<[Exclude<BackgroundPresetType, 'image'>, string]>
                    ).map(([bType, label]) => (
                      <button
                        key={bType}
                        type="button"
                        onClick={() =>
                          studioActions.updateSettings((prev) => {
                            const c0 = prev.background.colors[0] || '#1A1230';
                            const c1 = prev.background.colors[1] || '#C2415E';
                            const c2 = prev.background.colors[2] || '#F59E0B';
                            const c3 = prev.background.colors[3] || '#2563EB';
                            const nextColors =
                              bType === 'solid'
                                ? [c0]
                                : bType === 'mesh'
                                  ? [c0, c1, c2, c3]
                                  : [c0, c1, c2];
                            return {
                              ...prev,
                              background: {
                                ...prev.background,
                                type: bType,
                                presetId: 'custom',
                                colors: nextColors,
                              },
                            };
                          })
                        }
                        className={`py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                          settings.background.type === bType
                            ? 'bg-[#34343C] text-[#F5F5F7]'
                            : 'text-[#A1A1AA] hover:text-[#F5F5F7]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[#D4D4D8]">Colors</span>
                    <div className="flex items-center gap-1.5">
                      {(settings.background.type === 'solid'
                        ? [0]
                        : settings.background.type === 'mesh'
                          ? [0, 1, 2, 3]
                          : [0, 1, 2]
                      ).map((idx) => {
                        const col =
                          settings.background.colors[idx] ||
                          (idx === 0 ? '#1A1230' : idx === 1 ? '#0A84FF' : '#38BDF8');
                        return (
                          <input
                            key={idx}
                            type="color"
                            aria-label={`Backdrop color stop ${idx + 1}`}
                            value={col.startsWith('#') && col.length === 7 ? col : '#0A84FF'}
                            onChange={(e) => {
                              const val = e.target.value;
                              studioActions.updateSettings(
                                (prev) => {
                                  const cols = [...prev.background.colors];
                                  while (cols.length <= idx) cols.push('#0A84FF');
                                  cols[idx] = val;
                                  return {
                                    ...prev,
                                    background: {
                                      ...prev.background,
                                      presetId: 'custom',
                                      colors: cols,
                                    },
                                  };
                                },
                                false
                              );
                            }}
                            className="w-7 h-7 rounded-md bg-transparent border border-[#3F3F46] cursor-pointer"
                          />
                        );
                      })}
                    </div>
                  </div>

                  {settings.background.type === 'gradient' && (
                    <div className="flex flex-col gap-1">
                      <div className="flex justify-between text-xs text-[#D4D4D8]">
                        <span>Angle</span>
                        <span className="font-mono-code text-[#A1A1AA]">
                          {settings.background.angleDeg}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        step={5}
                        value={settings.background.angleDeg}
                        onChange={(e) =>
                          studioActions.updateSettings(
                            (prev) => ({
                              ...prev,
                              background: {
                                ...prev.background,
                                presetId: 'custom',
                                angleDeg: Number(e.target.value),
                              },
                            }),
                            false
                          )
                        }
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {settings.background.type === 'image' && (
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs text-[#D4D4D8]">
                  <span>Image Blur</span>
                  <span className="font-mono-code text-[#A1A1AA]">
                    {settings.background.wallpaperBlur} px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={48}
                  step={1}
                  value={settings.background.wallpaperBlur}
                  onChange={(e) =>
                    studioActions.updateSettings(
                      (prev) => ({
                        ...prev,
                        background: {
                          ...prev.background,
                          wallpaperBlur: Number(e.target.value),
                        },
                      }),
                      false
                    )
                  }
                />
              </div>
            )}

            <div className="flex flex-col gap-2">
              <span className="section-label">Aspect Ratio</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['16:9', '16:9'],
                    ['9:16', '9:16'],
                    ['1:1', '1:1'],
                    ['4:3', '4:3'],
                    ['16:10', '16:10'],
                    ['native', 'Native'],
                  ] as Array<[AspectRatioPreset, string]>
                ).map(([ratio, label]) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => studioActions.updateSettings({ aspectRatio: ratio })}
                    className={`py-1.5 px-2 rounded-lg text-xs font-medium border cursor-pointer ${
                      settings.aspectRatio === ratio
                        ? 'bg-[#1D2A3A] border-[#0A84FF] text-[#F5F5F7]'
                        : 'bg-[#222226] border-[#2E2E34] text-[#A1A1AA] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Free Video Crop (Padding & Frame Wrap Tightly Around Cropped Video) */}
            <div className="p-3.5 rounded-xl bg-[#222226] border border-[#2E2E34] flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Crop size={14} className="text-[#0A84FF]" />
                  <span className="text-xs font-semibold text-[#F5F5F7]">Video Crop</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {hasCrop && (
                    <button
                      type="button"
                      onClick={() => studioActions.resetVideoCrop()}
                      className="h-6 px-2 rounded-md bg-[#2A2A30] hover:bg-[#34343C] text-[11px] text-[#A1A1AA] hover:text-white flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowCounterClockwise size={11} />
                      <span>Reset</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => studioActions.setCropMode(!cropMode)}
                    className={`h-6 px-2.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                      cropMode
                        ? 'bg-[#0A84FF] text-white'
                        : 'bg-[#2C2C34] hover:bg-[#383842] text-[#F5F5F7]'
                    }`}
                  >
                    {cropMode ? 'Done Cropping' : 'Free Crop'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => studioActions.updateVideoCrop({ bottom: 0.045 })}
                  className="py-1 px-1.5 rounded-md bg-[#1B1B1F] hover:bg-[#2A2A32] border border-[#2E2E34] text-[10px] font-medium text-[#D4D4D8] cursor-pointer"
                >
                  No Taskbar
                </button>
                <button
                  type="button"
                  onClick={() => studioActions.updateVideoCrop({ top: 0.065 })}
                  className="py-1 px-1.5 rounded-md bg-[#1B1B1F] hover:bg-[#2A2A32] border border-[#2E2E34] text-[10px] font-medium text-[#D4D4D8] cursor-pointer"
                >
                  No Top Bar
                </button>
                <button
                  type="button"
                  onClick={() => studioActions.updateVideoCrop({ top: 0.065, bottom: 0.045 })}
                  className="py-1 px-1.5 rounded-md bg-[#1B1B1F] hover:bg-[#2A2A32] border border-[#2E2E34] text-[10px] font-medium text-[#D4D4D8] cursor-pointer"
                >
                  Clean Window
                </button>
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-0.5">
                {(
                  [
                    ['top', 'Top'],
                    ['bottom', 'Bottom'],
                    ['left', 'Left'],
                    ['right', 'Right'],
                  ] as const
                ).map(([edge, label]) => (
                  <div key={edge} className="flex flex-col gap-0.5">
                    <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                      <span>{label}</span>
                      <span className="font-mono-code text-[#A1A1AA]">
                        {Math.round(activeCrop[edge] * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.45}
                      step={0.005}
                      value={activeCrop[edge]}
                      onChange={(e) =>
                        studioActions.updateVideoCrop({ [edge]: Number(e.target.value) }, false)
                      }
                    />
                  </div>
                ))}
              </div>

              {telemetry && (
                <div className="flex items-center justify-between text-[10px] text-[#A1A1AA] font-mono-code pt-1 border-t border-[#2E2E34]">
                  <span>Cropped Area</span>
                  <span>
                    {Math.round((1 - activeCrop.left - activeCrop.right) * telemetry.sourceWidth)}×
                    {Math.round((1 - activeCrop.top - activeCrop.bottom) * telemetry.sourceHeight)} px
                  </span>
                </div>
              )}
            </div>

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
                  min={0}
                  max={0.2}
                  step={0.005}
                  value={settings.padding}
                  onChange={(e) =>
                    studioActions.updateSettings({ padding: Number(e.target.value) }, false)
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
                  max={44}
                  step={1}
                  value={settings.cornerRadius}
                  onChange={(e) =>
                    studioActions.updateSettings({ cornerRadius: Number(e.target.value) }, false)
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
                    studioActions.updateSettings({ shadowIntensity: Number(e.target.value) }, false)
                  }
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="section-label">Window Chrome</span>
              <select
                value={settings.windowFrame}
                onChange={(e) =>
                  studioActions.updateSettings({ windowFrame: e.target.value as WindowFrameStyle })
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
                    studioActions.updateSettings({ windowTitle: e.target.value }, false)
                  }
                  placeholder="Window title…"
                  className="h-9 px-3 rounded-lg bg-[#222226] border border-[#32323A] text-xs text-[#F5F5F7] outline-none"
                />
              )}
            </div>
          </>
        )}

        {/* ==================== TAB 2: ON-SCREEN TEXT ==================== */}
        {activeTab === 'text' && (
          <>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => studioActions.addTextOverlayAtPlayhead()}
                className="h-9 w-full rounded-xl bg-[#0A84FF] hover:bg-[#1E90FF] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus weight="bold" size={13} />
                <span>Add On-Screen Text at Playhead</span>
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    studioActions.addTextOverlayAtPlayhead({
                      text: 'Key Takeaway',
                      fontSize: 56,
                      fontWeight: 800,
                      backplate: 'none',
                      color: '#FFFFFF',
                      shadow: true,
                    })
                  }
                  className="py-1.5 px-2.5 rounded-lg bg-[#222226] hover:bg-[#2A2A30] border border-[#2E2E34] text-[11px] font-medium text-[#E4E4E7] cursor-pointer"
                >
                  + Clean Headline
                </button>
                <button
                  type="button"
                  onClick={() =>
                    studioActions.addTextOverlayAtPlayhead({
                      text: 'Step 1 — Configure Studio',
                      fontSize: 36,
                      fontWeight: 700,
                      backplate: 'pill',
                      backgroundColor: '#0A84FF',
                      backgroundOpacity: 0.95,
                      color: '#FFFFFF',
                    })
                  }
                  className="py-1.5 px-2.5 rounded-lg bg-[#222226] hover:bg-[#2A2A30] border border-[#2E2E34] text-[11px] font-medium text-[#E4E4E7] cursor-pointer"
                >
                  + Accent Pill Badge
                </button>
              </div>
            </div>

            {textOverlays.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#222226] border border-[#2E2E34] text-xs text-[#A1A1AA] leading-relaxed">
                Click <strong className="text-[#F5F5F7]">Add On-Screen Text</strong> (or press{' '}
                <code className="font-mono-code text-[#F5F5F7]">T</code>) to place titles, captions,
                or callout badges anywhere on your video. Drag text directly on the canvas to position
                it.
              </div>
            ) : (
              <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto">
                <span className="section-label">Timeline Text Layers ({textOverlays.length})</span>
                {textOverlays.map((seg) => {
                  const active = seg.id === selectedTextId;
                  return (
                    <div
                      key={seg.id}
                      onClick={() => {
                        studioActions.selectTextOverlay(seg.id);
                        studioActions.setPlayheadOutputMs(
                          Math.min(seg.endMs, seg.startMs + Math.min(250, (seg.endMs - seg.startMs) / 2))
                        );
                      }}
                      className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 cursor-pointer ${
                        active
                          ? 'bg-[#1D2A3A] border-[#0A84FF] text-[#F5F5F7]'
                          : 'bg-[#222226] border-[#2E2E34] text-[#D4D4D8] hover:border-[#4B4B57]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <TextT size={13} className="text-[#FFD60A] shrink-0" />
                        <span className="text-xs font-medium truncate">
                          {seg.text.replace(/\r?\n/g, ' ') || 'Text'}
                        </span>
                      </div>
                      <span className="font-mono-code text-[10px] text-[#A1A1AA] shrink-0">
                        {formatTimecode(seg.startMs, false)}–{formatTimecode(seg.endMs, false)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {selectedText && (
              <div className="p-3.5 rounded-xl bg-[#222226] border border-[#0A84FF]/45 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F5F5F7]">Selected Text Layer</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      title="Duplicate Text Layer"
                      onClick={() => studioActions.duplicateTextOverlay(selectedText.id)}
                      className="text-xs text-[#A1A1AA] hover:text-[#F5F5F7] flex items-center gap-1 cursor-pointer"
                    >
                      <Copy size={12} />
                      <span>Duplicate</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => studioActions.deleteTextOverlay(selectedText.id)}
                      className="text-xs text-[#FCA5A5] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Trash size={12} />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>

                <textarea
                  rows={3}
                  value={selectedText.text}
                  onChange={(e) =>
                    studioActions.updateTextOverlay(
                      selectedText.id,
                      { text: e.target.value },
                      false
                    )
                  }
                  placeholder="Enter on-screen text (supports multiple lines)…"
                  className="w-full p-2.5 rounded-lg bg-[#141417] border border-[#32323A] text-xs text-[#F5F5F7] outline-none resize-y select-text"
                />

                {/* Font Family & Weight */}
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['sans', 'Sans'],
                      ['mono', 'Mono'],
                      ['serif', 'Serif'],
                    ] as Array<[OverlayFontFamily, string]>
                  ).map(([fam, label]) => (
                    <button
                      key={fam}
                      type="button"
                      onClick={() =>
                        studioActions.updateTextOverlay(selectedText.id, { fontFamily: fam })
                      }
                      className={`py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                        selectedText.fontFamily === fam
                          ? 'bg-[#1D2A3A] border-[#0A84FF] text-white'
                          : 'bg-[#18181B] border-[#2E2E34] text-[#A1A1AA]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      [500, 'Medium'],
                      [700, 'Bold'],
                      [800, 'Heavy'],
                    ] as const
                  ).map(([wt, label]) => (
                    <button
                      key={wt}
                      type="button"
                      onClick={() =>
                        studioActions.updateTextOverlay(selectedText.id, { fontWeight: wt })
                      }
                      className={`py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                        selectedText.fontWeight === wt
                          ? 'bg-[#1D2A3A] border-[#0A84FF] text-white'
                          : 'bg-[#18181B] border-[#2E2E34] text-[#A1A1AA]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Font Size & Alignment */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-xs text-[#E4E4E7]">
                    <span>Font Size</span>
                    <span className="font-mono-code text-[#A1A1AA]">{selectedText.fontSize} px</span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={120}
                    step={1}
                    value={selectedText.fontSize}
                    onChange={(e) =>
                      studioActions.updateTextOverlay(
                        selectedText.id,
                        { fontSize: Number(e.target.value) },
                        false
                      )
                    }
                  />
                </div>

                <div className="grid grid-cols-3 gap-1">
                  {(['left', 'center', 'right'] as const).map((al) => (
                    <button
                      key={al}
                      type="button"
                      onClick={() =>
                        studioActions.updateTextOverlay(selectedText.id, { textAlign: al })
                      }
                      className={`py-1 rounded-lg text-[11px] font-medium capitalize border cursor-pointer ${
                        selectedText.textAlign === al
                          ? 'bg-[#34343C] border-[#4B4B57] text-white'
                          : 'bg-[#18181B] border-[#2E2E34] text-[#A1A1AA]'
                      }`}
                    >
                      {al}
                    </button>
                  ))}
                </div>

                {/* Text Color Swatches + Picker */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[#E4E4E7]">Text Color</span>
                  <div className="flex items-center gap-1.5">
                    {['#FFFFFF', '#111113', '#FFD60A', '#0A84FF', '#30D158', '#FF453A'].map(
                      (col) => (
                        <button
                          key={col}
                          type="button"
                          aria-label={`Text color ${col}`}
                          onClick={() =>
                            studioActions.updateTextOverlay(selectedText.id, { color: col })
                          }
                          style={{ backgroundColor: col }}
                          className={`w-5 h-5 rounded-full border border-[#3F3F46] cursor-pointer ${
                            selectedText.color.toUpperCase() === col ? 'ring-2 ring-[#0A84FF]' : ''
                          }`}
                        />
                      )
                    )}
                    <input
                      type="color"
                      aria-label="Custom text color"
                      value={
                        selectedText.color.startsWith('#') && selectedText.color.length === 7
                          ? selectedText.color
                          : '#FFFFFF'
                      }
                      onChange={(e) =>
                        studioActions.updateTextOverlay(
                          selectedText.id,
                          { color: e.target.value },
                          false
                        )
                      }
                      className="w-6 h-6 rounded bg-transparent border border-[#3F3F46] cursor-pointer"
                    />
                  </div>
                </div>

                {/* Backplate Style */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs text-[#E4E4E7]">Background Box</span>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ['glass-dark', 'Dark Card'],
                        ['pill', 'Capsule Pill'],
                        ['solid-accent', 'Solid Badge'],
                        ['none', 'No Background'],
                      ] as Array<[OverlayBackplateStyle, string]>
                    ).map(([bp, label]) => (
                      <button
                        key={bp}
                        type="button"
                        onClick={() =>
                          studioActions.updateTextOverlay(selectedText.id, {
                            backplate: bp,
                            ...(bp === 'solid-accent' && selectedText.backgroundColor === '#111116'
                              ? { backgroundColor: '#0A84FF' }
                              : {}),
                          })
                        }
                        className={`py-1.5 rounded-lg text-[11px] font-medium border cursor-pointer ${
                          selectedText.backplate === bp
                            ? 'bg-[#1D2A3A] border-[#0A84FF] text-white'
                            : 'bg-[#18181B] border-[#2E2E34] text-[#A1A1AA]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {selectedText.backplate !== 'none' && (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[#D4D4D8]">Box Fill</span>
                      <input
                        type="color"
                        aria-label="Text background color"
                        value={
                          selectedText.backgroundColor.startsWith('#') &&
                          selectedText.backgroundColor.length === 7
                            ? selectedText.backgroundColor
                            : '#111116'
                        }
                        onChange={(e) =>
                          studioActions.updateTextOverlay(
                            selectedText.id,
                            { backgroundColor: e.target.value },
                            false
                          )
                        }
                        className="w-6 h-6 rounded bg-transparent border border-[#3F3F46] cursor-pointer"
                      />
                    </div>
                    <div className="flex-1 flex flex-col gap-0.5">
                      <span className="text-[10px] text-[#A1A1AA] text-right font-mono-code">
                        Opacity {Math.round(selectedText.backgroundOpacity * 100)}%
                      </span>
                      <input
                        type="range"
                        min={0.15}
                        max={1}
                        step={0.05}
                        value={selectedText.backgroundOpacity}
                        onChange={(e) =>
                          studioActions.updateTextOverlay(
                            selectedText.id,
                            { backgroundOpacity: Number(e.target.value) },
                            false
                          )
                        }
                      />
                    </div>
                  </div>
                )}

                {/* Entrance Motion & Shadow */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs text-[#E4E4E7]">Motion Animation</span>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        ['pop-spring', 'Spring'],
                        ['slide-up', 'Slide'],
                        ['fade', 'Fade'],
                        ['none', 'None'],
                      ] as Array<[OverlayAnimationStyle, string]>
                    ).map(([anim, label]) => (
                      <button
                        key={anim}
                        type="button"
                        onClick={() =>
                          studioActions.updateTextOverlay(selectedText.id, { animation: anim })
                        }
                        className={`py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
                          selectedText.animation === anim
                            ? 'bg-[#1D2A3A] border-[#0A84FF] text-white'
                            : 'bg-[#18181B] border-[#2E2E34] text-[#A1A1AA]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quick 3x3 Stage Position Presets */}
                <div className="flex items-center justify-between pt-1 border-t border-[#323238]">
                  <span className="text-xs text-[#D4D4D8]">Snap Position</span>
                  <div className="grid grid-cols-3 gap-1">
                    {[
                      [0.2, 0.14, '↖'],
                      [0.5, 0.14, '↑'],
                      [0.8, 0.14, '↗'],
                      [0.2, 0.5, '←'],
                      [0.5, 0.5, '•'],
                      [0.8, 0.5, '→'],
                      [0.2, 0.86, '↙'],
                      [0.5, 0.86, '↓'],
                      [0.8, 0.86, '↘'],
                    ].map(([px, py, sym], idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          studioActions.updateTextOverlay(selectedText.id, {
                            x: px as number,
                            y: py as number,
                          })
                        }
                        className="w-6 h-6 rounded bg-[#18181B] hover:bg-[#2E2E36] border border-[#2E2E34] text-[11px] text-[#D4D4D8] cursor-pointer"
                      >
                        {sym}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-between text-xs text-[#E4E4E7] cursor-pointer">
                  <span>Drop Shadow</span>
                  <input
                    type="checkbox"
                    checked={selectedText.shadow}
                    onChange={(e) =>
                      studioActions.updateTextOverlay(selectedText.id, { shadow: e.target.checked })
                    }
                    className="accent-[#0A84FF] w-4 h-4"
                  />
                </label>
              </div>
            )}
          </>
        )}

        {/* ==================== TAB 3: CURSOR ==================== */}
        {activeTab === 'cursor' && (
          <>
            <div className="p-3.5 rounded-xl bg-[#222226] border border-[#2E2E34] flex flex-col gap-2">
              <label className="flex items-center justify-between text-xs font-medium text-[#F5F5F7] cursor-pointer">
                <span>Vector Studio Cursor</span>
                <input
                  type="checkbox"
                  checked={settings.showCustomCursor && !settings.osCursorBakedInVideo}
                  onChange={(e) =>
                    studioActions.updateSettings({
                      showCustomCursor: e.target.checked,
                      osCursorBakedInVideo: !e.target.checked,
                    })
                  }
                  className="accent-[#0A84FF] w-4 h-4"
                />
              </label>
              <p className="text-[11px] text-[#A1A1AA] leading-relaxed">
                Renders a crisp vector pointer along the lookahead spring trajectory.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <span className="section-label">Spring Smoothing</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['raw', 'Raw'],
                    ['snappy', 'Snappy (28 ms)'],
                    ['smooth', 'Smooth (52 ms)'],
                    ['cinematic', 'Cinematic (84 ms)'],
                  ] as Array<[SmoothingPreset, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => studioActions.updateSettings({ cursorSmoothing: id })}
                    className={`py-2 px-2.5 rounded-lg text-xs font-medium border cursor-pointer ${
                      settings.cursorSmoothing === id
                        ? 'bg-[#1D2A3A] border-[#0A84FF] text-[#F5F5F7]'
                        : 'bg-[#222226] border-[#2E2E34] text-[#A1A1AA] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="section-label">Pointer Style</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['studio-dark', 'Studio Dark'],
                    ['macos-sleek', 'macOS Pointer'],
                    ['arctic-white', 'Clean White'],
                    ['edsimz-coral', 'Signal Accent'],
                  ] as Array<[CursorSkinId, string]>
                ).map(([skin, label]) => (
                  <button
                    key={skin}
                    type="button"
                    onClick={() => studioActions.updateSettings({ cursorSkin: skin })}
                    className={`py-2 px-2.5 rounded-lg text-xs font-medium border cursor-pointer ${
                      settings.cursorSkin === skin
                        ? 'bg-[#1D2A3A] border-[#0A84FF] text-[#F5F5F7]'
                        : 'bg-[#222226] border-[#2E2E34] text-[#A1A1AA] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#222226] border border-[#2E2E34] flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-[#E4E4E7]">
                  <span>Cursor Size</span>
                  <span className="font-mono-code text-[#A1A1AA]">
                    {settings.cursorSize.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.8}
                  max={3.0}
                  step={0.05}
                  value={settings.cursorSize}
                  onChange={(e) =>
                    studioActions.updateSettings({ cursorSize: Number(e.target.value) }, false)
                  }
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-[#E4E4E7]">
                  <span>Motion Blur</span>
                  <span className="font-mono-code text-[#A1A1AA]">
                    {Math.round(settings.motionBlur * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.motionBlur}
                  onChange={(e) =>
                    studioActions.updateSettings({ motionBlur: Number(e.target.value) }, false)
                  }
                />
              </div>

              <label className="flex items-center justify-between text-xs text-[#E4E4E7] cursor-pointer pt-1 border-t border-[#323238]">
                <span>Velocity Sway</span>
                <input
                  type="checkbox"
                  checked={settings.cursorSway}
                  onChange={(e) => studioActions.updateSettings({ cursorSway: e.target.checked })}
                  className="accent-[#0A84FF] w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-[#E4E4E7] cursor-pointer">
                <span>Click Ripples</span>
                <input
                  type="checkbox"
                  checked={settings.clickRipple}
                  onChange={(e) => studioActions.updateSettings({ clickRipple: e.target.checked })}
                  className="accent-[#0A84FF] w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-[#E4E4E7] cursor-pointer">
                <span>Keyboard Shortcut HUD</span>
                <input
                  type="checkbox"
                  checked={settings.showKeystrokes}
                  onChange={(e) =>
                    studioActions.updateSettings({ showKeystrokes: e.target.checked })
                  }
                  className="accent-[#0A84FF] w-4 h-4"
                />
              </label>
            </div>
          </>
        )}

        {/* ==================== TAB 3: AUDIO & ZOOM ==================== */}
        {activeTab === 'zoom' && (
          <>
            <div className="p-3.5 rounded-xl bg-[#222226] border border-[#2E2E34] flex flex-col gap-3">
              <label className="flex items-center justify-between text-xs font-medium text-[#F5F5F7] cursor-pointer">
                <span>Camera Zooms &amp; 45% Cage</span>
                <input
                  type="checkbox"
                  checked={settings.applyZooms}
                  onChange={(e) => studioActions.updateSettings({ applyZooms: e.target.checked })}
                  className="accent-[#0A84FF] w-4 h-4"
                />
              </label>

              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    ['shallow', '1.5×'],
                    ['moderate', '1.95×'],
                    ['deep', '2.4×'],
                    ['maximum', '2.9×'],
                  ] as Array<[Exclude<ZoomDepthPreset, 'custom'>, string]>
                ).map(([depth, label]) => (
                  <button
                    key={depth}
                    type="button"
                    onClick={() => studioActions.regenerateAutoZooms(depth)}
                    className={`py-1.5 rounded-lg font-mono-code text-xs font-medium border cursor-pointer ${
                      settings.defaultZoomDepth === depth
                        ? 'bg-[#0A84FF] border-[#0A84FF] text-white'
                        : 'bg-[#18181B] border-[#2E2E34] text-[#A1A1AA] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {selectedZoom && (
              <div className="p-3.5 rounded-xl bg-[#222226] border border-[#0A84FF]/50 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-[#F5F5F7]">Selected Zoom</span>
                    {selectedZoom.focusReason === 'input' && (
                      <span className="px-1.5 py-0.5 rounded bg-[#0A84FF]/20 border border-[#0A84FF]/40 text-[10px] font-medium text-[#7CC0FF]">
                        Input Field
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => studioActions.deleteZoomSegment(selectedZoom.id)}
                    className="text-xs text-[#FCA5A5] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Trash size={12} />
                    <span>Remove</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      studioActions.updateZoomSegment(selectedZoom.id, { mode: 'follow-cursor' })
                    }
                    className={`py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                      selectedZoom.mode === 'follow-cursor'
                        ? 'bg-[#0A84FF] text-white border-[#0A84FF]'
                        : 'bg-[#18181B] text-[#A1A1AA] border-[#2E2E34]'
                    }`}
                  >
                    Follow Cursor
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      studioActions.updateZoomSegment(selectedZoom.id, { mode: 'manual' })
                    }
                    className={`py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                      selectedZoom.mode === 'manual'
                        ? 'bg-[#0A84FF] text-white border-[#0A84FF]'
                        : 'bg-[#18181B] text-[#A1A1AA] border-[#2E2E34]'
                    }`}
                  >
                    Pinned Target
                  </button>
                </div>

                {selectedZoom.mode === 'manual' && (
                  <button
                    type="button"
                    onClick={() =>
                      studioActions.setPickingManualZoomTarget(!pickingManualZoomTarget)
                    }
                    className="h-8 rounded-lg bg-[#18181B] hover:bg-[#26262B] border border-[#34343C] text-xs font-medium text-[#F5F5F7] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Crosshair size={14} />
                    <span>
                      {pickingManualZoomTarget
                        ? 'Click on Canvas…'
                        : `Pick Focus (${Math.round(selectedZoom.targetX * 100)}%, ${Math.round(
                            selectedZoom.targetY * 100
                          )}%)`}
                    </span>
                  </button>
                )}

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-xs text-[#E4E4E7]">
                    <span>Magnification</span>
                    <span className="font-mono-code text-[#A1A1AA]">
                      {scaleForZoomDepth(selectedZoom.depth, selectedZoom.scale).toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1.25}
                    max={3.6}
                    step={0.05}
                    value={selectedZoom.scale}
                    onChange={(e) =>
                      studioActions.updateZoomSegment(
                        selectedZoom.id,
                        { depth: 'custom', scale: Number(e.target.value) },
                        false
                      )
                    }
                  />
                </div>
              </div>
            )}

            {/* Multi-Track Audio Mixer */}
            <div className="p-3.5 rounded-xl bg-[#222226] border border-[#2E2E34] flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="section-label">Audio Tracks</span>
                <label className="text-xs font-medium text-[#0A84FF] hover:underline flex items-center gap-1 cursor-pointer">
                  <UploadSimple size={12} />
                  <span>Add Audio</span>
                  <input
                    type="file"
                    accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac,.webm"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) studioActions.importCustomAudioTrack(file);
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              {audioTracks.length === 0 ? (
                <p className="text-[11px] text-[#A1A1AA] leading-relaxed">
                  No audio tracks yet. Click Add Audio to import music or voiceover.
                </p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {audioTracks.map((track) => (
                    <div
                      key={track.id}
                      className="p-2.5 rounded-lg bg-[#18181B] border border-[#2E2E34] flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#F5F5F7] truncate">
                          {track.name}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              studioActions.updateAudioTrack(track.id, { muted: !track.muted })
                            }
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                              track.muted
                                ? 'bg-[#FF453A] text-white'
                                : 'bg-[#26262B] text-[#A1A1AA] hover:text-white'
                            }`}
                          >
                            {track.muted ? 'Muted' : 'Mute'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              studioActions.updateAudioTrack(track.id, { solo: !track.solo })
                            }
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                              track.solo
                                ? 'bg-[#0A84FF] text-white'
                                : 'bg-[#26262B] text-[#A1A1AA] hover:text-white'
                            }`}
                          >
                            Solo
                          </button>
                          <button
                            type="button"
                            aria-label="Delete audio track"
                            onClick={() => studioActions.deleteAudioTrack(track.id)}
                            className="p-1 rounded hover:bg-[#3A2020] text-[#A1A1AA] hover:text-[#FCA5A5] cursor-pointer"
                          >
                            <Trash size={12} />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col gap-1">
                        <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                          <span>Volume</span>
                          <span className="font-mono-code text-[#A1A1AA]">
                            {Math.round(track.volume * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={2}
                          step={0.05}
                          value={track.volume}
                          onChange={(e) =>
                            studioActions.updateAudioTrack(
                              track.id,
                              { volume: Number(e.target.value) },
                              false
                            )
                          }
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[10px] text-[#A1A1AA]">
                            Fade In: {(track.fadeInMs / 1000).toFixed(1)}s
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={3000}
                            step={100}
                            value={track.fadeInMs}
                            onChange={(e) =>
                              studioActions.updateAudioTrack(
                                track.id,
                                { fadeInMs: Number(e.target.value) },
                                false
                              )
                            }
                          />
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[10px] text-[#A1A1AA]">
                            Fade Out: {(track.fadeOutMs / 1000).toFixed(1)}s
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={3000}
                            step={100}
                            value={track.fadeOutMs}
                            onChange={(e) =>
                              studioActions.updateAudioTrack(
                                track.id,
                                { fadeOutMs: Number(e.target.value) },
                                false
                              )
                            }
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {webcamVideoUrl && (
              <div className="p-3.5 rounded-xl bg-[#222226] border border-[#2E2E34] flex flex-col gap-3">
                <label className="flex items-center justify-between text-xs font-medium text-[#F5F5F7] cursor-pointer">
                  <span>Camera Overlay</span>
                  <input
                    type="checkbox"
                    checked={settings.webcam.enabled}
                    onChange={(e) =>
                      studioActions.updateSettings((prev) => ({
                        ...prev,
                        webcam: { ...prev.webcam, enabled: e.target.checked },
                      }))
                    }
                    className="accent-[#0A84FF] w-4 h-4"
                  />
                </label>

                <div className="grid grid-cols-3 gap-1.5">
                  {(['circle', 'squircle', 'landscape'] as WebcamShape[]).map((sh) => (
                    <button
                      key={sh}
                      type="button"
                      onClick={() =>
                        studioActions.updateSettings((prev) => ({
                          ...prev,
                          webcam: { ...prev.webcam, shape: sh },
                        }))
                      }
                      className={`py-1.5 rounded-lg text-[11px] font-medium capitalize border cursor-pointer ${
                        settings.webcam.shape === sh
                          ? 'bg-[#1D2A3A] border-[#0A84FF] text-white'
                          : 'bg-[#18181B] border-[#2E2E34] text-[#A1A1AA]'
                      }`}
                    >
                      {sh}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['bottom-right', 'Bottom Right'],
                      ['bottom-left', 'Bottom Left'],
                      ['top-right', 'Top Right'],
                      ['top-left', 'Top Left'],
                    ] as Array<[WebcamCorner, string]>
                  ).map(([corner, label]) => (
                    <button
                      key={corner}
                      type="button"
                      onClick={() =>
                        studioActions.updateSettings((prev) => ({
                          ...prev,
                          webcam: { ...prev.webcam, corner },
                        }))
                      }
                      className={`py-1.5 rounded-lg text-[11px] font-medium border cursor-pointer ${
                        settings.webcam.corner === corner
                          ? 'bg-[#1D2A3A] border-[#0A84FF] text-white'
                          : 'bg-[#18181B] border-[#2E2E34] text-[#A1A1AA]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* ==================== TAB 4: EXPORT ==================== */}
        {activeTab === 'export' && (
          <>
            <div className="flex flex-col gap-2">
              <span className="section-label">Format</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['mp4', 'MP4 (H.264)'],
                    ['webm', 'WebM (VP9)'],
                  ] as const
                ).map(([fmt, label]) => (
                  <button
                    key={fmt}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setExportOptions((o) => ({ ...o, format: fmt }))}
                    className={`py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                      exportOptions.format === fmt
                        ? 'bg-[#1D2A3A] border-[#0A84FF] text-[#F5F5F7]'
                        : 'bg-[#222226] border-[#2E2E34] text-[#A1A1AA] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="section-label">Resolution</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['720p', '720p HD'],
                    ['1080p', '1080p Full HD'],
                    ['1440p', '1440p QHD'],
                    ['4k', '4K Ultra HD'],
                  ] as const
                ).map(([res, label]) => (
                  <button
                    key={res}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setExportOptions((o) => ({ ...o, resolution: res }))}
                    className={`py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                      exportOptions.resolution === res
                        ? 'bg-[#1D2A3A] border-[#0A84FF] text-[#F5F5F7]'
                        : 'bg-[#222226] border-[#2E2E34] text-[#A1A1AA] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <span className="section-label">Frame Rate</span>
                <div className="grid grid-cols-2 gap-1 bg-[#222226] p-0.5 rounded-lg border border-[#2E2E34]">
                  {([60, 30] as const).map((fps) => (
                    <button
                      key={fps}
                      type="button"
                      disabled={isExporting}
                      onClick={() => setExportOptions((o) => ({ ...o, fps }))}
                      className={`py-1.5 rounded-md font-mono-code text-xs font-medium cursor-pointer ${
                        exportOptions.fps === fps
                          ? 'bg-[#34343C] text-[#F5F5F7]'
                          : 'text-[#A1A1AA] hover:text-[#F5F5F7]'
                      }`}
                    >
                      {fps}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="section-label">Quality</span>
                <select
                  disabled={isExporting}
                  value={exportOptions.quality}
                  onChange={(e) =>
                    setExportOptions((o) => ({
                      ...o,
                      quality: e.target.value as ExportOptions['quality'],
                    }))
                  }
                  className="h-8 px-2.5 rounded-lg bg-[#222226] border border-[#2E2E34] text-xs text-[#F5F5F7] outline-none"
                >
                  <option value="standard">Standard</option>
                  <option value="high">High</option>
                  <option value="ultra">Master</option>
                </select>
              </div>
            </div>

            {!isExporting ? (
              <button
                type="button"
                onClick={handleStartExport}
                className="h-10 w-full rounded-xl bg-[#0A84FF] hover:bg-[#1E90FF] text-white font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <Export weight="bold" size={15} />
                <span>Export {exportOptions.format.toUpperCase()} Video</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => abortExportRef.current?.abort()}
                className="h-10 w-full rounded-xl bg-[#26262B] hover:bg-[#323238] border border-[#34343C] text-[#F5F5F7] text-xs font-medium cursor-pointer"
              >
                Cancel Export
              </button>
            )}

            {exportProgress && (
              <div className="p-3.5 rounded-xl bg-[#222226] border border-[#2E2E34] flex flex-col gap-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#F5F5F7] capitalize">
                    {exportProgress.phase === 'done'
                      ? 'Export Complete'
                      : exportProgress.phase === 'error'
                        ? 'Export Failed'
                        : `${exportProgress.phase.replace('-', ' ')}…`}
                  </span>
                  <span className="font-mono-code text-[#A1A1AA]">{exportProgress.percent}%</span>
                </div>

                <div className="h-1.5 w-full rounded-full bg-[#323238] overflow-hidden">
                  <div
                    style={{ width: `${exportProgress.percent}%` }}
                    className={`h-full transition-all duration-150 ${
                      exportProgress.phase === 'done'
                        ? 'bg-[#30D158]'
                        : exportProgress.phase === 'error'
                          ? 'bg-[#FF453A]'
                          : 'bg-[#0A84FF]'
                    }`}
                  />
                </div>

                {exportProgress.phase === 'rendering' && (
                  <div className="flex justify-between font-mono-code text-[11px] text-[#A1A1AA]">
                    <span>
                      {exportProgress.renderedFrames}/{exportProgress.totalFrames}
                      {exportProgress.fpsSpeed ? ` • ${exportProgress.fpsSpeed} fps` : ''}
                    </span>
                    <span>~{exportProgress.etaSeconds}s left</span>
                  </div>
                )}

                {exportProgress.phase === 'error' && (
                  <p className="text-xs text-[#FCA5A5]">{exportProgress.errorMessage}</p>
                )}

                {exportProgress.phase === 'done' && exportProgress.outputPath && (
                  <div className="flex flex-col gap-2 pt-1">
                    <div className="flex items-center gap-1.5 text-xs text-[#30D158] font-medium">
                      <CheckCircle weight="fill" size={15} />
                      <span className="truncate">{exportProgress.outputPath}</span>
                    </div>
                    {window.edsimz && (
                      <button
                        type="button"
                        onClick={() =>
                          window.edsimz?.revealInFolder(exportProgress.outputPath || '')
                        }
                        className="h-8 rounded-lg bg-[#2C2C31] hover:bg-[#36363D] text-xs font-medium text-[#F5F5F7] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <FolderOpen size={14} />
                        <span>Show in Explorer</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
