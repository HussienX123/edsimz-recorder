import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  BoundingBox,
  Camera,
  Check,
  Crop,
  Crosshair,
  Pause,
  Play,
  SkipBack,
  SpeakerHigh,
  SpeakerSlash,
  TextT,
} from '@phosphor-icons/react';
import { buildCameraViewTrack } from '../engine/cameraCage';
import {
  computeOutputDimensions,
  getCroppedSourceRect,
  isVideoCropped,
  mapCroppedNormToSourceNorm,
  renderStudioFrame,
  sanitizeVideoCrop,
  type StudioFrameLayoutInfo,
} from '../engine/compositor';
import { buildSmoothedCursorTrack } from '../engine/spring';
import {
  formatTimecode,
  getTotalOutputDurationMs,
  mapOutputTimeToSource,
} from '../engine/timelineMath';
import { studioActions, useStudioStore } from '../store/studioStore';

export const StudioCanvas: React.FC = () => {
  const projectName = useStudioStore((s) => s.projectName);
  const screenVideoUrl = useStudioStore((s) => s.screenVideoUrl);
  const webcamVideoUrl = useStudioStore((s) => s.webcamVideoUrl);
  const audioTracks = useStudioStore((s) => s.audioTracks);
  const wallpaperImageUrl = useStudioStore((s) => s.wallpaperImageUrl);
  const telemetry = useStudioStore((s) => s.telemetry);
  const settings = useStudioStore((s) => s.settings);
  const zoomSegments = useStudioStore((s) => s.zoomSegments);
  const trimClips = useStudioStore((s) => s.trimClips);
  const textOverlays = useStudioStore((s) => s.textOverlays);
  const playheadOutputMs = useStudioStore((s) => s.playheadOutputMs);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const selectedZoomId = useStudioStore((s) => s.selectedZoomId);
  const selectedTextId = useStudioStore((s) => s.selectedTextId);
  const pickingManualZoomTarget = useStudioStore((s) => s.pickingManualZoomTarget);
  const cropMode = useStudioStore((s) => s.cropMode);
  const showCageDebug = useStudioStore((s) => s.showCageDebug);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cropVideoLayerRef = useRef<HTMLDivElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);
  const audioElRefs = useRef<Map<string, HTMLAudioElement>>(new Map());
  const lastLayoutRef = useRef<StudioFrameLayoutInfo | null>(null);
  const suppressNextClickRef = useRef(false);
  const [wallpaperImg, setWallpaperImg] = useState<HTMLImageElement | null>(null);
  const [previewMuted, setPreviewMuted] = useState(false);
  const [hoveringTextOverlay, setHoveringTextOverlay] = useState(false);
  const [inlineEditingTextId, setInlineEditingTextId] = useState<string | null>(null);
  const [cropVideoBoxPct, setCropVideoBoxPct] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    srcW: number;
    srcH: number;
  } | null>(null);
  const [draggingCrop, setDraggingCrop] = useState(false);

  const activeCrop = useMemo(() => sanitizeVideoCrop(settings.crop), [settings.crop]);
  const hasCrop = isVideoCropped(activeCrop);

  const totalOutputMs = useMemo(() => getTotalOutputDurationMs(trimClips), [trimClips]);

  useEffect(() => {
    const src = settings.background.customImageDataUrl || wallpaperImageUrl;
    if (!src) {
      setWallpaperImg(null);
      return;
    }
    const img = new Image();
    img.onload = () => setWallpaperImg(img);
    img.src = src;
  }, [settings.background.customImageDataUrl, wallpaperImageUrl]);

  const cursorTrack = useMemo(() => {
    if (!telemetry) return null;
    return buildSmoothedCursorTrack(
      telemetry.mouseEvents,
      telemetry.durationMs,
      settings.cursorSmoothing,
      1000 / 60
    );
  }, [telemetry, settings.cursorSmoothing]);

  const cameraTrack = useMemo(() => {
    if (!telemetry || !cursorTrack) return null;
    return buildCameraViewTrack(
      zoomSegments,
      cursorTrack,
      telemetry.durationMs,
      settings.applyZooms,
      1000 / 60
    );
  }, [telemetry, cursorTrack, zoomSegments, settings.applyZooms]);

  const previewDims = useMemo(() => {
    if (!telemetry) return { width: 1280, height: 720 };
    return computeOutputDimensions(
      settings.aspectRatio,
      '1080p',
      telemetry.sourceWidth,
      telemetry.sourceHeight,
      cropMode ? undefined : settings.crop
    );
  }, [settings.aspectRatio, settings.crop, cropMode, telemetry]);

  // Press Enter or Escape while in Free-Crop mode to apply & finish immediately
  useEffect(() => {
    if (!cropMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        studioActions.setCropMode(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cropMode]);

  useEffect(() => {
    const vid = screenVideoRef.current;
    const camVid = webcamVideoRef.current;

    if (!isPlaying) {
      vid?.pause();
      camVid?.pause();
      audioElRefs.current.forEach((el) => el.pause());
      return;
    }

    let rafId = 0;
    let prevWallMs = performance.now();

    const tick = (nowMs: number) => {
      const dt = Math.min(64, Math.max(0, nowMs - prevWallMs));
      prevWallMs = nowMs;

      const curState = studioActions.getState();
      const curOut = curState.playheadOutputMs;
      const nextOut = curOut + dt;

      if (nextOut >= totalOutputMs) {
        studioActions.setPlayheadOutputMs(totalOutputMs);
        studioActions.setIsPlaying(false);
        return;
      }

      studioActions.setPlayheadOutputMs(nextOut);
      const mapped = mapOutputTimeToSource(nextOut, curState.trimClips);
      const targetSec = mapped.sourceTimeMs / 1000;

      const tracks = curState.audioTracks;
      const hasExplicitAudioTracks = tracks.length > 0;
      const anySolo = tracks.some((t) => t.solo && !t.muted);

      if (vid) {
        vid.playbackRate = Math.min(4, Math.max(0.25, mapped.speed));
        vid.muted =
          hasExplicitAudioTracks ||
          previewMuted ||
          mapped.muted ||
          settings.systemAudioVolume <= 0.001;
        vid.volume = Math.min(1, Math.max(0, settings.systemAudioVolume));
        if (Math.abs(vid.currentTime - targetSec) > 0.14) {
          vid.currentTime = targetSec;
        }
        if (vid.paused) vid.play().catch(() => {});
      }

      if (camVid) {
        camVid.playbackRate = Math.min(4, Math.max(0.25, mapped.speed));
        if (Math.abs(camVid.currentTime - targetSec) > 0.16) {
          camVid.currentTime = targetSec;
        }
        if (camVid.paused) camVid.play().catch(() => {});
      }

      for (const track of tracks) {
        const el = audioElRefs.current.get(track.id);
        if (!el) continue;

        const silenced =
          previewMuted || track.muted || track.volume <= 0.001 || (anySolo && !track.solo);

        if (track.linkedToVideoClips) {
          if (silenced || mapped.muted) {
            el.muted = true;
          } else {
            el.muted = false;
            let env = 1;
            if (track.fadeInMs > 10 && nextOut < track.fadeInMs) {
              env *= Math.max(0, nextOut / track.fadeInMs);
            }
            if (track.fadeOutMs > 10 && totalOutputMs - nextOut < track.fadeOutMs) {
              env *= Math.max(0, (totalOutputMs - nextOut) / track.fadeOutMs);
            }
            el.volume = Math.min(1, Math.max(0, track.volume * env));
          }
          el.playbackRate = Math.min(4, Math.max(0.25, mapped.speed));
          if (Math.abs(el.currentTime - targetSec) > 0.16) {
            el.currentTime = targetSec;
          }
          if (el.paused) el.play().catch(() => {});
        } else {
          const clipDurMs = Math.max(100, track.sourceEndMs - track.sourceStartMs);
          const localMs = nextOut - track.timelineStartMs;
          const inRange = localMs >= 0 && localMs <= clipDurMs;

          if (!inRange || silenced) {
            if (!el.paused) el.pause();
            continue;
          }

          let env = 1;
          if (track.fadeInMs > 10 && localMs < track.fadeInMs) {
            env *= Math.max(0, localMs / track.fadeInMs);
          }
          if (track.fadeOutMs > 10 && clipDurMs - localMs < track.fadeOutMs) {
            env *= Math.max(0, (clipDurMs - localMs) / track.fadeOutMs);
          }

          el.muted = false;
          el.playbackRate = 1;
          el.volume = Math.min(1, Math.max(0, track.volume * env));
          const trackTargetSec = (track.sourceStartMs + localMs) / 1000;
          if (Math.abs(el.currentTime - trackTargetSec) > 0.16) {
            el.currentTime = trackTargetSec;
          }
          if (el.paused) el.play().catch(() => {});
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalOutputMs, previewMuted, settings.systemAudioVolume]);

  useEffect(() => {
    if (isPlaying || !trimClips.length) return;
    const mapped = mapOutputTimeToSource(playheadOutputMs, trimClips);
    const targetSec = mapped.sourceTimeMs / 1000;
    if (screenVideoRef.current && Math.abs(screenVideoRef.current.currentTime - targetSec) > 0.01) {
      screenVideoRef.current.currentTime = targetSec;
    }
    if (webcamVideoRef.current && Math.abs(webcamVideoRef.current.currentTime - targetSec) > 0.02) {
      webcamVideoRef.current.currentTime = targetSec;
    }
    for (const track of audioTracks) {
      const el = audioElRefs.current.get(track.id);
      if (!el) continue;
      if (track.linkedToVideoClips) {
        if (Math.abs(el.currentTime - targetSec) > 0.03) {
          el.currentTime = targetSec;
        }
      } else {
        const localMs = playheadOutputMs - track.timelineStartMs;
        if (localMs >= 0 && localMs <= track.sourceEndMs - track.sourceStartMs) {
          const sec = (track.sourceStartMs + localMs) / 1000;
          if (Math.abs(el.currentTime - sec) > 0.03) {
            el.currentTime = sec;
          }
        }
      }
    }
  }, [playheadOutputMs, isPlaying, trimClips, audioTracks]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const vid = screenVideoRef.current;
    if (!canvas || !telemetry || !cursorTrack || !cameraTrack) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const drawCurrent = () => {
      const mapped = mapOutputTimeToSource(playheadOutputMs, trimClips);
      const cam = cameraTrack.viewAt(mapped.sourceTimeMs);
      const cur = cursorTrack.sampleAt(mapped.sourceTimeMs);
      const camVid = webcamVideoRef.current;

      const srcW = vid?.videoWidth || telemetry.sourceWidth;
      const srcH = vid?.videoHeight || telemetry.sourceHeight;
      const layout = renderStudioFrame({
        ctx,
        outW: canvas.width,
        outH: canvas.height,
        videoSource: vid && vid.readyState >= 2 ? vid : null,
        sourceWidth: srcW,
        sourceHeight: srcH,
        webcamSource: camVid && camVid.readyState >= 2 ? camVid : null,
        webcamWidth: camVid?.videoWidth || 0,
        webcamHeight: camVid?.videoHeight || 0,
        wallpaperImage: wallpaperImg,
        settings,
        camera: cam,
        cursor: cur,
        clicks: cursorTrack.clicks,
        keyChords: telemetry.keyChords,
        sourceTimeMs: mapped.sourceTimeMs,
        outputTimeMs: playheadOutputMs,
        textOverlays,
        selectedTextId,
        showCageDebug,
        ignoreCrop: cropMode,
      });
      lastLayoutRef.current = layout;

      if (cropMode && layout.outW > 0 && layout.outH > 0) {
        const nextBox = {
          left: (layout.baseVideoX / layout.outW) * 100,
          top: (layout.baseVideoY / layout.outH) * 100,
          width: (layout.baseVideoW / layout.outW) * 100,
          height: (layout.baseVideoH / layout.outH) * 100,
          srcW,
          srcH,
        };
        setCropVideoBoxPct((prev) =>
          prev &&
          Math.abs(prev.left - nextBox.left) < 0.05 &&
          Math.abs(prev.top - nextBox.top) < 0.05 &&
          Math.abs(prev.width - nextBox.width) < 0.05 &&
          Math.abs(prev.height - nextBox.height) < 0.05 &&
          prev.srcW === nextBox.srcW &&
          prev.srcH === nextBox.srcH
            ? prev
            : nextBox
        );
      }
    };

    drawCurrent();
    const onSeeked = () => drawCurrent();
    vid?.addEventListener('seeked', onSeeked);
    vid?.addEventListener('loadeddata', onSeeked);
    return () => {
      vid?.removeEventListener('seeked', onSeeked);
      vid?.removeEventListener('loadeddata', onSeeked);
    };
  }, [
    playheadOutputMs,
    trimClips,
    textOverlays,
    selectedTextId,
    telemetry,
    cursorTrack,
    cameraTrack,
    settings,
    wallpaperImg,
    showCageDebug,
    cropMode,
    previewDims,
  ]);

  const hitTestTextOverlayAtClient = (clientX: number, clientY: number): string | null => {
    const canvas = canvasRef.current;
    const layout = lastLayoutRef.current;
    if (!canvas || !layout || !layout.renderedTextBoxes.length) return null;
    const rect = canvas.getBoundingClientRect();
    const cx = ((clientX - rect.left) / Math.max(1, rect.width)) * canvas.width;
    const cy = ((clientY - rect.top) / Math.max(1, rect.height)) * canvas.height;

    for (let i = layout.renderedTextBoxes.length - 1; i >= 0; i--) {
      const b = layout.renderedTextBoxes[i];
      if (cx >= b.x - 6 && cx <= b.x + b.w + 6 && cy >= b.y - 6 && cy <= b.y + b.h + 6) {
        return b.id;
      }
    }
    return null;
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pickingManualZoomTarget) return;
    setHoveringTextOverlay(Boolean(hitTestTextOverlayAtClient(e.clientX, e.clientY)));
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pickingManualZoomTarget || !canvasRef.current || !lastLayoutRef.current) return;
    const hitId = hitTestTextOverlayAtClient(e.clientX, e.clientY);
    if (!hitId) return;

    e.stopPropagation();
    suppressNextClickRef.current = true;
    studioActions.setIsPlaying(false);
    studioActions.selectTextOverlay(hitId);

    const seg = textOverlays.find((t) => t.id === hitId);
    if (!seg) return;

    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const initX = seg.x;
    const initY = seg.y;
    let firstMove = true;

    const onMove = (ev: PointerEvent) => {
      const dxNorm = (ev.clientX - startClientX) / Math.max(1, rect.width);
      const dyNorm = (ev.clientY - startClientY) / Math.max(1, rect.height);
      studioActions.updateTextOverlay(
        hitId,
        {
          x: Number(Math.min(0.96, Math.max(0.04, initX + dxNorm)).toFixed(4)),
          y: Number(Math.min(0.95, Math.max(0.05, initY + dyNorm)).toFixed(4)),
        },
        firstMove
      );
      firstMove = false;
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 40);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hitId = hitTestTextOverlayAtClient(e.clientX, e.clientY);
    if (hitId) {
      e.stopPropagation();
      studioActions.setIsPlaying(false);
      studioActions.selectTextOverlay(hitId);
      setInlineEditingTextId(hitId);
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }

    if (!pickingManualZoomTarget || !selectedZoomId || !canvasRef.current || !lastLayoutRef.current) {
      if (selectedTextId && !hitTestTextOverlayAtClient(e.clientX, e.clientY)) {
        studioActions.selectTextOverlay(null);
        setInlineEditingTextId(null);
        return;
      }
      studioActions.togglePlay();
      return;
    }

    const rect = canvasRef.current.getBoundingClientRect();
    const canvasX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvasRef.current.width;
    const canvasY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvasRef.current.height;

    const layout = lastLayoutRef.current;
    const S = Math.max(1, layout.camera.scale);
    const focusX = layout.baseVideoX + layout.camera.centerX * layout.baseVideoW;
    const focusY = layout.baseVideoY + layout.camera.centerY * layout.baseVideoH;

    const stageX = (canvasX - layout.outW / 2) / S + focusX;
    const stageY = (canvasY - layout.outH / 2) / S + focusY;
    const croppedNormX = Math.min(1, Math.max(0, (stageX - layout.baseVideoX) / layout.baseVideoW));
    const croppedNormY = Math.min(1, Math.max(0, (stageY - layout.baseVideoY) / layout.baseVideoH));
    const sourceNorm = mapCroppedNormToSourceNorm(croppedNormX, croppedNormY, settings.crop);

    studioActions.updateZoomSegment(selectedZoomId, {
      mode: 'manual',
      targetX: Number(sourceNorm.x.toFixed(4)),
      targetY: Number(sourceNorm.y.toFixed(4)),
    });
    studioActions.setPickingManualZoomTarget(false);
  };

  type CropDragHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

  const startCropDrag = (e: React.PointerEvent, handle: CropDragHandle) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const layer = cropVideoLayerRef.current;
    if (!layer) return;

    const rect = layer.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const init = sanitizeVideoCrop(studioActions.getState().settings.crop);
    const minSpan = 0.15;
    let firstMove = true;
    setDraggingCrop(true);

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClientX) / Math.max(1, rect.width);
      const dy = (ev.clientY - startClientY) / Math.max(1, rect.height);

      let { top, right, bottom, left } = init;

      if (handle === 'move') {
        const spanX = 1 - init.left - init.right;
        const spanY = 1 - init.top - init.bottom;
        const nextLeft = Math.min(1 - spanX, Math.max(0, init.left + dx));
        const nextTop = Math.min(1 - spanY, Math.max(0, init.top + dy));
        left = nextLeft;
        right = 1 - spanX - nextLeft;
        top = nextTop;
        bottom = 1 - spanY - nextTop;
      } else {
        if (handle.includes('w')) {
          left = Math.min(1 - init.right - minSpan, Math.max(0, init.left + dx));
        }
        if (handle.includes('e')) {
          right = Math.min(1 - init.left - minSpan, Math.max(0, init.right - dx));
        }
        if (handle.includes('n')) {
          top = Math.min(1 - init.bottom - minSpan, Math.max(0, init.top + dy));
        }
        if (handle.includes('s')) {
          bottom = Math.min(1 - init.top - minSpan, Math.max(0, init.bottom - dy));
        }
      }

      studioActions.updateVideoCrop({ top, right, bottom, left }, firstMove);
      firstMove = false;
    };

    const onUp = () => {
      setDraggingCrop(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleSendFrameToSnapshotStudio = () => {
    const vid = screenVideoRef.current;
    if (!vid || vid.readyState < 2) return;
    studioActions.setIsPlaying(false);
    const w = vid.videoWidth || telemetry?.sourceWidth || 1600;
    const h = vid.videoHeight || telemetry?.sourceHeight || 900;
    const cropRect = getCroppedSourceRect(w, h, settings.crop);
    const outW = Math.max(16, Math.round(cropRect.sw));
    const outH = Math.max(16, Math.round(cropRect.sh));
    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    const g = c.getContext('2d');
    if (!g) return;
    g.drawImage(vid, cropRect.sx, cropRect.sy, cropRect.sw, cropRect.sh, 0, 0, outW, outH);
    studioActions.openSnapshotStudioWithImage(
      c.toDataURL('image/png'),
      outW,
      outH,
      settings.windowTitle || projectName
    );
  };

  const liveStats = useMemo(() => {
    if (!cameraTrack || !cursorTrack || !trimClips.length) {
      return { scale: 1, cursor: 'default', speed: 1 };
    }
    const mapped = mapOutputTimeToSource(playheadOutputMs, trimClips);
    const cam = cameraTrack.viewAt(mapped.sourceTimeMs);
    const cur = cursorTrack.sampleAt(mapped.sourceTimeMs);
    return {
      scale: cam.scale,
      cursor: cur.cursor,
      speed: mapped.speed,
    };
  }, [cameraTrack, cursorTrack, playheadOutputMs, trimClips]);

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#111113] relative select-none">
      {screenVideoUrl && (
        <video ref={screenVideoRef} src={screenVideoUrl} playsInline preload="auto" className="hidden" />
      )}
      {webcamVideoUrl && (
        <video
          ref={webcamVideoRef}
          src={webcamVideoUrl}
          muted
          playsInline
          preload="auto"
          className="hidden"
        />
      )}
      {audioTracks.map((track) =>
        track.audioUrl ? (
          <audio
            key={track.id}
            src={track.audioUrl}
            preload="auto"
            className="hidden"
            ref={(el) => {
              if (el) audioElRefs.current.set(track.id, el);
              else audioElRefs.current.delete(track.id);
            }}
          />
        ) : null
      )}

      {pickingManualZoomTarget && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-4 py-1.5 rounded-full bg-[#0A84FF] text-white text-xs font-semibold flex items-center gap-2">
          <Crosshair weight="bold" size={14} />
          <span>Click anywhere on the frame to pin zoom focus</span>
          <button
            type="button"
            onClick={() => studioActions.setPickingManualZoomTarget(false)}
            className="ml-1 underline cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Floating Inline Text Overlay Editor when Double-Clicked */}
      {inlineEditingTextId &&
        (() => {
          const activeSeg = textOverlays.find((t) => t.id === inlineEditingTextId);
          if (!activeSeg) return null;
          return (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 w-[380px] p-3 rounded-xl bg-[#1C1C20] border border-[#0A84FF] shadow-2xl flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#F5F5F7]">
                <span>Edit On-Screen Text</span>
                <button
                  type="button"
                  onClick={() => setInlineEditingTextId(null)}
                  className="px-2 py-0.5 rounded bg-[#0A84FF] text-white text-[11px] cursor-pointer"
                >
                  Done
                </button>
              </div>
              <textarea
                autoFocus
                rows={2}
                value={activeSeg.text}
                onChange={(e) =>
                  studioActions.updateTextOverlay(activeSeg.id, { text: e.target.value }, false)
                }
                onKeyDown={(e) => {
                  if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
                    setInlineEditingTextId(null);
                  }
                }}
                placeholder="Type on-screen text…"
                className="w-full p-2 rounded-lg bg-[#111113] border border-[#2E2E34] text-xs text-[#F5F5F7] outline-none resize-y select-text"
              />
            </div>
          );
        })()}

      {/* Floating Interactive Free-Crop Action Bar */}
      {cropMode && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 px-2.5 py-1.5 rounded-xl bg-[#18181B]/95 border border-[#0A84FF] shadow-2xl flex items-center gap-1.5 text-xs">
          <div className="flex items-center gap-1.5 px-1.5 text-[#F5F5F7] font-semibold">
            <Crop weight="bold" size={14} className="text-[#0A84FF]" />
            <span>Free Crop</span>
          </div>

          {cropVideoBoxPct && (
            <span className="px-2 py-0.5 rounded bg-[#222226] border border-[#32323A] font-mono-code text-[11px] text-[#D4D4D8]">
              {Math.round((1 - activeCrop.left - activeCrop.right) * cropVideoBoxPct.srcW)}×
              {Math.round((1 - activeCrop.top - activeCrop.bottom) * cropVideoBoxPct.srcH)} px
            </span>
          )}

          <div className="h-4 w-px bg-[#2E2E34] mx-0.5" />

          <button
            type="button"
            title="Crop off Windows taskbar (bottom 4.5%)"
            onClick={() => studioActions.updateVideoCrop({ bottom: 0.045 })}
            className="h-6 px-2 rounded-md bg-[#26262B] hover:bg-[#32323A] text-[11px] text-[#E4E4E7] cursor-pointer whitespace-nowrap"
          >
            No Taskbar
          </button>

          <button
            type="button"
            title="Crop off top window/browser toolbar (top 6.5%)"
            onClick={() => studioActions.updateVideoCrop({ top: 0.065 })}
            className="h-6 px-2 rounded-md bg-[#26262B] hover:bg-[#32323A] text-[11px] text-[#E4E4E7] cursor-pointer whitespace-nowrap"
          >
            No Top Bar
          </button>

          <button
            type="button"
            title="Crop both top toolbar & bottom taskbar"
            onClick={() => studioActions.updateVideoCrop({ top: 0.065, bottom: 0.045 })}
            className="h-6 px-2 rounded-md bg-[#26262B] hover:bg-[#32323A] text-[11px] text-[#E4E4E7] cursor-pointer whitespace-nowrap"
          >
            Clean Window
          </button>

          {hasCrop && (
            <button
              type="button"
              title="Reset crop to full frame"
              onClick={() => studioActions.resetVideoCrop()}
              className="h-6 px-2 rounded-md bg-[#26262B] hover:bg-[#32323A] text-[11px] text-[#A1A1AA] hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <ArrowCounterClockwise size={11} />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            title="Apply crop & wrap padding around selection (Enter)"
            onClick={() => studioActions.setCropMode(false)}
            className="h-6 px-2.5 rounded-md bg-[#0A84FF] hover:bg-[#1E90FF] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap ml-0.5"
          >
            <Check weight="bold" size={12} />
            <span>Done</span>
          </button>
        </div>
      )}

      {/* Center Stage */}
      <div className="flex-1 min-h-0 p-4 flex items-center justify-center overflow-hidden">
        <div
          style={{
            aspectRatio: `${previewDims.width} / ${previewDims.height}`,
          }}
          className="relative max-w-full max-h-full flex items-center justify-center"
        >
          <canvas
            ref={canvasRef}
            width={previewDims.width}
            height={previewDims.height}
            onPointerMove={cropMode ? undefined : handleCanvasPointerMove}
            onPointerDown={cropMode ? undefined : handleCanvasPointerDown}
            onDoubleClick={cropMode ? undefined : handleCanvasDoubleClick}
            onClick={cropMode ? undefined : handleCanvasClick}
            className={`w-full h-full block rounded-xl border border-[#2E2E34] ${
              cropMode
                ? 'cursor-default'
                : pickingManualZoomTarget
                  ? 'cursor-crosshair ring-2 ring-[#0A84FF]'
                  : hoveringTextOverlay
                    ? 'cursor-move'
                    : 'cursor-pointer'
            }`}
          />

          {/* Interactive 8-Handle Free-Crop Overlay Mapped 1:1 to Video Frame */}
          {cropMode && cropVideoBoxPct && (
            <div
              ref={cropVideoLayerRef}
              style={{
                left: `${cropVideoBoxPct.left}%`,
                top: `${cropVideoBoxPct.top}%`,
                width: `${cropVideoBoxPct.width}%`,
                height: `${cropVideoBoxPct.height}%`,
              }}
              className="absolute z-20 overflow-hidden"
            >
              {/* Darkened Scrim Over Cropped-Out Margins */}
              <div
                style={{ top: 0, left: 0, right: 0, height: `${activeCrop.top * 100}%` }}
                className="absolute bg-black/62 pointer-events-none"
              />
              <div
                style={{ bottom: 0, left: 0, right: 0, height: `${activeCrop.bottom * 100}%` }}
                className="absolute bg-black/62 pointer-events-none"
              />
              <div
                style={{
                  top: `${activeCrop.top * 100}%`,
                  bottom: `${activeCrop.bottom * 100}%`,
                  left: 0,
                  width: `${activeCrop.left * 100}%`,
                }}
                className="absolute bg-black/62 pointer-events-none"
              />
              <div
                style={{
                  top: `${activeCrop.top * 100}%`,
                  bottom: `${activeCrop.bottom * 100}%`,
                  right: 0,
                  width: `${activeCrop.right * 100}%`,
                }}
                className="absolute bg-black/62 pointer-events-none"
              />

              {/* Active Crop Rectangle with Drag-to-Move + 8 Resize Handles */}
              <div
                onPointerDown={(e) => startCropDrag(e, 'move')}
                style={{
                  left: `${activeCrop.left * 100}%`,
                  right: `${activeCrop.right * 100}%`,
                  top: `${activeCrop.top * 100}%`,
                  bottom: `${activeCrop.bottom * 100}%`,
                }}
                className="absolute border-2 border-[#0A84FF] shadow-[0_0_0_1px_rgba(255,255,255,0.45)_inset] cursor-move"
              >
                {/* Rule-of-thirds composition guides */}
                <div
                  className={`absolute inset-0 pointer-events-none transition-opacity ${
                    draggingCrop ? 'opacity-70' : 'opacity-25'
                  }`}
                >
                  <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/60" />
                  <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/60" />
                  <div className="absolute top-1/3 left-0 right-0 h-px bg-white/60" />
                  <div className="absolute top-2/3 left-0 right-0 h-px bg-white/60" />
                </div>

                {/* Edge Handles (N, S, W, E) */}
                <div
                  onPointerDown={(e) => startCropDrag(e, 'n')}
                  title="Drag to crop top edge"
                  className="absolute -top-1.5 left-4 right-4 h-3 cursor-ns-resize flex items-center justify-center"
                >
                  <div className="w-10 h-1.5 rounded-full bg-white border border-[#0A84FF] shadow" />
                </div>
                <div
                  onPointerDown={(e) => startCropDrag(e, 's')}
                  title="Drag to crop bottom edge"
                  className="absolute -bottom-1.5 left-4 right-4 h-3 cursor-ns-resize flex items-center justify-center"
                >
                  <div className="w-10 h-1.5 rounded-full bg-white border border-[#0A84FF] shadow" />
                </div>
                <div
                  onPointerDown={(e) => startCropDrag(e, 'w')}
                  title="Drag to crop left edge"
                  className="absolute top-4 bottom-4 -left-1.5 w-3 cursor-ew-resize flex items-center justify-center"
                >
                  <div className="h-10 w-1.5 rounded-full bg-white border border-[#0A84FF] shadow" />
                </div>
                <div
                  onPointerDown={(e) => startCropDrag(e, 'e')}
                  title="Drag to crop right edge"
                  className="absolute top-4 bottom-4 -right-1.5 w-3 cursor-ew-resize flex items-center justify-center"
                >
                  <div className="h-10 w-1.5 rounded-full bg-white border border-[#0A84FF] shadow" />
                </div>

                {/* 4 Corner Handles (NW, NE, SW, SE) */}
                <div
                  onPointerDown={(e) => startCropDrag(e, 'nw')}
                  className="absolute -top-2 -left-2 w-4 h-4 rounded-sm bg-white border-2 border-[#0A84FF] shadow cursor-nwse-resize"
                />
                <div
                  onPointerDown={(e) => startCropDrag(e, 'ne')}
                  className="absolute -top-2 -right-2 w-4 h-4 rounded-sm bg-white border-2 border-[#0A84FF] shadow cursor-nesw-resize"
                />
                <div
                  onPointerDown={(e) => startCropDrag(e, 'sw')}
                  className="absolute -bottom-2 -left-2 w-4 h-4 rounded-sm bg-white border-2 border-[#0A84FF] shadow cursor-nesw-resize"
                />
                <div
                  onPointerDown={(e) => startCropDrag(e, 'se')}
                  className="absolute -bottom-2 -right-2 w-4 h-4 rounded-sm bg-white border-2 border-[#0A84FF] shadow cursor-nwse-resize"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Flat Transport Bar */}
      <div className="h-11 px-4 border-t border-[#2E2E34] bg-[#18181B] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Jump to start"
            title="Jump to Start"
            onClick={() => {
              studioActions.setIsPlaying(false);
              studioActions.setPlayheadOutputMs(0);
            }}
            className="w-8 h-8 rounded-lg hover:bg-[#26262B] text-[#D4D4D8] flex items-center justify-center cursor-pointer"
          >
            <SkipBack weight="fill" size={14} />
          </button>

          <button
            type="button"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            title="Play / Pause (Space)"
            onClick={() => studioActions.togglePlay()}
            className="w-8 h-8 rounded-lg bg-[#0A84FF] hover:bg-[#1E90FF] text-white flex items-center justify-center cursor-pointer"
          >
            {isPlaying ? <Pause weight="fill" size={15} /> : <Play weight="fill" size={15} />}
          </button>

          <button
            type="button"
            aria-label={previewMuted ? 'Unmute preview' : 'Mute preview'}
            title={previewMuted ? 'Unmute Preview' : 'Mute Preview'}
            onClick={() => setPreviewMuted((m) => !m)}
            className="w-8 h-8 rounded-lg hover:bg-[#26262B] text-[#D4D4D8] flex items-center justify-center cursor-pointer"
          >
            {previewMuted ? <SpeakerSlash size={15} /> : <SpeakerHigh size={15} />}
          </button>

          <div className="ml-2 font-mono-code text-xs text-[#F5F5F7] whitespace-nowrap">
            <span>{formatTimecode(playheadOutputMs)}</span>
            <span className="text-[#71717A] mx-1.5">/</span>
            <span className="text-[#A1A1AA]">{formatTimecode(totalOutputMs)}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            title={
              cropMode
                ? 'Finish cropping & apply studio padding'
                : 'Free-crop video edges (hide taskbar, browser toolbar, or window chrome)'
            }
            onClick={() => studioActions.setCropMode(!cropMode)}
            className={`h-7 px-2.5 rounded-md border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              cropMode
                ? 'bg-[#0A84FF] border-[#0A84FF] text-white font-semibold'
                : hasCrop
                  ? 'bg-[#1D2A3A] border-[#0A84FF] text-[#8EC5FF]'
                  : 'bg-[#26262B] hover:bg-[#303036] border-[#34343B] text-[#F5F5F7]'
            }`}
          >
            <Crop weight={cropMode || hasCrop ? 'bold' : 'regular'} size={13} />
            <span>{cropMode ? 'Done Crop' : hasCrop ? 'Cropped' : 'Crop'}</span>
          </button>

          <button
            type="button"
            title="Add On-Screen Text at Playhead (T)"
            onClick={() => {
              studioActions.setIsPlaying(false);
              const id = studioActions.addTextOverlayAtPlayhead();
              setInlineEditingTextId(id);
            }}
            className="h-7 px-2.5 rounded-md bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-[11px] font-medium text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <TextT weight="bold" size={13} className="text-[#FFD60A]" />
            <span>Add Text</span>
          </button>

          <button
            type="button"
            title="Open current frame in Snapshot Studio"
            onClick={handleSendFrameToSnapshotStudio}
            className="h-7 px-2.5 rounded-md bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-[11px] font-medium text-[#E4E4E7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Camera size={13} />
            <span>Frame to Snapshot</span>
          </button>

          <span className="h-7 px-2.5 rounded-md bg-[#222226] border border-[#2E2E34] font-mono-code text-[11px] text-[#D4D4D8] flex items-center whitespace-nowrap">
            {liveStats.scale.toFixed(2)}×
          </span>

          {liveStats.speed !== 1 && (
            <span className="h-7 px-2.5 rounded-md bg-[#222226] border border-[#2E2E34] font-mono-code text-[11px] text-[#F5F5F7] flex items-center whitespace-nowrap">
              {liveStats.speed}× Speed
            </span>
          )}

          <span className="hidden xl:flex h-7 px-2.5 rounded-md bg-[#222226] border border-[#2E2E34] font-mono-code text-[11px] text-[#A1A1AA] items-center whitespace-nowrap">
            {previewDims.width}×{previewDims.height}
          </span>

          <button
            type="button"
            title="Show 45% Camera Cage Deadzone"
            onClick={() => studioActions.setShowCageDebug(!showCageDebug)}
            className={`h-7 px-2.5 rounded-md border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              showCageDebug
                ? 'bg-[#1D2A3A] border-[#0A84FF] text-[#8EC5FF]'
                : 'bg-[#222226] border-[#2E2E34] text-[#A1A1AA] hover:text-[#F5F5F7]'
            }`}
          >
            <BoundingBox size={13} />
            <span className="hidden lg:inline">45% Cage</span>
          </button>
        </div>
      </div>
    </div>
  );
};
