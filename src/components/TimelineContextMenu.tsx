import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  Check,
  Copy,
  Crop,
  Crosshair,
  Eye,
  EyeSlash,
  Headphones,
  LinkBreak,
  MagnifyingGlassPlus,
  MusicNotesPlus,
  Scissors,
  Sparkle,
  SpeakerHigh,
  SpeakerSlash,
  Target,
  TextT,
  Trash,
} from '@phosphor-icons/react';
import { formatTimecode, mapSourceTimeToOutput } from '../engine/timelineMath';
import type {
  OverlayAnimationStyle,
  OverlayBackplateStyle,
  ZoomDepthPreset,
} from '../shared/types';
import { studioActions, useStudioStore } from '../store/studioStore';

export type TimelineContextTarget =
  | { kind: 'zoom'; zoomId: string; outputTimeMs: number }
  | { kind: 'clip'; clipId: string; outputTimeMs: number }
  | { kind: 'audio'; audioId: string; outputTimeMs: number }
  | { kind: 'text'; textId: string; outputTimeMs: number }
  | { kind: 'lane-zoom'; outputTimeMs: number }
  | { kind: 'lane-text'; outputTimeMs: number }
  | { kind: 'lane-audio'; outputTimeMs: number };

export interface TimelineContextMenuState {
  clientX: number;
  clientY: number;
  target: TimelineContextTarget;
}

interface TimelineContextMenuProps {
  menu: TimelineContextMenuState | null;
  onClose: () => void;
  onTriggerImportAudio: () => void;
}

const ZOOM_QUICK_LEVELS: Array<{
  label: string;
  scale: number;
  depth: ZoomDepthPreset;
}> = [
  { label: '1.2×', scale: 1.2, depth: 'custom' },
  { label: '1.5×', scale: 1.5, depth: 'shallow' },
  { label: '1.95×', scale: 1.95, depth: 'moderate' },
  { label: '2.4×', scale: 2.4, depth: 'deep' },
  { label: '2.9×', scale: 2.9, depth: 'maximum' },
  { label: '3.4×', scale: 3.4, depth: 'custom' },
];

export const TimelineContextMenu: React.FC<TimelineContextMenuProps> = ({
  menu,
  onClose,
  onTriggerImportAudio,
}) => {
  const telemetry = useStudioStore((s) => s.telemetry);
  const zoomSegments = useStudioStore((s) => s.zoomSegments);
  const trimClips = useStudioStore((s) => s.trimClips);
  const audioTracks = useStudioStore((s) => s.audioTracks);
  const textOverlays = useStudioStore((s) => s.textOverlays);
  const applyZooms = useStudioStore((s) => s.settings.applyZooms);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = el ? el.offsetWidth : 268;
    const h = el ? el.offsetHeight : 320;
    const pad = 10;
    const left = Math.max(pad, Math.min(vw - w - pad, menu.clientX));
    const top =
      menu.clientY + h + pad > vh
        ? Math.max(pad, menu.clientY - h)
        : Math.max(pad, menu.clientY);
    setPos({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const onResize = () => onClose();
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const { target } = menu;
  const maxSrcMs = telemetry?.durationMs ?? 60_000;

  const itemCls =
    'w-full px-2.5 py-1.5 rounded-md text-left text-xs text-[#E4E4E7] hover:bg-[#0A84FF] hover:text-white flex items-center justify-between gap-2 cursor-pointer transition-colors';
  const dangerCls =
    'w-full px-2.5 py-1.5 rounded-md text-left text-xs text-[#FF6961] hover:bg-[#FF453A] hover:text-white flex items-center justify-between gap-2 cursor-pointer transition-colors disabled:opacity-35 disabled:pointer-events-none';
  const divider = <div className="my-1.5 h-px bg-[#2E2E36]" />;

  return (
    <div
      ref={menuRef}
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed z-50 w-[268px] p-1.5 rounded-xl bg-[#1D1D22] border border-[#383842] shadow-[0_18px_48px_rgba(0,0,0,0.62)] text-[#F5F5F7] select-none"
    >
      {/* ==================== ZOOM SEGMENT CONTEXT MENU ==================== */}
      {target.kind === 'zoom' &&
        (() => {
          const zoom = zoomSegments.find((z) => z.id === target.zoomId);
          if (!zoom) return null;
          const durSec = ((zoom.endMs - zoom.startMs) / 1000).toFixed(1);
          return (
            <>
              <div className="px-2.5 py-1 flex items-center justify-between text-[11px] text-[#A1A1AA]">
                <span className="font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                  <MagnifyingGlassPlus size={13} className="text-[#0A84FF]" />
                  Zoom Segment
                </span>
                <span className="font-mono-code">
                  {zoom.scale.toFixed(2)}× · {durSec}s
                </span>
              </div>

              {divider}

              <div className="px-2 py-1 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#8E8E93] font-semibold">
                  <span>Zoom Scale</span>
                  <span className="font-mono-code text-[#F5F5F7]">{zoom.scale.toFixed(2)}×</span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {ZOOM_QUICK_LEVELS.map((preset) => {
                    const active = Math.abs(zoom.scale - preset.scale) < 0.03;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          studioActions.updateZoomSegment(zoom.id, {
                            depth: preset.depth,
                            scale: preset.scale,
                          })
                        }
                        className={`py-1 rounded-md font-mono-code text-[11px] font-medium cursor-pointer border ${
                          active
                            ? 'bg-[#0A84FF] border-[#0A84FF] text-white font-semibold'
                            : 'bg-[#26262D] border-[#34343E] text-[#D4D4D8] hover:border-[#525260] hover:text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="range"
                  min={1.2}
                  max={3.5}
                  step={0.05}
                  value={zoom.scale}
                  onChange={(e) =>
                    studioActions.updateZoomSegment(
                      zoom.id,
                      { depth: 'custom', scale: Number(e.target.value) },
                      false
                    )
                  }
                  className="w-full accent-[#0A84FF] cursor-pointer"
                />
              </div>

              {divider}

              <button
                type="button"
                onClick={() => {
                  studioActions.updateZoomSegment(zoom.id, { mode: 'follow-cursor' });
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Target size={13} />
                  <span>Follow Cursor (45% Cage)</span>
                </span>
                {zoom.mode === 'follow-cursor' && <Check weight="bold" size={13} />}
              </button>

              <button
                type="button"
                onClick={() => {
                  studioActions.updateZoomSegment(zoom.id, { mode: 'manual' });
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Crosshair size={13} />
                  <span>Pinned Fixed Target</span>
                </span>
                {zoom.mode === 'manual' && <Check weight="bold" size={13} />}
              </button>

              <button
                type="button"
                onClick={() => {
                  studioActions.selectZoom(zoom.id);
                  const midSrc = (zoom.startMs + zoom.endMs) / 2;
                  const outMs = mapSourceTimeToOutput(midSrc, trimClips);
                  if (outMs !== null) {
                    studioActions.setPlayheadOutputMs(outMs);
                  }
                  studioActions.setIsPlaying(false);
                  studioActions.setPickingManualZoomTarget(true);
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Crosshair weight="bold" size={13} />
                  <span>Pick Focus Point on Canvas…</span>
                </span>
              </button>

              {divider}

              <div className="px-2 py-1 flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-[#8E8E93] font-semibold">
                  Duration
                </span>
                <div className="grid grid-cols-4 gap-1">
                  {[1200, 2000, 3500, 5000].map((durMs) => (
                    <button
                      key={durMs}
                      type="button"
                      onClick={() => {
                        const nextEnd = Math.min(maxSrcMs, zoom.startMs + durMs);
                        studioActions.updateZoomSegment(zoom.id, { endMs: nextEnd });
                        onClose();
                      }}
                      className="py-1 rounded-md bg-[#26262D] hover:bg-[#32323B] border border-[#34343E] font-mono-code text-[10px] text-[#D4D4D8] cursor-pointer"
                    >
                      {(durMs / 1000).toFixed(1)}s
                    </button>
                  ))}
                </div>
              </div>

              {divider}

              <button
                type="button"
                onClick={() => {
                  studioActions.duplicateZoomSegment(zoom.id);
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Copy size={13} />
                  <span>Duplicate Zoom</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  studioActions.deleteZoomSegment(zoom.id);
                  onClose();
                }}
                className={dangerCls}
              >
                <span className="flex items-center gap-2">
                  <Trash size={13} />
                  <span>Delete Zoom</span>
                </span>
              </button>
            </>
          );
        })()}

      {/* ==================== VIDEO CLIP CONTEXT MENU ==================== */}
      {target.kind === 'clip' &&
        (() => {
          const clip = trimClips.find((c) => c.id === target.clipId);
          if (!clip) return null;
          return (
            <>
              <div className="px-2.5 py-1 flex items-center justify-between text-[11px] text-[#A1A1AA]">
                <span className="font-semibold text-[#F5F5F7]">Video Clip</span>
                <span className="font-mono-code">
                  {formatTimecode(clip.sourceStartMs, false)}–{formatTimecode(clip.sourceEndMs, false)}
                </span>
              </div>

              {divider}

              <button
                type="button"
                onClick={() => {
                  studioActions.splitClipAtOutputMs(target.outputTimeMs);
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Scissors size={13} />
                  <span>Split Clip Here ({formatTimecode(target.outputTimeMs, false)})</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  studioActions.splitClipAtPlayhead();
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Scissors size={13} />
                  <span>Split at Playhead</span>
                </span>
                <span className="font-mono-code text-[10px] opacity-65">S</span>
              </button>

              {divider}

              <div className="px-2 py-1 flex flex-col gap-1">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#8E8E93] font-semibold">
                  <span>Playback Speed</span>
                  <span className="font-mono-code text-[#F5F5F7]">{clip.speed}×</span>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => {
                        studioActions.updateTrimClip(clip.id, { speed: spd });
                        onClose();
                      }}
                      className={`py-1 rounded-md font-mono-code text-[11px] cursor-pointer border ${
                        clip.speed === spd
                          ? 'bg-[#0A84FF] border-[#0A84FF] text-white font-semibold'
                          : 'bg-[#26262D] border-[#34343E] text-[#D4D4D8] hover:text-white'
                      }`}
                    >
                      {spd}×
                    </button>
                  ))}
                </div>
              </div>

              {divider}

              <button
                type="button"
                onClick={() => {
                  studioActions.updateTrimClip(clip.id, { muted: !clip.muted });
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  {clip.muted ? <SpeakerHigh size={13} /> : <SpeakerSlash size={13} />}
                  <span>{clip.muted ? 'Unmute Clip Audio' : 'Mute Clip Audio'}</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  studioActions.setCropMode(true);
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Crop size={13} />
                  <span>Free Crop Video…</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  studioActions.addZoomAtOutputTime(target.outputTimeMs);
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <MagnifyingGlassPlus size={13} />
                  <span>Add Zoom Here</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  studioActions.addTextOverlayAtOutputTime(target.outputTimeMs);
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <TextT size={13} />
                  <span>Add Text Overlay Here</span>
                </span>
              </button>

              {trimClips.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    studioActions.resetTrimClips();
                    onClose();
                  }}
                  className={itemCls}
                >
                  <span className="flex items-center gap-2">
                    <ArrowCounterClockwise size={13} />
                    <span>Restore Full Uncut Video</span>
                  </span>
                </button>
              )}

              {divider}

              <button
                type="button"
                disabled={trimClips.length <= 1}
                onClick={() => {
                  studioActions.deleteTrimClip(clip.id);
                  onClose();
                }}
                className={dangerCls}
              >
                <span className="flex items-center gap-2">
                  <Trash size={13} />
                  <span>{trimClips.length <= 1 ? 'Delete Clip (Split First)' : 'Delete Clip'}</span>
                </span>
              </button>
            </>
          );
        })()}

      {/* ==================== AUDIO TRACK CONTEXT MENU ==================== */}
      {target.kind === 'audio' &&
        (() => {
          const track = audioTracks.find((a) => a.id === target.audioId);
          if (!track) return null;
          return (
            <>
              <div className="px-2.5 py-1 flex items-center justify-between text-[11px] text-[#A1A1AA]">
                <span className="font-semibold text-[#F5F5F7] truncate max-w-[175px]">
                  {track.name}
                </span>
                <span className="font-mono-code">{Math.round(track.volume * 100)}%</span>
              </div>

              {divider}

              <div className="px-2 py-1 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#8E8E93] font-semibold">
                  <span>Track Volume</span>
                  <span className="font-mono-code text-[#F5F5F7]">
                    {Math.round(track.volume * 100)}%
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {[0.25, 0.5, 0.75, 1.0, 1.5, 2.0].map((vol) => {
                    const active = Math.abs(track.volume - vol) < 0.03;
                    return (
                      <button
                        key={vol}
                        type="button"
                        onClick={() =>
                          studioActions.updateAudioTrack(track.id, { volume: vol, muted: false })
                        }
                        className={`py-1 rounded-md font-mono-code text-[11px] cursor-pointer border ${
                          active
                            ? 'bg-[#0A84FF] border-[#0A84FF] text-white font-semibold'
                            : 'bg-[#26262D] border-[#34343E] text-[#D4D4D8] hover:text-white'
                        }`}
                      >
                        {Math.round(vol * 100)}%
                      </button>
                    );
                  })}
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
                      { volume: Number(e.target.value), muted: false },
                      false
                    )
                  }
                  className="w-full accent-[#30D158] cursor-pointer"
                />
              </div>

              {divider}

              <button
                type="button"
                onClick={() => {
                  studioActions.updateAudioTrack(track.id, { muted: !track.muted });
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  {track.muted ? <SpeakerHigh size={13} /> : <SpeakerSlash size={13} />}
                  <span>{track.muted ? 'Unmute Track' : 'Mute Track'}</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  studioActions.updateAudioTrack(track.id, { solo: !track.solo });
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Headphones size={13} />
                  <span>{track.solo ? 'Disable Solo' : 'Solo This Track'}</span>
                </span>
                {track.solo && <Check weight="bold" size={13} />}
              </button>

              <div className="px-2 py-1 flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-[#8E8E93] font-semibold">
                  Fade In / Out
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['None', 0, 0],
                      ['0.3s', 300, 300],
                      ['1.0s', 1000, 1000],
                    ] as const
                  ).map(([label, fi, fo]) => {
                    const active = track.fadeInMs === fi && track.fadeOutMs === fo;
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          studioActions.updateAudioTrack(track.id, {
                            fadeInMs: fi,
                            fadeOutMs: fo,
                          });
                          onClose();
                        }}
                        className={`py-1 rounded-md text-[10px] font-medium cursor-pointer border ${
                          active
                            ? 'bg-[#0A84FF] border-[#0A84FF] text-white'
                            : 'bg-[#26262D] border-[#34343E] text-[#D4D4D8] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {divider}

              <button
                type="button"
                onClick={() => {
                  studioActions.splitAudioTrackAtOutputMs(track.id, target.outputTimeMs);
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Scissors size={13} />
                  <span>Split Audio Here ({formatTimecode(target.outputTimeMs, false)})</span>
                </span>
              </button>

              {track.linkedToVideoClips ? (
                <button
                  type="button"
                  onClick={() => {
                    studioActions.detachAudioTrackFromVideo(track.id);
                    onClose();
                  }}
                  className={itemCls}
                >
                  <span className="flex items-center gap-2">
                    <LinkBreak size={13} />
                    <span>Unlink from Video Cuts</span>
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    studioActions.updateAudioTrack(track.id, { timelineStartMs: 0 });
                    onClose();
                  }}
                  className={itemCls}
                >
                  <span className="flex items-center gap-2">
                    <ArrowCounterClockwise size={13} />
                    <span>Align Start to 00:00</span>
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  studioActions.duplicateAudioTrack(track.id);
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Copy size={13} />
                  <span>Duplicate Audio Track</span>
                </span>
              </button>

              {divider}

              <button
                type="button"
                onClick={() => {
                  studioActions.deleteAudioTrack(track.id);
                  onClose();
                }}
                className={dangerCls}
              >
                <span className="flex items-center gap-2">
                  <Trash size={13} />
                  <span>Delete Audio Track</span>
                </span>
              </button>
            </>
          );
        })()}

      {/* ==================== TEXT OVERLAY CONTEXT MENU ==================== */}
      {target.kind === 'text' &&
        (() => {
          const seg = textOverlays.find((t) => t.id === target.textId);
          if (!seg) return null;
          return (
            <>
              <div className="px-2.5 py-1 flex items-center justify-between text-[11px] text-[#A1A1AA]">
                <span className="font-semibold text-[#F5F5F7] truncate max-w-[180px] flex items-center gap-1.5">
                  <TextT weight="bold" size={12} className="text-[#FFD60A] shrink-0" />
                  <span className="truncate">{seg.text.replace(/\r?\n/g, ' ') || 'Text'}</span>
                </span>
                <span className="font-mono-code">{seg.fontSize}px</span>
              </div>

              {divider}

              <div className="px-2 py-1 flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-[#8E8E93] font-semibold">
                  Card Style
                </span>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      ['glass-dark', 'Glass'],
                      ['pill', 'Pill'],
                      ['solid-accent', 'Accent'],
                      ['none', 'None'],
                    ] as Array<[OverlayBackplateStyle, string]>
                  ).map(([bp, label]) => (
                    <button
                      key={bp}
                      type="button"
                      onClick={() => {
                        studioActions.updateTextOverlay(seg.id, { backplate: bp });
                        onClose();
                      }}
                      className={`py-1 rounded-md text-[10px] font-medium cursor-pointer border ${
                        seg.backplate === bp
                          ? 'bg-[#0A84FF] border-[#0A84FF] text-white'
                          : 'bg-[#26262D] border-[#34343E] text-[#D4D4D8] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="px-2 py-1 flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-[#8E8E93] font-semibold">
                  Position
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['Top', 0.14],
                      ['Center', 0.5],
                      ['Bottom', 0.85],
                    ] as const
                  ).map(([label, yPos]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        studioActions.updateTextOverlay(seg.id, { x: 0.5, y: yPos });
                        onClose();
                      }}
                      className="py-1 rounded-md bg-[#26262D] hover:bg-[#32323B] border border-[#34343E] text-[10px] font-medium text-[#D4D4D8] cursor-pointer"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="px-2 py-1 flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-wider text-[#8E8E93] font-semibold">
                  Size &amp; Animation
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {[
                    ['Small', 30],
                    ['Medium', 44],
                    ['Large', 64],
                  ].map(([label, sz]) => (
                    <button
                      key={String(label)}
                      type="button"
                      onClick={() =>
                        studioActions.updateTextOverlay(seg.id, { fontSize: Number(sz) })
                      }
                      className={`py-1 rounded-md text-[10px] font-medium cursor-pointer border ${
                        Math.abs(seg.fontSize - Number(sz)) <= 4
                          ? 'bg-[#0A84FF] border-[#0A84FF] text-white'
                          : 'bg-[#26262D] border-[#34343E] text-[#D4D4D8] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-4 gap-1 mt-0.5">
                  {(
                    [
                      ['pop-spring', 'Pop'],
                      ['slide-up', 'Slide'],
                      ['fade', 'Fade'],
                      ['none', 'None'],
                    ] as Array<[OverlayAnimationStyle, string]>
                  ).map(([anim, label]) => (
                    <button
                      key={anim}
                      type="button"
                      onClick={() => {
                        studioActions.updateTextOverlay(seg.id, { animation: anim });
                        onClose();
                      }}
                      className={`py-1 rounded-md text-[10px] font-medium cursor-pointer border ${
                        seg.animation === anim
                          ? 'bg-[#0A84FF] border-[#0A84FF] text-white'
                          : 'bg-[#26262D] border-[#34343E] text-[#D4D4D8] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {divider}

              <button
                type="button"
                onClick={() => {
                  studioActions.duplicateTextOverlay(seg.id);
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Copy size={13} />
                  <span>Duplicate Text</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  studioActions.deleteTextOverlay(seg.id);
                  onClose();
                }}
                className={dangerCls}
              >
                <span className="flex items-center gap-2">
                  <Trash size={13} />
                  <span>Delete Text Overlay</span>
                </span>
              </button>
            </>
          );
        })()}

      {/* ==================== EMPTY ZOOM LANE CONTEXT MENU ==================== */}
      {target.kind === 'lane-zoom' && (
        <>
          <div className="px-2.5 py-1 flex items-center justify-between text-[11px] text-[#A1A1AA]">
            <span className="font-semibold text-[#F5F5F7]">Zooms Track</span>
            <span className="font-mono-code">{formatTimecode(target.outputTimeMs, false)}</span>
          </div>
          {divider}
          <div className="px-2 py-1 flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider text-[#8E8E93] font-semibold">
              Add Zoom Here
            </span>
            <div className="grid grid-cols-3 gap-1">
              {[1.2, 1.5, 1.95, 2.4, 2.9].map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => {
                    studioActions.addZoomAtOutputTime(target.outputTimeMs, sc);
                    onClose();
                  }}
                  className="py-1 rounded-md bg-[#26262D] hover:bg-[#0A84FF] border border-[#34343E] font-mono-code text-[11px] text-[#E4E4E7] hover:text-white cursor-pointer"
                >
                  +{sc}×
                </button>
              ))}
            </div>
          </div>
          {divider}
          <button
            type="button"
            onClick={() => {
              studioActions.updateSettings({ applyZooms: !applyZooms });
              onClose();
            }}
            className={itemCls}
          >
            <span className="flex items-center gap-2">
              {applyZooms ? <EyeSlash size={13} /> : <Eye size={13} />}
              <span>{applyZooms ? 'Disable All Zooms' : 'Enable All Zooms'}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              studioActions.regenerateAutoZooms();
              onClose();
            }}
            className={itemCls}
          >
            <span className="flex items-center gap-2">
              <Sparkle size={13} />
              <span>Regenerate Smart Auto-Zooms</span>
            </span>
          </button>
          {zoomSegments.length > 0 && (
            <>
              {divider}
              <button
                type="button"
                onClick={() => {
                  studioActions.clearAllZooms();
                  onClose();
                }}
                className={dangerCls}
              >
                <span className="flex items-center gap-2">
                  <Trash size={13} />
                  <span>Clear All Zooms ({zoomSegments.length})</span>
                </span>
              </button>
            </>
          )}
        </>
      )}

      {/* ==================== EMPTY TEXT LANE CONTEXT MENU ==================== */}
      {target.kind === 'lane-text' && (
        <>
          <div className="px-2.5 py-1 flex items-center justify-between text-[11px] text-[#A1A1AA]">
            <span className="font-semibold text-[#F5F5F7]">Text Track</span>
            <span className="font-mono-code">{formatTimecode(target.outputTimeMs, false)}</span>
          </div>
          {divider}
          <button
            type="button"
            onClick={() => {
              studioActions.addTextOverlayAtOutputTime(target.outputTimeMs);
              onClose();
            }}
            className={itemCls}
          >
            <span className="flex items-center gap-2">
              <TextT weight="bold" size={13} />
              <span>Add On-Screen Text Here</span>
            </span>
          </button>
        </>
      )}

      {/* ==================== EMPTY AUDIO LANE CONTEXT MENU ==================== */}
      {target.kind === 'lane-audio' && (
        <>
          <div className="px-2.5 py-1 flex items-center justify-between text-[11px] text-[#A1A1AA]">
            <span className="font-semibold text-[#F5F5F7]">Audio Tracks</span>
            <span className="font-mono-code">{formatTimecode(target.outputTimeMs, false)}</span>
          </div>
          {divider}
          <button
            type="button"
            onClick={() => {
              onClose();
              onTriggerImportAudio();
            }}
            className={itemCls}
          >
            <span className="flex items-center gap-2">
              <MusicNotesPlus size={13} />
              <span>Import Audio Track (MP3/WAV)…</span>
            </span>
          </button>
        </>
      )}
    </div>
  );
};
