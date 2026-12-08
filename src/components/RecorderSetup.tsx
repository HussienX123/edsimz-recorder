import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  ArrowsClockwise,
  Camera,
  Crop,
  Desktop,
  Microphone,
  Pause,
  Play,
  SpeakerHigh,
  Stop,
  UploadSimple,
  VideoCamera,
} from '@phosphor-icons/react';
import {
  generateInteractiveDemoRecording,
  startStudioRecordingSession,
  type ActiveRecordingController,
} from '../engine/recorderSession';
import { formatTimecode } from '../engine/timelineMath';
import type { CaptureSourceInfo, SystemAudioSourceInfo } from '../shared/types';
import { studioActions, useStudioStore } from '../store/studioStore';
import {
  EdSimzLogoMark,
  VectorCageDiagram,
  VectorDisplayIllustration,
} from './VectorArtwork';

export const RecorderSetup: React.FC = () => {
  const hasExistingProject = useStudioStore((s) => Boolean(s.telemetry && s.screenVideoUrl));

  const [sources, setSources] = useState<CaptureSourceInfo[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'screen' | 'window'>('all');
  const [loadingSources, setLoadingSources] = useState(false);

  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [systemAudioSources, setSystemAudioSources] = useState<SystemAudioSourceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>('none');
  const [selectedCamId, setSelectedCamId] = useState<string>('none');
  const [selectedSysAudioId, setSelectedSysAudioId] = useState<string>('default');
  const [targetFps, setTargetFps] = useState<30 | 60>(60);
  const [useCountdown, setUseCountdown] = useState(true);
  const [minimizeOnStart, setMinimizeOnStart] = useState(true);

  const [countdownNumber, setCountdownNumber] = useState<number | null>(null);
  const [activeController, setActiveController] = useState<ActiveRecordingController | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [busyDemo, setBusyDemo] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const camPreviewRef = useRef<HTMLVideoElement | null>(null);
  const activeCtrlRef = useRef<ActiveRecordingController | null>(null);
  activeCtrlRef.current = activeController;

  const refreshSources = useCallback(async () => {
    setLoadingSources(true);
    try {
      if (window.edsimz) {
        const list = await window.edsimz.listCaptureSources();
        setSources(list);
        if (list.length > 0 && !list.some((s) => s.id === selectedSourceId)) {
          setSelectedSourceId(list[0].id);
        }
      } else {
        const w = window.screen.width || 1920;
        const h = window.screen.height || 1080;
        const browserFallback: CaptureSourceInfo = {
          id: 'browser:display',
          name: `Display 1 • Primary (${w}×${h})`,
          kind: 'screen',
          thumbnailDataUrl: '',
          bounds: {
            x: 0,
            y: 0,
            width: w,
            height: h,
            scaleFactor: window.devicePixelRatio || 1,
          },
          physicalBounds: { x: 0, y: 0, width: w, height: h },
        };
        setSources([browserFallback]);
        setSelectedSourceId(browserFallback.id);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingSources(false);
    }
  }, [selectedSourceId]);

  const refreshDevices = useCallback(async () => {
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const devs = await navigator.mediaDevices.enumerateDevices();
        setMics(devs.filter((d) => d.kind === 'audioinput'));
        setCameras(devs.filter((d) => d.kind === 'videoinput'));

        if (!window.edsimz?.listSystemAudioSources) {
          const browserOutputs = devs
            .filter(
              (d) =>
                d.kind === 'audiooutput' &&
                d.deviceId &&
                d.deviceId !== 'default' &&
                d.deviceId !== 'communications'
            )
            .map((d, idx) => ({
              id: d.deviceId,
              name: d.label || `System Output ${idx + 1}`,
              isDefault: idx === 0,
            }));
          setSystemAudioSources(browserOutputs);
        }
      }
    } catch {}

    if (window.edsimz?.listSystemAudioSources) {
      try {
        const sysList = await window.edsimz.listSystemAudioSources();
        setSystemAudioSources(sysList);
      } catch {}
    }
  }, []);

  useEffect(() => {
    refreshSources();
    refreshDevices();
  }, [refreshSources, refreshDevices]);

  useEffect(() => {
    let activeStream: MediaStream | null = null;
    if (selectedCamId !== 'none' && !activeController) {
      navigator.mediaDevices
        .getUserMedia({
          video: {
            deviceId: selectedCamId === 'default' ? undefined : { exact: selectedCamId },
            width: { ideal: 640 },
            height: { ideal: 360 },
          },
          audio: false,
        })
        .then((stream) => {
          activeStream = stream;
          if (camPreviewRef.current) {
            camPreviewRef.current.srcObject = stream;
          }
          refreshDevices();
        })
        .catch(() => {});
    } else if (camPreviewRef.current) {
      camPreviewRef.current.srcObject = null;
    }

    return () => {
      activeStream?.getTracks().forEach((t) => t.stop());
    };
  }, [selectedCamId, activeController, refreshDevices]);

  const handleStopRecording = useCallback(async () => {
    const ctrl = activeCtrlRef.current;
    if (!ctrl) return;
    try {
      setActiveController(null);
      setIsPaused(false);
      const completed = await ctrl.stop();
      studioActions.loadCompletedRecording(completed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleTogglePause = useCallback(() => {
    const ctrl = activeCtrlRef.current;
    if (!ctrl) return;
    if (ctrl.isPaused()) {
      ctrl.resume();
      setIsPaused(false);
    } else {
      ctrl.pause();
      setIsPaused(true);
    }
  }, []);

  useEffect(() => {
    if (!window.edsimz) return;
    return window.edsimz.onRecorderCommand((cmd) => {
      if (cmd === 'stop') {
        handleStopRecording();
      } else if (cmd === 'toggle-pause') {
        handleTogglePause();
      }
    });
  }, [handleStopRecording, handleTogglePause]);

  useEffect(() => {
    if (!activeController) return;
    const id = window.setInterval(() => {
      setElapsedMs(activeController.getElapsedMs());
      setIsPaused(activeController.isPaused());
    }, 100);
    return () => window.clearInterval(id);
  }, [activeController]);

  const handleStartClick = async () => {
    setErrorMsg(null);
    const chosenSource = sources.find((s) => s.id === selectedSourceId) || sources[0];
    if (!chosenSource) {
      setErrorMsg('Select a display or window to record.');
      return;
    }

    if (useCountdown) {
      for (const count of [3, 2, 1]) {
        setCountdownNumber(count);
        await new Promise((r) => setTimeout(r, 750));
      }
      setCountdownNumber(null);
    }

    try {
      const controller = await startStudioRecordingSession({
        source: chosenSource,
        captureSystemAudio: selectedSysAudioId !== 'none',
        systemAudioDeviceId: selectedSysAudioId === 'none' ? null : selectedSysAudioId,
        micDeviceId: selectedMicId === 'none' ? null : selectedMicId,
        webcamDeviceId: selectedCamId === 'none' ? null : selectedCamId,
        targetFps,
        minimizeOnStart,
      });
      setElapsedMs(0);
      setIsPaused(false);
      setActiveController(controller);
    } catch (err) {
      setCountdownNumber(null);
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not start screen recording. Check permissions.'
      );
    }
  };

  const handleLoadDemo = async () => {
    setErrorMsg(null);
    setBusyDemo(true);
    try {
      const demo = await generateInteractiveDemoRecording();
      studioActions.loadCompletedRecording(demo, 'Sample Project');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyDemo(false);
    }
  };

  const handleImportVideoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const tempUrl = URL.createObjectURL(file);
      const vid = document.createElement('video');
      vid.src = tempUrl;
      await new Promise<void>((resolve, reject) => {
        vid.onloadedmetadata = () => resolve();
        vid.onerror = () => reject(new Error('Unsupported video file'));
      });
      const durMs = Math.max(500, Math.round((vid.duration || 5) * 1000));
      const w = vid.videoWidth || 1920;
      const h = vid.videoHeight || 1080;
      URL.revokeObjectURL(tempUrl);

      studioActions.loadCompletedRecording(
        {
          screenBlob: file,
          systemAudioBlob: null,
          webcamBlob: null,
          micBlob: null,
          telemetry: {
            durationMs: durMs,
            sourceWidth: w,
            sourceHeight: h,
            sourceBounds: { x: 0, y: 0, width: w, height: h, scaleFactor: 1 },
            captureFps: 60,
            osCursorBaked: true,
            mouseEvents: [
              {
                timeMs: 0,
                normX: 0.5,
                normY: 0.5,
                screenX: w / 2,
                screenY: h / 2,
                type: 'move',
                cursor: 'default',
              },
            ],
            keyChords: [],
            waveformPeaks: Array.from({ length: 120 }, (_, i) =>
              Number((0.2 + 0.35 * Math.abs(Math.sin(i * 0.25))).toFixed(2))
            ),
            hasSystemAudio: true,
            hasMicAudio: false,
            hasWebcam: false,
          },
        },
        file.name.replace(/\.[^.]+$/, '')
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to open video file.');
    }
  };

  const filteredSources = sources.filter((s) =>
    sourceFilter === 'all' ? true : s.kind === sourceFilter
  );

  return (
    <div className="h-full w-full flex flex-col bg-[#111113] text-[#F5F5F7] overflow-hidden relative">
      {/* Countdown Overlay */}
      {countdownNumber !== null && (
        <div className="absolute inset-0 z-50 bg-[#111113]/92 flex flex-col items-center justify-center gap-3">
          <div className="w-28 h-28 rounded-full border-2 border-[#FF453A] bg-[#1C1C20] flex items-center justify-center">
            <span className="font-mono-code text-5xl font-bold text-[#F5F5F7]">
              {countdownNumber}
            </span>
          </div>
          <p className="text-xs text-[#A1A1AA]">Starting capture…</p>
        </div>
      )}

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
              className="px-3.5 py-1 rounded-md bg-[#34343B] text-xs font-semibold text-[#F5F5F7] cursor-default"
            >
              Record
            </button>
            <button
              type="button"
              disabled={!hasExistingProject || Boolean(activeController)}
              onClick={() => studioActions.setView('editor')}
              className="px-3.5 py-1 rounded-md text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F7] disabled:opacity-35 cursor-pointer"
            >
              Editor
            </button>
            <button
              type="button"
              disabled={Boolean(activeController)}
              onClick={() => studioActions.setView('snapshot')}
              className="px-3.5 py-1 rounded-md text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F7] disabled:opacity-35 cursor-pointer"
            >
              Snapshots
            </button>
          </div>
        </nav>

        {/* Right Monochrome Actions */}
        <div className="flex items-center justify-end gap-2">
          {window.edsimz && (
            <button
              type="button"
              disabled={Boolean(activeController)}
              onClick={async () => {
                const res = await window.edsimz?.captureInteractiveRegion();
                if (res?.ok && res.dataUrl) {
                  studioActions.openSnapshotStudioWithImage(
                    res.dataUrl,
                    res.width || 1280,
                    res.height || 720,
                    res.sourceName || 'Screen Region'
                  );
                }
              }}
              title="Snip region across any connected display (Alt + Shift + C)"
              className="h-7 px-2.5 rounded-lg bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-xs font-medium text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Crop size={14} />
              <span>Snip Region</span>
            </button>
          )}

          <button
            type="button"
            disabled={busyDemo || Boolean(activeController)}
            onClick={handleLoadDemo}
            className="h-7 px-2.5 rounded-lg bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-xs font-medium text-[#D4D4D8] hover:text-white cursor-pointer disabled:opacity-40"
          >
            {busyDemo ? 'Loading Demo…' : 'Open Demo'}
          </button>

          <label className="h-7 px-2.5 rounded-lg bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-xs font-medium text-[#D4D4D8] hover:text-white flex items-center gap-1.5 cursor-pointer">
            <UploadSimple size={13} />
            <span>Open Video</span>
            <input
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              onChange={handleImportVideoFile}
              className="hidden"
            />
          </label>
        </div>
      </header>

      {/* Main Two-Column Recorder Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_356px] overflow-hidden">
        {/* Left: Display & Window Capture Picker */}
        <section className="p-6 overflow-y-auto flex flex-col gap-5">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h1 className="text-[18px] font-semibold text-[#F5F5F7] tracking-[-0.018em]">
                Choose a Display or Window
              </h1>
              <p className="text-xs text-[#A1A1AA] mt-0.5">
                Video is recorded without the system cursor so cursor motion, zooms, and audio
                tracks remain editable.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="p-0.5 rounded-lg bg-[#1C1C20] border border-[#2E2E34] flex items-center">
                {(['all', 'screen', 'window'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setSourceFilter(tab)}
                    className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                      sourceFilter === tab
                        ? 'bg-[#323238] text-[#F5F5F7]'
                        : 'text-[#A1A1AA] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {tab === 'all' ? 'All' : tab === 'screen' ? 'Displays' : 'Windows'}
                  </button>
                ))}
              </div>

              <button
                type="button"
                aria-label="Refresh capture sources"
                onClick={() => {
                  refreshSources();
                  refreshDevices();
                }}
                title="Refresh capture sources and audio devices"
                className="w-8 h-8 rounded-lg bg-[#1C1C20] hover:bg-[#26262C] border border-[#2E2E34] text-[#D4D4D8] flex items-center justify-center cursor-pointer"
              >
                <ArrowsClockwise size={15} className={loadingSources ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-[#2A1717] border border-[#FF453A]/40 text-xs text-[#FCA5A5]">
              {errorMsg}
            </div>
          )}

          {/* Source Thumbnail Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {filteredSources.map((src) => {
              const selected = src.id === selectedSourceId;
              return (
                <button
                  key={src.id}
                  type="button"
                  disabled={Boolean(activeController)}
                  onClick={() => setSelectedSourceId(src.id)}
                  className={`group text-left rounded-xl p-2.5 border cursor-pointer flex flex-col gap-2 ${
                    selected
                      ? 'bg-[#1D2430] border-[#0A84FF]'
                      : 'bg-[#18181B] border-[#2E2E34] hover:border-[#45454E] hover:bg-[#1D1D21]'
                  }`}
                >
                  <div className="aspect-video w-full rounded-lg bg-[#111113] overflow-hidden relative flex items-center justify-center border border-[#27272D]">
                    {src.thumbnailDataUrl ? (
                      <img
                        src={src.thumbnailDataUrl}
                        alt={src.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <VectorDisplayIllustration />
                    )}
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#18181B]/92 border border-[#34343C] text-[11px] font-medium text-[#E4E4E7]">
                      {src.kind === 'screen' ? 'Display' : 'Window'}
                    </span>
                    {src.physicalBounds && (
                      <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-[#18181B]/92 border border-[#34343C] font-mono-code text-[10px] text-[#D4D4D8]">
                        {src.physicalBounds.width}×{src.physicalBounds.height}
                      </span>
                    )}
                  </div>

                  <div className="px-0.5 flex items-center gap-2 min-w-0">
                    {src.appIconDataUrl ? (
                      <img src={src.appIconDataUrl} alt="" className="w-4 h-4 shrink-0" />
                    ) : src.kind === 'screen' ? (
                      <Desktop size={15} className="text-[#A1A1AA] shrink-0" />
                    ) : (
                      <AppWindow size={15} className="text-[#A1A1AA] shrink-0" />
                    )}
                    <span className="text-xs font-medium text-[#F5F5F7] truncate">{src.name}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right: Devices, Frame Rate & Recording Trigger */}
        <aside className="border-l border-[#2E2E34] bg-[#18181B] p-5 flex flex-col justify-between gap-5 overflow-y-auto">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold text-[#F5F5F7] tracking-[-0.01em]">
                Capture Settings
              </h2>
              <VectorCageDiagram />
            </div>

            {/* Camera Selector */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-[#D4D4D8] flex items-center gap-1.5">
                <VideoCamera size={14} className="text-[#A1A1AA]" />
                <span>Camera Overlay</span>
              </label>
              <select
                disabled={Boolean(activeController)}
                value={selectedCamId}
                onChange={(e) => setSelectedCamId(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#222226] border border-[#32323A] text-xs text-[#F5F5F7] outline-none"
              >
                <option value="none">Off</option>
                <option value="default">Default Camera</option>
                {cameras.map((cam, i) => (
                  <option key={cam.deviceId || i} value={cam.deviceId}>
                    {cam.label || `Camera ${i + 1}`}
                  </option>
                ))}
              </select>

              {selectedCamId !== 'none' && !activeController && (
                <div className="mt-1 aspect-video rounded-lg overflow-hidden bg-black border border-[#2E2E34] relative">
                  <video
                    ref={camPreviewRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-full h-full object-cover -scale-x-100"
                  />
                </div>
              )}
            </div>

            {/* Microphone Selector */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-[#D4D4D8] flex items-center gap-1.5">
                <Microphone size={14} className="text-[#A1A1AA]" />
                <span>Microphone</span>
              </label>
              <select
                disabled={Boolean(activeController)}
                value={selectedMicId}
                onChange={(e) => setSelectedMicId(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#222226] border border-[#32323A] text-xs text-[#F5F5F7] outline-none"
              >
                <option value="none">Off</option>
                <option value="default">Default Microphone</option>
                {mics.map((mic, i) => (
                  <option key={mic.deviceId || i} value={mic.deviceId}>
                    {mic.label || `Microphone ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>

            {/* System Audio Source Selector */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-[#D4D4D8] flex items-center gap-1.5">
                <SpeakerHigh size={14} className="text-[#A1A1AA]" />
                <span>System Audio Source</span>
              </label>
              <select
                disabled={Boolean(activeController)}
                value={selectedSysAudioId}
                onChange={(e) => setSelectedSysAudioId(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#222226] border border-[#32323A] text-xs text-[#F5F5F7] outline-none"
              >
                <option value="none">Off</option>
                <option value="default">
                  {(() => {
                    const def = systemAudioSources.find((s) => s.isDefault);
                    return def ? `Default Output (${def.name})` : 'Default System Output';
                  })()}
                </option>
                {systemAudioSources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.name}
                    {src.isDefault ? ' • Default' : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Grouped Options Card */}
            <div className="p-3.5 rounded-xl bg-[#222226] border border-[#2E2E34] flex flex-col gap-3">
              <label className="flex items-center justify-between text-xs text-[#E4E4E7] cursor-pointer">
                <span>3-Second Countdown</span>
                <input
                  type="checkbox"
                  disabled={Boolean(activeController)}
                  checked={useCountdown}
                  onChange={(e) => setUseCountdown(e.target.checked)}
                  className="accent-[#0A84FF] w-4 h-4"
                />
              </label>

              {window.edsimz && (
                <label className="flex items-center justify-between text-xs text-[#E4E4E7] cursor-pointer">
                  <span>Minimize During Capture</span>
                  <input
                    type="checkbox"
                    disabled={Boolean(activeController)}
                    checked={minimizeOnStart}
                    onChange={(e) => setMinimizeOnStart(e.target.checked)}
                    className="accent-[#0A84FF] w-4 h-4"
                  />
                </label>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-[#323238]">
                <span className="text-xs text-[#D4D4D8]">Frame Rate</span>
                <div className="flex items-center p-0.5 rounded-lg bg-[#18181B] border border-[#2E2E34]">
                  {([60, 30] as const).map((fps) => (
                    <button
                      key={fps}
                      type="button"
                      disabled={Boolean(activeController)}
                      onClick={() => setTargetFps(fps)}
                      className={`px-2.5 py-1 rounded-md text-xs font-mono-code font-medium cursor-pointer ${
                        targetFps === fps
                          ? 'bg-[#323238] text-[#F5F5F7]'
                          : 'text-[#A1A1AA] hover:text-[#F5F5F7]'
                      }`}
                    >
                      {fps} fps
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Flat Recording Trigger */}
          <div className="pt-4 border-t border-[#2E2E34] flex flex-col gap-2.5">
            {!activeController ? (
              <>
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <button
                    type="button"
                    onClick={handleStartClick}
                    disabled={countdownNumber !== null}
                    className="h-11 rounded-xl bg-[#FF453A] hover:bg-[#FF564C] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-white" />
                    <span>Start Recording</span>
                  </button>

                  <button
                    type="button"
                    title="Take Screenshot of Selected Surface"
                    onClick={async () => {
                      const chosen =
                        sources.find((s) => s.id === selectedSourceId) || sources[0];
                      if (window.edsimz && chosen) {
                        const res = await window.edsimz.captureSourceScreenshot({
                          sourceId: chosen.id,
                          hideWindow: true,
                        });
                        if (res.ok && res.dataUrl) {
                          studioActions.openSnapshotStudioWithImage(
                            res.dataUrl,
                            res.width || 1920,
                            res.height || 1080,
                            chosen.name
                          );
                          return;
                        }
                      }
                      studioActions.setView('snapshot');
                    }}
                    className="h-11 px-3.5 rounded-xl bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-[#F5F5F7] font-medium text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Camera size={16} />
                    <span>Screenshot</span>
                  </button>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#71717A] font-mono-code px-0.5">
                  <span>Stop: Alt+Shift+S</span>
                  <span>Snip: Alt+Shift+C</span>
                </div>
              </>
            ) : (
              <div className="p-3.5 rounded-xl bg-[#222226] border border-[#36363E] flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${
                        isPaused ? 'bg-[#A1A1AA]' : 'bg-[#FF453A]'
                      }`}
                    />
                    <span className="text-xs font-medium text-[#E4E4E7]">
                      {isPaused ? 'Paused' : 'Recording'}
                    </span>
                  </div>
                  <span className="font-mono-code text-base font-semibold text-[#F5F5F7]">
                    {formatTimecode(elapsedMs)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleTogglePause}
                    className="h-10 rounded-lg bg-[#2E2E34] hover:bg-[#383840] text-[#F5F5F7] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {isPaused ? <Play weight="fill" size={14} /> : <Pause weight="fill" size={14} />}
                    <span>{isPaused ? 'Resume' : 'Pause'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleStopRecording}
                    className="h-10 rounded-lg bg-[#FF453A] hover:bg-[#FF564C] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Stop weight="fill" size={14} />
                    <span>Finish</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
