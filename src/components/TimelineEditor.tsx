import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  FilmStrip,
  LinkBreak,
  MagnifyingGlassPlus,
  Microphone,
  MusicNotesPlus,
  Plus,
  Scissors,
  SpeakerHigh,
  SpeakerSlash,
  TextT,
  Trash,
  Waveform,
} from '@phosphor-icons/react';
import {
  formatTimecode,
  getClipOutputDurationMs,
  getTotalOutputDurationMs,
  mapOutputTimeToSource,
  mapSourceTimeToOutput,
} from '../engine/timelineMath';
import type { AudioTrackClip, TextOverlaySegment } from '../shared/types';
import { studioActions, useStudioStore } from '../store/studioStore';
import {
  TimelineContextMenu,
  type TimelineContextMenuState,
  type TimelineContextTarget,
} from './TimelineContextMenu';

export const TimelineEditor: React.FC = () => {
  const telemetry = useStudioStore((s) => s.telemetry);
  const trimClips = useStudioStore((s) => s.trimClips);
  const zoomSegments = useStudioStore((s) => s.zoomSegments);
  const audioTracks = useStudioStore((s) => s.audioTracks);
  const textOverlays = useStudioStore((s) => s.textOverlays);
  const playheadOutputMs = useStudioStore((s) => s.playheadOutputMs);
  const selectedZoomId = useStudioStore((s) => s.selectedZoomId);
  const selectedClipId = useStudioStore((s) => s.selectedClipId);
  const selectedAudioTrackId = useStudioStore((s) => s.selectedAudioTrackId);
  const selectedTextId = useStudioStore((s) => s.selectedTextId);
  const applyZooms = useStudioStore((s) => s.settings.applyZooms);

  const rulerLaneRef = useRef<HTMLDivElement | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);
  const [contextMenu, setContextMenu] = useState<TimelineContextMenuState | null>(null);

  const openContextMenu = (e: React.MouseEvent, target: TimelineContextTarget) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      clientX: e.clientX,
      clientY: e.clientY,
      target,
    });
  };

  const totalOutputMs = useMemo(
    () => Math.max(100, getTotalOutputDurationMs(trimClips)),
    [trimClips]
  );

  const selectedClip = useMemo(
    () => trimClips.find((c) => c.id === selectedClipId) || trimClips[0] || null,
    [trimClips, selectedClipId]
  );

  const selectedAudio = useMemo(
    () => audioTracks.find((a) => a.id === selectedAudioTrackId) || null,
    [audioTracks, selectedAudioTrackId]
  );

  const selectedText = useMemo(
    () => textOverlays.find((t) => t.id === selectedTextId) || null,
    [textOverlays, selectedTextId]
  );

  const anySolo = useMemo(() => audioTracks.some((a) => a.solo && !a.muted), [audioTracks]);

  const clientXToOutputMs = (clientX: number): number => {
    const el = rulerLaneRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    return ratio * totalOutputMs;
  };

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setContextMenu(null);
    studioActions.setIsPlaying(false);
    studioActions.setPlayheadOutputMs(clientXToOutputMs(e.clientX));

    const onMove = (ev: PointerEvent) => {
      studioActions.setPlayheadOutputMs(clientXToOutputMs(ev.clientX));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startZoomDrag = (
    e: React.PointerEvent,
    zoomId: string,
    mode: 'move' | 'trim-start' | 'trim-end',
    initialStartSrcMs: number,
    initialEndSrcMs: number
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setContextMenu(null);
    studioActions.selectZoom(zoomId);
    if (!telemetry) return;

    const startClientX = e.clientX;
    const el = rulerLaneRef.current;
    if (!el) return;
    const widthPx = Math.max(1, el.getBoundingClientRect().width);
    const maxSrcMs = telemetry.durationMs;
    let firstMove = true;

    const onMove = (ev: PointerEvent) => {
      const dxPx = ev.clientX - startClientX;
      const deltaOutMs = (dxPx / widthPx) * totalOutputMs;
      const activeClip = mapOutputTimeToSource(playheadOutputMs, trimClips);
      const deltaSrcMs = deltaOutMs * activeClip.speed;

      if (mode === 'move') {
        const span = initialEndSrcMs - initialStartSrcMs;
        const nextStart = Math.max(
          0,
          Math.min(maxSrcMs - span, Math.round(initialStartSrcMs + deltaSrcMs))
        );
        studioActions.updateZoomSegment(
          zoomId,
          { startMs: nextStart, endMs: nextStart + span },
          firstMove
        );
      } else if (mode === 'trim-start') {
        const nextStart = Math.max(
          0,
          Math.min(initialEndSrcMs - 400, Math.round(initialStartSrcMs + deltaSrcMs))
        );
        studioActions.updateZoomSegment(zoomId, { startMs: nextStart }, firstMove);
      } else {
        const nextEnd = Math.min(
          maxSrcMs,
          Math.max(initialStartSrcMs + 400, Math.round(initialEndSrcMs + deltaSrcMs))
        );
        studioActions.updateZoomSegment(zoomId, { endMs: nextEnd }, firstMove);
      }
      firstMove = false;
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startClipTrimDrag = (
    e: React.PointerEvent,
    clipId: string,
    edge: 'start' | 'end',
    initialStartMs: number,
    initialEndMs: number,
    speed: number
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setContextMenu(null);
    studioActions.selectClip(clipId);
    if (!telemetry) return;

    const startClientX = e.clientX;
    const el = rulerLaneRef.current;
    if (!el) return;
    const widthPx = Math.max(1, el.getBoundingClientRect().width);
    const maxSrcMs = telemetry.durationMs;
    let firstMove = true;

    const onMove = (ev: PointerEvent) => {
      const dxPx = ev.clientX - startClientX;
      const deltaSrcMs = ((dxPx / widthPx) * totalOutputMs) * speed;
      if (edge === 'start') {
        const nextStart = Math.max(
          0,
          Math.min(initialEndMs - 300, Math.round(initialStartMs + deltaSrcMs))
        );
        studioActions.updateTrimClip(clipId, { sourceStartMs: nextStart }, firstMove);
      } else {
        const nextEnd = Math.min(
          maxSrcMs,
          Math.max(initialStartMs + 300, Math.round(initialEndMs + deltaSrcMs))
        );
        studioActions.updateTrimClip(clipId, { sourceEndMs: nextEnd }, firstMove);
      }
      firstMove = false;
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startAudioClipDrag = (
    e: React.PointerEvent,
    track: AudioTrackClip,
    mode: 'move' | 'trim-start' | 'trim-end'
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setContextMenu(null);
    studioActions.selectAudioTrack(track.id);
    const el = rulerLaneRef.current;
    if (!el) return;

    const startClientX = e.clientX;
    const widthPx = Math.max(1, el.getBoundingClientRect().width);
    const initTimelineStart = track.timelineStartMs;
    const initSrcStart = track.sourceStartMs;
    const initSrcEnd = track.sourceEndMs;
    const maxSrcDur = track.sourceDurationMs;
    let firstMove = true;

    const onMove = (ev: PointerEvent) => {
      const dxPx = ev.clientX - startClientX;
      const deltaMs = Math.round((dxPx / widthPx) * totalOutputMs);

      if (mode === 'move') {
        const nextStart = Math.max(0, Math.min(totalOutputMs - 200, initTimelineStart + deltaMs));
        studioActions.updateAudioTrack(track.id, { timelineStartMs: nextStart }, firstMove);
      } else if (mode === 'trim-start') {
        const clampedDelta = Math.max(-initSrcStart, Math.min(initSrcEnd - initSrcStart - 200, deltaMs));
        studioActions.updateAudioTrack(
          track.id,
          {
            timelineStartMs: Math.max(0, initTimelineStart + clampedDelta),
            sourceStartMs: initSrcStart + clampedDelta,
          },
          firstMove
        );
      } else {
        const nextEnd = Math.max(initSrcStart + 200, Math.min(maxSrcDur, initSrcEnd + deltaMs));
        studioActions.updateAudioTrack(track.id, { sourceEndMs: nextEnd }, firstMove);
      }
      firstMove = false;
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startTextOverlayDrag = (
    e: React.PointerEvent,
    seg: TextOverlaySegment,
    mode: 'move' | 'trim-start' | 'trim-end'
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setContextMenu(null);
    studioActions.selectTextOverlay(seg.id);
    const el = rulerLaneRef.current;
    if (!el) return;

    const startClientX = e.clientX;
    const widthPx = Math.max(1, el.getBoundingClientRect().width);
    const initStart = seg.startMs;
    const initEnd = seg.endMs;
    const span = Math.max(300, initEnd - initStart);
    let firstMove = true;

    const onMove = (ev: PointerEvent) => {
      const dxPx = ev.clientX - startClientX;
      const deltaMs = Math.round((dxPx / widthPx) * totalOutputMs);

      if (mode === 'move') {
        const nextStart = Math.max(0, Math.min(totalOutputMs - span, initStart + deltaMs));
        studioActions.updateTextOverlay(
          seg.id,
          { startMs: nextStart, endMs: nextStart + span },
          firstMove
        );
      } else if (mode === 'trim-start') {
        const nextStart = Math.max(0, Math.min(initEnd - 300, initStart + deltaMs));
        studioActions.updateTextOverlay(seg.id, { startMs: nextStart }, firstMove);
      } else {
        const nextEnd = Math.min(totalOutputMs, Math.max(initStart + 300, initEnd + deltaMs));
        studioActions.updateTextOverlay(seg.id, { endMs: nextEnd }, firstMove);
      }
      firstMove = false;
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleImportAudioChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await studioActions.importCustomAudioTrack(file);
  };

  const rulerTicks = useMemo(() => {
    const stepMs =
      totalOutputMs <= 10_000
        ? 1000
        : totalOutputMs <= 30_000
          ? 2000
          : totalOutputMs <= 90_000
            ? 5000
            : 15_000;
    const ticks: number[] = [];
    for (let t = 0; t <= totalOutputMs; t += stepMs) {
      ticks.push(t);
    }
    return ticks;
  }, [totalOutputMs]);

  const clipLayouts = useMemo(() => {
    let cursor = 0;
    return trimClips.map((clip) => {
      const dur = getClipOutputDurationMs(clip);
      const item = {
        clip,
        leftPct: (cursor / totalOutputMs) * 100,
        widthPct: (dur / totalOutputMs) * 100,
      };
      cursor += dur;
      return item;
    });
  }, [trimClips, totalOutputMs]);

  const projectedZooms = useMemo(() => {
    return zoomSegments
      .map((z) => {
        const outStart = mapSourceTimeToOutput(z.startMs, trimClips);
        const outEnd = mapSourceTimeToOutput(z.endMs, trimClips);
        if (outStart === null && outEnd === null) return null;
        const s = Math.max(0, outStart ?? 0);
        const e = Math.min(totalOutputMs, outEnd ?? totalOutputMs);
        if (e - s < 80) return null;
        return {
          zoom: z,
          leftPct: (s / totalOutputMs) * 100,
          widthPct: Math.max(1.2, ((e - s) / totalOutputMs) * 100),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [zoomSegments, trimClips, totalOutputMs]);

  const playheadPct = Math.min(100, Math.max(0, (playheadOutputMs / totalOutputMs) * 100));

  return (
    <section className="h-64 border-t border-[#2E2E34] bg-[#18181B] flex flex-col select-none shrink-0">
      {/* Timeline Toolbar */}
      <div className="h-10 px-4 border-b border-[#2E2E34] flex items-center justify-between gap-3 overflow-x-auto shrink-0">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            title="Split Clip at Playhead (S)"
            onClick={() => studioActions.splitClipAtPlayhead()}
            className="h-7 px-2.5 rounded-md bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-xs font-medium text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Scissors size={13} />
            <span>Split Clip</span>
          </button>

          {trimClips.length > 1 && selectedClip && (
            <button
              type="button"
              title="Delete Selected Clip"
              onClick={() => studioActions.deleteTrimClip(selectedClip.id)}
              className="h-7 px-2.5 rounded-md bg-[#26262B] hover:bg-[#3A2020] border border-[#34343B] text-xs font-medium text-[#E4E4E7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Trash size={13} />
              <span>Delete</span>
            </button>
          )}

          {trimClips.length > 1 && (
            <button
              type="button"
              title="Restore Uncut Full Recording"
              onClick={() => studioActions.resetTrimClips()}
              className="h-7 px-2 rounded-md hover:bg-[#26262B] text-xs text-[#A1A1AA] hover:text-[#F5F5F7] flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <ArrowCounterClockwise size={12} />
              <span>Reset</span>
            </button>
          )}

          {selectedClip && (
            <div className="ml-1.5 pl-2 border-l border-[#2E2E34] flex items-center gap-1 shrink-0">
              <span className="text-[11px] text-[#A1A1AA] mr-0.5 whitespace-nowrap">Speed</span>
              {[0.5, 1, 1.25, 1.5, 2, 3].map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => studioActions.updateTrimClip(selectedClip.id, { speed: spd })}
                  className={`px-1.5 py-0.5 rounded font-mono-code text-[11px] cursor-pointer whitespace-nowrap ${
                    selectedClip.speed === spd
                      ? 'bg-[#0A84FF] text-white font-semibold'
                      : 'text-[#A1A1AA] hover:text-[#F5F5F7] hover:bg-[#26262B]'
                  }`}
                >
                  {spd}×
                </button>
              ))}
            </div>
          )}

          {selectedAudio && (
            <div className="ml-2 pl-2.5 border-l border-[#2E2E34] flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-medium text-[#E4E4E7] truncate max-w-[110px]">
                {selectedAudio.name}
              </span>

              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[#A1A1AA] font-mono-code">
                  {Math.round(selectedAudio.volume * 100)}%
                </span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={selectedAudio.volume}
                  onChange={(e) =>
                    studioActions.updateAudioTrack(
                      selectedAudio.id,
                      { volume: Number(e.target.value) },
                      false
                    )
                  }
                  className="w-16"
                  title="Audio Track Gain (0% – 200%)"
                />
              </div>

              {selectedAudio.linkedToVideoClips && (
                <button
                  type="button"
                  title="Unlink from video cuts"
                  onClick={() => studioActions.detachAudioTrackFromVideo(selectedAudio.id)}
                  className="h-6 px-2 rounded bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-[11px] text-[#D4D4D8] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <LinkBreak size={12} />
                  <span>Unlink</span>
                </button>
              )}

              <button
                type="button"
                title="Split Audio at Playhead"
                onClick={() => studioActions.splitAudioTrackAtPlayhead(selectedAudio.id)}
                className="h-6 px-2 rounded bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-[11px] text-[#D4D4D8] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Scissors size={11} />
                <span>Split Audio</span>
              </button>

              <button
                type="button"
                aria-label="Remove audio track"
                title="Remove Audio Track"
                onClick={() => studioActions.deleteAudioTrack(selectedAudio.id)}
                className="h-6 px-1.5 rounded hover:bg-[#3A2020] text-[#A1A1AA] hover:text-[#FCA5A5] flex items-center cursor-pointer"
              >
                <Trash size={12} />
              </button>
            </div>
          )}
          {selectedText && (
            <div className="ml-2 pl-2.5 border-l border-[#2E2E34] flex items-center gap-1.5 shrink-0">
              <TextT weight="bold" size={12} className="text-[#FFD60A] shrink-0" />
              <input
                type="text"
                value={selectedText.text.replace(/\r?\n/g, ' ')}
                onChange={(e) =>
                  studioActions.updateTextOverlay(selectedText.id, { text: e.target.value }, false)
                }
                placeholder="On-screen text…"
                className="h-6 w-36 px-2 rounded bg-[#222226] border border-[#34343C] text-[11px] text-[#F5F5F7] outline-none select-text"
              />
              <button
                type="button"
                aria-label="Delete selected text overlay"
                title="Delete Text Overlay (Del)"
                onClick={() => studioActions.deleteTextOverlay(selectedText.id)}
                className="h-6 px-1.5 rounded hover:bg-[#3A2020] text-[#A1A1AA] hover:text-[#FCA5A5] flex items-center cursor-pointer"
              >
                <Trash size={12} />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            title="Add On-Screen Text at Playhead (T)"
            onClick={() => studioActions.addTextOverlayAtPlayhead()}
            className="h-7 px-2.5 rounded-md bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-xs font-medium text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <TextT weight="bold" size={13} className="text-[#FFD60A]" />
            <span>Add Text</span>
          </button>

          <label
            title="Import MP3, WAV, M4A, or OGG audio track"
            className="h-7 px-2.5 rounded-md bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-xs font-medium text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <MusicNotesPlus size={13} />
            <span>Add Audio</span>
            <input
              ref={audioFileInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac,.webm"
              onChange={handleImportAudioChange}
              className="hidden"
            />
          </label>

          <button
            type="button"
            title="Add Zoom at Playhead (Z)"
            onClick={() => studioActions.addZoomAtPlayhead()}
            className="h-7 px-2.5 rounded-md bg-[#0A84FF] hover:bg-[#1E90FF] text-xs font-semibold text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Plus weight="bold" size={12} />
            <span>Add Zoom</span>
          </button>

          <button
            type="button"
            title="Re-cluster Auto-Zooms from Telemetry"
            onClick={() => studioActions.regenerateAutoZooms()}
            className="h-7 px-2.5 rounded-md bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-xs font-medium text-[#D4D4D8] cursor-pointer whitespace-nowrap"
          >
            Auto-Zoom
          </button>
        </div>
      </div>

      {/* Synchronized Multi-Track Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden relative">
        <div className="min-h-full grid grid-cols-[156px_1fr]">
          {/* Track Headers */}
          <div className="border-r border-[#2E2E34] bg-[#18181B] flex flex-col">
            <div className="h-7 border-b border-[#2E2E34] bg-[#18181B] px-3 flex items-center sticky top-0 z-20">
              <span className="text-[11px] font-medium text-[#71717A]">Tracks</span>
            </div>

            <div className="py-2 px-2 flex flex-col gap-1.5">
              <div className="h-11 px-2 rounded-lg bg-[#202024] flex items-center gap-2">
                <FilmStrip size={13} className="text-[#A1A1AA] shrink-0" />
                <span className="text-xs font-medium text-[#E4E4E7] truncate">Video</span>
              </div>

              <div className="h-9 px-2 rounded-lg bg-[#202024] flex items-center gap-2">
                <MagnifyingGlassPlus size={13} className="text-[#0A84FF] shrink-0" />
                <span className="text-xs font-medium text-[#E4E4E7] truncate">Zooms</span>
              </div>

              <div className="h-9 px-2 rounded-lg bg-[#202024] flex items-center justify-between gap-1">
                <div className="flex items-center gap-2 min-w-0">
                  <TextT weight="bold" size={13} className="text-[#FFD60A] shrink-0" />
                  <span className="text-xs font-medium text-[#E4E4E7] truncate">Text</span>
                </div>
                <button
                  type="button"
                  title="Add Text at Playhead"
                  onClick={() => studioActions.addTextOverlayAtPlayhead()}
                  className="w-5 h-5 rounded bg-[#2C2C31] hover:bg-[#383840] text-[#D4D4D8] flex items-center justify-center cursor-pointer"
                >
                  <Plus size={11} />
                </button>
              </div>

              {audioTracks.map((track) => {
                const selected = track.id === selectedAudioTrackId;
                return (
                  <div
                    key={track.id}
                    onClick={() => studioActions.selectAudioTrack(track.id)}
                    onContextMenu={(e) => {
                      studioActions.selectAudioTrack(track.id);
                      openContextMenu(e, {
                        kind: 'audio',
                        audioId: track.id,
                        outputTimeMs: playheadOutputMs,
                      });
                    }}
                    className={`h-10 px-2 rounded-lg border flex items-center justify-between gap-1 cursor-pointer ${
                      selected
                        ? 'bg-[#262932] border-[#0A84FF]'
                        : 'bg-[#202024] border-transparent hover:bg-[#26262B]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {track.kind === 'system' ? (
                        <SpeakerHigh size={13} className="text-[#30D158] shrink-0" />
                      ) : track.kind === 'mic' ? (
                        <Microphone size={13} className="text-[#30D158] shrink-0" />
                      ) : (
                        <Waveform size={13} className="text-[#64D2FF] shrink-0" />
                      )}
                      <span className="text-xs font-medium text-[#E4E4E7] truncate">
                        {track.name}
                      </span>
                    </div>

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        aria-label={track.muted ? 'Unmute track' : 'Mute track'}
                        title={track.muted ? 'Unmute Track' : 'Mute Track'}
                        onClick={() =>
                          studioActions.updateAudioTrack(track.id, { muted: !track.muted })
                        }
                        className={`w-5 h-5 rounded text-[10px] font-semibold flex items-center justify-center cursor-pointer ${
                          track.muted
                            ? 'bg-[#FF453A] text-white'
                            : 'bg-[#2C2C31] text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        {track.muted ? <SpeakerSlash size={11} /> : 'M'}
                      </button>
                      <button
                        type="button"
                        aria-label={track.solo ? 'Disable solo' : 'Solo track'}
                        title={track.solo ? 'Disable Solo' : 'Solo Track'}
                        onClick={() =>
                          studioActions.updateAudioTrack(track.id, { solo: !track.solo })
                        }
                        className={`w-5 h-5 rounded text-[10px] font-semibold flex items-center justify-center cursor-pointer ${
                          track.solo
                            ? 'bg-[#0A84FF] text-white'
                            : 'bg-[#2C2C31] text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        S
                      </button>
                    </div>
                  </div>
                );
              })}

              {audioTracks.length === 0 && (
                <div className="h-10 px-2 rounded-lg bg-[#1C1C20] flex items-center gap-2">
                  <Waveform size={13} className="text-[#71717A]" />
                  <span className="text-xs text-[#71717A]">Audio</span>
                </div>
              )}
            </div>
          </div>

          {/* Right Track Bed */}
          <div ref={rulerLaneRef} className="relative flex flex-col bg-[#141417]">
            {/* Sticky Time Ruler */}
            <div
              onPointerDown={handleScrubPointerDown}
              className="h-7 border-b border-[#2E2E34] bg-[#18181B] relative cursor-ew-resize sticky top-0 z-20"
            >
              {rulerTicks.map((t) => {
                const leftPct = (t / totalOutputMs) * 100;
                return (
                  <div
                    key={t}
                    style={{ left: `${leftPct}%` }}
                    className="absolute top-0 bottom-0 flex flex-col justify-end pb-1 pointer-events-none"
                  >
                    <div className="h-2 w-px bg-[#3F3F46]" />
                    <span className="font-mono-code text-[10px] text-[#71717A] pl-1 -mt-3">
                      {formatTimecode(t, false)}
                    </span>
                  </div>
                );
              })}
            </div>

            <div
              onPointerDown={handleScrubPointerDown}
              className="py-2 flex flex-col gap-1.5 relative"
            >
              {/* Video Lane */}
              <div className="h-11 relative">
                {clipLayouts.map(({ clip, leftPct, widthPct }) => {
                  const selected = clip.id === (selectedClip?.id ?? '');
                  return (
                    <div
                      key={clip.id}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        setContextMenu(null);
                        studioActions.selectClip(clip.id);
                        studioActions.setPlayheadOutputMs(clientXToOutputMs(e.clientX));
                      }}
                      onContextMenu={(e) => {
                        studioActions.selectClip(clip.id);
                        openContextMenu(e, {
                          kind: 'clip',
                          clipId: clip.id,
                          outputTimeMs: clientXToOutputMs(e.clientX),
                        });
                      }}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className={`absolute top-0 bottom-0 rounded-lg overflow-hidden border cursor-pointer flex items-center justify-between px-3.5 ${
                        selected
                          ? 'bg-[#242934] border-[#0A84FF]'
                          : 'bg-[#222227] border-[#34343D] hover:border-[#4B4B57]'
                      }`}
                    >
                      <div
                        title="Drag to trim start"
                        onPointerDown={(e) =>
                          startClipTrimDrag(
                            e,
                            clip.id,
                            'start',
                            clip.sourceStartMs,
                            clip.sourceEndMs,
                            clip.speed
                          )
                        }
                        className="absolute left-0 top-0 bottom-0 w-2 bg-[#32323A] hover:bg-[#0A84FF] cursor-ew-resize z-10"
                      />
                      <div
                        title="Drag to trim end"
                        onPointerDown={(e) =>
                          startClipTrimDrag(
                            e,
                            clip.id,
                            'end',
                            clip.sourceStartMs,
                            clip.sourceEndMs,
                            clip.speed
                          )
                        }
                        className="absolute right-0 top-0 bottom-0 w-2 bg-[#32323A] hover:bg-[#0A84FF] cursor-ew-resize z-10"
                      />

                      <span className="text-xs font-medium text-[#E4E4E7] truncate pointer-events-none">
                        Clip ({formatTimecode(clip.sourceStartMs, false)}–
                        {formatTimecode(clip.sourceEndMs, false)})
                      </span>

                      <div className="flex items-center gap-1 pointer-events-none shrink-0">
                        {clip.muted && (
                          <span className="px-1 py-0.5 rounded bg-[#3A2020] text-[#FCA5A5] flex items-center">
                            <SpeakerSlash size={10} />
                          </span>
                        )}
                        {clip.speed !== 1 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#2E2E36] text-[#F5F5F7] font-mono-code text-[10px] font-medium">
                            {clip.speed}×
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Zooms Lane */}
              <div
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  studioActions.setPlayheadOutputMs(clientXToOutputMs(e.clientX));
                  studioActions.addZoomAtPlayhead();
                }}
                onContextMenu={(e) =>
                  openContextMenu(e, {
                    kind: 'lane-zoom',
                    outputTimeMs: clientXToOutputMs(e.clientX),
                  })
                }
                className={`h-9 relative rounded-lg bg-[#1A1A1F] border border-[#27272E] ${
                  !applyZooms ? 'opacity-40' : ''
                }`}
              >
                {projectedZooms.length === 0 && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <span className="text-[11px] text-[#71717A]">
                      Right-click or double-click to insert a camera zoom
                    </span>
                  </div>
                )}

                {projectedZooms.map(({ zoom, leftPct, widthPct }) => {
                  const selected = zoom.id === selectedZoomId;
                  return (
                    <div
                      key={zoom.id}
                      title="Drag to move • Right-click to change zoom scale, mode, or delete"
                      onPointerDown={(e) =>
                        startZoomDrag(e, zoom.id, 'move', zoom.startMs, zoom.endMs)
                      }
                      onContextMenu={(e) => {
                        studioActions.selectZoom(zoom.id);
                        openContextMenu(e, {
                          kind: 'zoom',
                          zoomId: zoom.id,
                          outputTimeMs: clientXToOutputMs(e.clientX),
                        });
                      }}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className={`absolute top-0.5 bottom-0.5 rounded-md border flex items-center justify-between px-2.5 cursor-grab active:cursor-grabbing overflow-hidden ${
                        selected
                          ? 'bg-[#0A84FF] border-[#5EB0FF] text-white'
                          : 'bg-[#17283B] border-[#0A84FF]/60 text-[#B8DCFF] hover:bg-[#1C324A]'
                      }`}
                    >
                      <div
                        onPointerDown={(e) =>
                          startZoomDrag(e, zoom.id, 'trim-start', zoom.startMs, zoom.endMs)
                        }
                        className="absolute left-0 top-0 bottom-0 w-2 hover:bg-white/30 cursor-ew-resize"
                      />
                      <span className="font-mono-code text-[10px] font-semibold truncate pointer-events-none">
                        {zoom.scale.toFixed(2)}×{' '}
                        {zoom.focusReason === 'input' && zoom.mode === 'manual'
                          ? 'Input'
                          : zoom.mode === 'manual'
                            ? 'Pinned'
                            : 'Follow'}
                      </span>
                      <div
                        onPointerDown={(e) =>
                          startZoomDrag(e, zoom.id, 'trim-end', zoom.startMs, zoom.endMs)
                        }
                        className="absolute right-0 top-0 bottom-0 w-2 hover:bg-white/30 cursor-ew-resize"
                      />
                    </div>
                  );
                })}
              </div>

              {/* On-Screen Text Overlays Lane */}
              <div
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  studioActions.setPlayheadOutputMs(clientXToOutputMs(e.clientX));
                  studioActions.addTextOverlayAtPlayhead();
                }}
                onContextMenu={(e) =>
                  openContextMenu(e, {
                    kind: 'lane-text',
                    outputTimeMs: clientXToOutputMs(e.clientX),
                  })
                }
                className="h-9 relative rounded-lg bg-[#1A1A1F] border border-[#27272E]"
              >
                {textOverlays.length === 0 && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <span className="text-[11px] text-[#71717A]">
                      Right-click or press Add Text (T) to place on-screen titles or callouts
                    </span>
                  </div>
                )}

                {textOverlays.map((seg) => {
                  const selected = seg.id === selectedTextId;
                  const leftPct = Math.min(99, Math.max(0, (seg.startMs / totalOutputMs) * 100));
                  const widthPct = Math.max(
                    1.5,
                    Math.min(100 - leftPct, ((seg.endMs - seg.startMs) / totalOutputMs) * 100)
                  );
                  return (
                    <div
                      key={seg.id}
                      title="Drag to move • Right-click for style, position, or delete"
                      onPointerDown={(e) => {
                        startTextOverlayDrag(e, seg, 'move');
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        studioActions.selectTextOverlay(seg.id);
                      }}
                      onContextMenu={(e) => {
                        studioActions.selectTextOverlay(seg.id);
                        openContextMenu(e, {
                          kind: 'text',
                          textId: seg.id,
                          outputTimeMs: clientXToOutputMs(e.clientX),
                        });
                      }}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className={`absolute top-0.5 bottom-0.5 rounded-md border flex items-center justify-between px-2.5 cursor-grab active:cursor-grabbing overflow-hidden ${
                        selected
                          ? 'bg-[#8A6D10] border-[#FFD60A] text-white'
                          : 'bg-[#2C2512] border-[#FFD60A]/55 text-[#FDE68A] hover:bg-[#382F16]'
                      }`}
                    >
                      <div
                        title="Drag to trim text start"
                        onPointerDown={(e) => startTextOverlayDrag(e, seg, 'trim-start')}
                        className="absolute left-0 top-0 bottom-0 w-2 hover:bg-white/30 cursor-ew-resize"
                      />
                      <span className="text-[11px] font-semibold truncate pointer-events-none">
                        {seg.text.replace(/\r?\n/g, ' ') || 'Text'}
                      </span>
                      <div
                        title="Drag to trim text end"
                        onPointerDown={(e) => startTextOverlayDrag(e, seg, 'trim-end')}
                        className="absolute right-0 top-0 bottom-0 w-2 hover:bg-white/30 cursor-ew-resize"
                      />
                    </div>
                  );
                })}
              </div>

              {/* Audio Track Lanes */}
              {audioTracks.map((track) => {
                const selected = track.id === selectedAudioTrackId;
                const effectivelySilenced =
                  track.muted || track.volume <= 0.001 || (anySolo && !track.solo);
                const isCustom = track.kind === 'custom';
                const barClass = isCustom ? 'bg-[#64D2FF]' : 'bg-[#30D158]';
                const laneBg = isCustom ? 'bg-[#17222B]' : 'bg-[#16241C]';
                const laneBorder = selected
                  ? 'border-[#0A84FF]'
                  : isCustom
                    ? 'border-[#273E4F]'
                    : 'border-[#233E2D]';

                if (track.linkedToVideoClips) {
                  const peaks = track.waveformPeaks;
                  const totalSrc = Math.max(1, track.sourceDurationMs || telemetry?.durationMs || 1);

                  return (
                    <div
                      key={track.id}
                      className={`h-10 relative rounded-lg bg-[#1A1A1F] ${
                        effectivelySilenced ? 'opacity-35' : ''
                      }`}
                    >
                      {clipLayouts.map(({ clip, leftPct, widthPct }) => {
                        const sIdx = Math.floor((clip.sourceStartMs / totalSrc) * peaks.length);
                        const eIdx = Math.max(
                          sIdx + 1,
                          Math.ceil((clip.sourceEndMs / totalSrc) * peaks.length)
                        );
                        const slice = peaks.slice(sIdx, eIdx);

                        return (
                          <div
                            key={`${track.id}-${clip.id}`}
                            title="Right-click for volume, mute, solo, fades, split, or delete"
                            onPointerDown={(e) => {
                              if (e.button !== 0) return;
                              e.stopPropagation();
                              setContextMenu(null);
                              studioActions.selectAudioTrack(track.id);
                              studioActions.setPlayheadOutputMs(clientXToOutputMs(e.clientX));
                            }}
                            onContextMenu={(e) => {
                              studioActions.selectAudioTrack(track.id);
                              openContextMenu(e, {
                                kind: 'audio',
                                audioId: track.id,
                                outputTimeMs: clientXToOutputMs(e.clientX),
                              });
                            }}
                            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                            className={`absolute top-0.5 bottom-0.5 rounded-md border px-2.5 py-1 flex flex-col justify-between overflow-hidden cursor-pointer ${laneBg} ${laneBorder}`}
                          >
                            <div className="flex items-center justify-between text-[10px] pointer-events-none">
                              <span className="font-medium text-[#E4E4E7] truncate">
                                {track.name}
                              </span>
                              <span className="font-mono-code text-[#A1A1AA]">
                                {Math.round(track.volume * 100)}%
                              </span>
                            </div>

                            <div className="h-3.5 flex items-end gap-[2px] pointer-events-none overflow-hidden opacity-85">
                              {slice.slice(0, 110).map((pk, idx) => (
                                <div
                                  key={idx}
                                  style={{
                                    height: `${Math.min(
                                      100,
                                      Math.max(14, Math.round(pk * Math.min(1.5, track.volume) * 100))
                                    )}%`,
                                  }}
                                  className={`flex-1 min-w-[2px] rounded-t ${barClass}`}
                                />
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                }

                const clipDurMs = Math.max(150, track.sourceEndMs - track.sourceStartMs);
                const leftPct = Math.min(99, (track.timelineStartMs / totalOutputMs) * 100);
                const widthPct = Math.max(
                  1.5,
                  Math.min(100 - leftPct, (clipDurMs / totalOutputMs) * 100)
                );

                const totalSrc = Math.max(1, track.sourceDurationMs);
                const peaks = track.waveformPeaks;
                const sIdx = Math.floor((track.sourceStartMs / totalSrc) * peaks.length);
                const eIdx = Math.max(
                  sIdx + 1,
                  Math.ceil((track.sourceEndMs / totalSrc) * peaks.length)
                );
                const slice = peaks.slice(sIdx, eIdx);

                return (
                  <div
                    key={track.id}
                    onContextMenu={(e) =>
                      openContextMenu(e, {
                        kind: 'lane-audio',
                        outputTimeMs: clientXToOutputMs(e.clientX),
                      })
                    }
                    className={`h-10 relative rounded-lg bg-[#1A1A1F] ${
                      effectivelySilenced ? 'opacity-35' : ''
                    }`}
                  >
                    <div
                      title="Drag to move • Right-click for volume, mute, solo, fades, split, or delete"
                      onPointerDown={(e) => startAudioClipDrag(e, track, 'move')}
                      onContextMenu={(e) => {
                        studioActions.selectAudioTrack(track.id);
                        openContextMenu(e, {
                          kind: 'audio',
                          audioId: track.id,
                          outputTimeMs: clientXToOutputMs(e.clientX),
                        });
                      }}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className={`absolute top-0.5 bottom-0.5 rounded-md border px-2.5 py-1 flex flex-col justify-between overflow-hidden cursor-grab active:cursor-grabbing ${laneBg} ${laneBorder}`}
                    >
                      <div
                        title="Drag to trim audio start"
                        onPointerDown={(e) => startAudioClipDrag(e, track, 'trim-start')}
                        className="absolute left-0 top-0 bottom-0 w-2 bg-white/10 hover:bg-[#0A84FF] cursor-ew-resize z-10"
                      />
                      <div
                        title="Drag to trim audio end"
                        onPointerDown={(e) => startAudioClipDrag(e, track, 'trim-end')}
                        className="absolute right-0 top-0 bottom-0 w-2 bg-white/10 hover:bg-[#0A84FF] cursor-ew-resize z-10"
                      />

                      <div className="flex items-center justify-between text-[10px] pointer-events-none">
                        <span className="font-medium text-[#E4E4E7] truncate">
                          {track.name} ({formatTimecode(clipDurMs, false)})
                        </span>
                        <span className="font-mono-code text-[#A1A1AA]">
                          {Math.round(track.volume * 100)}%
                        </span>
                      </div>

                      <div className="h-3.5 flex items-end gap-[2px] pointer-events-none overflow-hidden opacity-85">
                        {slice.slice(0, 120).map((pk, idx) => (
                          <div
                            key={idx}
                            style={{
                              height: `${Math.min(
                                100,
                                Math.max(14, Math.round(pk * Math.min(1.5, track.volume) * 100))
                              )}%`,
                            }}
                            className={`flex-1 min-w-[2px] rounded-t ${barClass}`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}

              {audioTracks.length === 0 && (
                <div
                  onContextMenu={(e) =>
                    openContextMenu(e, {
                      kind: 'lane-audio',
                      outputTimeMs: clientXToOutputMs(e.clientX),
                    })
                  }
                  className="h-10 rounded-lg border border-dashed border-[#2E2E34] flex items-center justify-center"
                >
                  <span className="text-[11px] text-[#71717A] pointer-events-none">
                    Right-click or click Add Audio to place music or voiceover on the timeline
                  </span>
                </div>
              )}
            </div>

            {/* Flat Crisp Playhead Needle */}
            <div
              style={{ left: `${playheadPct}%` }}
              className="absolute top-0 bottom-0 w-[1.5px] bg-[#F5F5F7] pointer-events-none z-30"
            >
              <div className="w-2.5 h-2.5 -ml-[4px] rounded-b-sm bg-[#0A84FF]" />
            </div>
          </div>
        </div>
      </div>

      {/* Floating Right-Click Context Menu for Zooms, Clips, Audio, Text & Lanes */}
      <TimelineContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onTriggerImportAudio={() => audioFileInputRef.current?.click()}
      />
    </section>
  );
};
