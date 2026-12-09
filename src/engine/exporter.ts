import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { ArrayBufferTarget as Mp4BufferTarget, Muxer as Mp4Muxer } from 'mp4-muxer';
import { ArrayBufferTarget as WebmBufferTarget, Muxer as WebmMuxer } from 'webm-muxer';
import type {
  AudioTrackClip,
  ExportOptions,
  ExportProgress,
  RecordingTelemetryBundle,
  StudioStyleSettings,
  TextOverlaySegment,
  TrimClipSegment,
  ZoomSegment,
} from '../shared/types';
import { buildCameraViewTrack } from './cameraCage';
import { computeOutputDimensions, renderStudioFrame } from './compositor';
import { buildSmoothedCursorTrack } from './spring';
import { getTotalOutputDurationMs, mapOutputTimeToSource } from './timelineMath';

function pickH264LevelHex(width: number, height: number, fps: number): string {
  const mbW = Math.ceil(width / 16);
  const mbH = Math.ceil(height / 16);
  const mbPerFrame = mbW * mbH;
  const mbPerSec = mbPerFrame * fps;

  const levels: Array<[number, number, number]> = [
    [30, 40_500, 1_620],
    [31, 108_000, 3_600],
    [32, 216_000, 5_120],
    [40, 245_760, 8_192],
    [42, 522_240, 8_704],
    [50, 589_824, 22_080],
    [51, 983_040, 36_864],
    [52, 2_073_600, 36_864],
  ];

  for (const [idc, maxMbSec, maxMbFrame] of levels) {
    if (mbPerSec <= maxMbSec && mbPerFrame <= maxMbFrame) {
      return idc.toString(16).padStart(2, '0');
    }
  }
  return (52).toString(16);
}

function computeTargetBitrate(
  width: number,
  height: number,
  fps: number,
  quality: ExportOptions['quality']
): number {
  const pixelsPerSec = width * height * fps;
  const bpp = quality === 'ultra' ? 0.16 : quality === 'high' ? 0.11 : 0.07;
  return Math.round(pixelsPerSec * bpp);
}

/**
 * Zero-clamp macrotask yield via MessageChannel (avoids Chromium's 4ms-15.6ms setTimeout throttling!).
 */
function yieldImmediate(): Promise<void> {
  if (typeof MessageChannel !== 'undefined') {
    return new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => resolve();
      ch.port2.postMessage(null);
    });
  }
  return new Promise((r) => setTimeout(r, 0));
}

/**
 * Event-driven hardware VideoEncoder backpressure (wakes in <0.05ms on `dequeue` vs 15ms timer sleep).
 */
function waitForEncoderSlot(encoder: VideoEncoder, maxQueue = 16): Promise<void> {
  if (encoder.encodeQueueSize <= maxQueue) return Promise.resolve();
  return new Promise((resolve) => {
    const check = () => {
      if (encoder.encodeQueueSize <= maxQueue || encoder.state !== 'configured') {
        encoder.removeEventListener('dequeue', check);
        resolve();
      }
    };
    encoder.addEventListener('dequeue', check);
    setTimeout(() => {
      encoder.removeEventListener('dequeue', check);
      resolve();
    }, 80);
  });
}

async function loadOptionalImage(dataUrl?: string | null): Promise<HTMLImageElement | null> {
  if (!dataUrl) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/**
 * Decodes & mixes ALL multi-track timeline audio clips (linked System Audio, linked Mic Audio,
 * detached audio clips, and custom imported Music / Voiceover / SFX tracks) with per-track
 * volume (0..200%), mute, solo, fade-in, fade-out, and variable clip speed into stereo 48kHz PCM.
 */
async function renderMultiTrackAudioMix(
  audioTracks: AudioTrackClip[],
  fallbackScreenBlob: Blob | null,
  trimClips: TrimClipSegment[],
  settings: StudioStyleSettings,
  outputDurationMs: number
): Promise<AudioBuffer | null> {
  const anySolo = audioTracks.some((t) => t.solo && !t.muted);
  const activeTracks = audioTracks.filter((t) => {
    if (t.muted || t.volume <= 0.001) return false;
    if (anySolo && !t.solo) return false;
    return Boolean(t.audioBlob && t.audioBlob.size > 0);
  });

  // Legacy fallback if no explicit audioTracks were populated yet
  const useFallbackScreenAudio =
    audioTracks.length === 0 &&
    Boolean(fallbackScreenBlob && fallbackScreenBlob.size > 0 && settings.systemAudioVolume > 0.001);

  if (activeTracks.length === 0 && !useFallbackScreenAudio) {
    return null;
  }

  const sampleRate = 48_000;
  const decodeCtx = new AudioContext({ sampleRate });
  const decodeBlob = async (blob: Blob | null): Promise<AudioBuffer | null> => {
    if (!blob || blob.size === 0) return null;
    try {
      const ab = await blob.arrayBuffer();
      return await decodeCtx.decodeAudioData(ab.slice(0));
    } catch {
      return null;
    }
  };

  const decodedEntries: Array<{ track: AudioTrackClip; buffer: AudioBuffer }> = [];
  for (const track of activeTracks) {
    const buf = await decodeBlob(track.audioBlob);
    if (buf) {
      decodedEntries.push({ track, buffer: buf });
    }
  }

  let fallbackSysBuf: AudioBuffer | null = null;
  if (useFallbackScreenAudio) {
    fallbackSysBuf = await decodeBlob(fallbackScreenBlob);
  }

  await decodeCtx.close().catch(() => {});

  if (decodedEntries.length === 0 && !fallbackSysBuf) {
    return null;
  }

  const outDurSec = Math.max(0.05, outputDurationMs / 1000);
  const totalSamples = Math.max(1, Math.ceil(outDurSec * sampleRate));
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate);

  const applyGainEnvelope = (
    gainNode: GainNode,
    peakGain: number,
    startSec: number,
    playDurSec: number,
    fadeInMs: number,
    fadeOutMs: number
  ) => {
    const fiSec = Math.min(playDurSec * 0.48, Math.max(0, fadeInMs / 1000));
    const foSec = Math.min(playDurSec * 0.48, Math.max(0, fadeOutMs / 1000));

    if (fiSec <= 0.005 && foSec <= 0.005) {
      gainNode.gain.setValueAtTime(peakGain, startSec);
      return;
    }

    if (fiSec > 0.005) {
      gainNode.gain.setValueAtTime(0.0001, startSec);
      gainNode.gain.linearRampToValueAtTime(peakGain, startSec + fiSec);
    } else {
      gainNode.gain.setValueAtTime(peakGain, startSec);
    }

    if (foSec > 0.005) {
      const fadeStart = Math.max(startSec + fiSec, startSec + playDurSec - foSec);
      gainNode.gain.setValueAtTime(peakGain, fadeStart);
      gainNode.gain.linearRampToValueAtTime(0.0001, startSec + playDurSec);
    }
  };

  for (const { track, buffer } of decodedEntries) {
    if (track.linkedToVideoClips) {
      let outCursorSec = 0;
      for (let idx = 0; idx < trimClips.length; idx++) {
        const clip = trimClips[idx];
        const speed = Math.max(0.25, clip.speed);
        const clipOutDurSec = Math.max(0.01, (clip.sourceEndMs - clip.sourceStartMs) / 1000) / speed;

        if (!clip.muted && buffer.duration > 0.01) {
          const srcOffsetSec = Math.min(Math.max(0, buffer.duration - 0.01), clip.sourceStartMs / 1000);
          const srcDurSec = Math.max(
            0.01,
            Math.min(buffer.duration - srcOffsetSec, (clip.sourceEndMs - clip.sourceStartMs) / 1000)
          );
          const actualPlayDurSec = srcDurSec / speed;

          const srcNode = offline.createBufferSource();
          srcNode.buffer = buffer;
          srcNode.playbackRate.value = speed;

          const gainNode = offline.createGain();
          const fi = idx === 0 ? track.fadeInMs : 12;
          const fo = idx === trimClips.length - 1 ? track.fadeOutMs : 12;
          applyGainEnvelope(gainNode, track.volume, outCursorSec, actualPlayDurSec, fi, fo);

          srcNode.connect(gainNode);
          gainNode.connect(offline.destination);
          srcNode.start(outCursorSec, srcOffsetSec, srcDurSec);
        }

        outCursorSec += clipOutDurSec;
      }
    } else {
      // Independent freely-positioned timeline audio clip (music, voiceover, SFX, or detached track)
      const timelineStartSec = Math.max(0, track.timelineStartMs / 1000);
      if (timelineStartSec >= outDurSec) continue;

      const srcStartSec = Math.min(
        Math.max(0, buffer.duration - 0.01),
        Math.max(0, track.sourceStartMs / 1000)
      );
      const requestedDurSec = Math.max(
        0.02,
        (track.sourceEndMs - track.sourceStartMs) / 1000
      );
      const maxAvailDurSec = Math.min(
        buffer.duration - srcStartSec,
        outDurSec - timelineStartSec,
        requestedDurSec
      );
      if (maxAvailDurSec <= 0.01) continue;

      const srcNode = offline.createBufferSource();
      srcNode.buffer = buffer;

      const gainNode = offline.createGain();
      applyGainEnvelope(
        gainNode,
        track.volume,
        timelineStartSec,
        maxAvailDurSec,
        track.fadeInMs,
        track.fadeOutMs
      );

      srcNode.connect(gainNode);
      gainNode.connect(offline.destination);
      srcNode.start(timelineStartSec, srcStartSec, maxAvailDurSec);
    }
  }

  if (fallbackSysBuf) {
    let outCursorSec = 0;
    for (const clip of trimClips) {
      const speed = Math.max(0.25, clip.speed);
      const clipOutDurSec = Math.max(0.01, (clip.sourceEndMs - clip.sourceStartMs) / 1000) / speed;
      if (!clip.muted) {
        const srcOffsetSec = Math.min(
          Math.max(0, fallbackSysBuf.duration - 0.01),
          clip.sourceStartMs / 1000
        );
        const srcDurSec = Math.max(
          0.01,
          Math.min(
            fallbackSysBuf.duration - srcOffsetSec,
            (clip.sourceEndMs - clip.sourceStartMs) / 1000
          )
        );
        const srcNode = offline.createBufferSource();
        srcNode.buffer = fallbackSysBuf;
        srcNode.playbackRate.value = speed;
        const gainNode = offline.createGain();
        gainNode.gain.value = settings.systemAudioVolume;
        srcNode.connect(gainNode);
        gainNode.connect(offline.destination);
        srcNode.start(outCursorSec, srcOffsetSec, srcDurSec);
      }
      outCursorSec += clipOutDurSec;
    }
  }

  try {
    return await offline.startRendering();
  } catch {
    return null;
  }
}

interface PlannedOutputFrame {
  frameIdx: number;
  outTimeMs: number;
  sourceTimeMs: number;
  sourceTimeSec: number;
  clipIndex: number;
}

export interface StudioExportJobParams {
  projectName: string;
  screenVideoUrl: string;
  screenBlob: Blob | null;
  webcamVideoUrl: string | null;
  webcamBlob?: Blob | null;
  micBlob: Blob | null;
  audioTracks?: AudioTrackClip[];
  wallpaperImageUrl: string | null;
  telemetry: RecordingTelemetryBundle;
  settings: StudioStyleSettings;
  zoomSegments: ZoomSegment[];
  trimClips: TrimClipSegment[];
  textOverlays?: TextOverlaySegment[];
  options: ExportOptions;
  signal?: AbortSignal;
  onProgress: (progress: ExportProgress) => void;
}

export async function runDeterministicStudioExport(
  params: StudioExportJobParams
): Promise<{ savedPath?: string; downloaded?: boolean; canceled?: boolean }> {
  const {
    projectName,
    screenVideoUrl,
    screenBlob,
    webcamBlob,
    audioTracks = [],
    wallpaperImageUrl,
    telemetry,
    settings,
    zoomSegments,
    trimClips,
    textOverlays = [],
    options,
    signal,
    onProgress,
  } = params;

  onProgress({
    phase: 'preparing',
    renderedFrames: 0,
    totalFrames: 1,
    percent: 2,
    etaSeconds: 0,
  });

  const { width: outW, height: outH } = computeOutputDimensions(
    settings.aspectRatio,
    options.resolution,
    telemetry.sourceWidth,
    telemetry.sourceHeight,
    settings.crop
  );

  const outputDurationMs = Math.max(200, getTotalOutputDurationMs(trimClips));
  const fps = options.fps;
  const totalFrames = Math.max(1, Math.ceil((outputDurationMs / 1000) * fps));
  const frameDurationUs = Math.round(1_000_000 / fps);

  // High-precision 120Hz pre-baked physics tracks so even 2x-3x speed clips have sub-frame smoothness
  const cursorTrack = buildSmoothedCursorTrack(
    telemetry.mouseEvents,
    telemetry.durationMs,
    settings.cursorSmoothing,
    1000 / 120
  );
  const cameraTrack = buildCameraViewTrack(
    zoomSegments,
    cursorTrack,
    telemetry.durationMs,
    settings.applyZooms,
    1000 / 120
  );

  // Ensure we have a Blob for mediabunny demuxing (fetch object URL if only URL was passed)
  const resolvedScreenBlob: Blob =
    screenBlob ?? (await (await fetch(screenVideoUrl)).blob());

  const [wallpaperImg, mixedAudio] = await Promise.all([
    loadOptionalImage(settings.background.customImageDataUrl || wallpaperImageUrl),
    renderMultiTrackAudioMix(
      audioTracks,
      resolvedScreenBlob,
      trimClips,
      settings,
      outputDurationMs
    ),
  ]);

  // Configure AudioEncoder if mixedAudio exists
  let audioCodecChoice: { muxerCodec: 'aac' | 'opus' | 'A_OPUS'; webCodec: string } | null = null;
  if (mixedAudio && typeof AudioEncoder !== 'undefined') {
    const candidates: Array<{ muxerCodec: 'aac' | 'opus' | 'A_OPUS'; webCodec: string }> =
      options.format === 'mp4'
        ? [
            { muxerCodec: 'aac', webCodec: 'mp4a.40.2' },
            { muxerCodec: 'opus', webCodec: 'opus' },
          ]
        : [{ muxerCodec: 'A_OPUS', webCodec: 'opus' }];

    for (const c of candidates) {
      try {
        const sup = await AudioEncoder.isConfigSupported({
          codec: c.webCodec,
          sampleRate: mixedAudio.sampleRate,
          numberOfChannels: mixedAudio.numberOfChannels,
          bitrate: 192_000,
        });
        if (sup.supported) {
          audioCodecChoice = c;
          break;
        }
      } catch {}
    }
  }

  // Configure Hardware-first VideoEncoder
  const bitrate = computeTargetBitrate(outW, outH, fps, options.quality);
  const levelHex = pickH264LevelHex(outW, outH, fps);
  const videoCodecCandidates =
    options.format === 'mp4'
      ? [`avc1.6400${levelHex}`, `avc1.4d00${levelHex}`, `avc1.4200${levelHex}`]
      : ['vp09.00.10.08', 'vp8'];

  let selectedVideoConfig: VideoEncoderConfig | null = null;
  for (const codec of videoCodecCandidates) {
    for (const hw of ['prefer-hardware', 'prefer-software'] as const) {
      const cfg: VideoEncoderConfig = {
        codec,
        width: outW,
        height: outH,
        bitrate,
        framerate: fps,
        hardwareAcceleration: hw,
      };
      try {
        const res = await VideoEncoder.isConfigSupported(cfg);
        if (res.supported) {
          selectedVideoConfig = cfg;
          break;
        }
      } catch {}
    }
    if (selectedVideoConfig) break;
  }

  if (!selectedVideoConfig) {
    throw new Error(
      `No WebCodecs VideoEncoder configuration supported for ${options.format.toUpperCase()} at ${outW}×${outH} @ ${fps}fps.`
    );
  }

  const isMp4 = options.format === 'mp4';
  const mp4Target = isMp4 ? new Mp4BufferTarget() : null;
  const webmTarget = !isMp4 ? new WebmBufferTarget() : null;

  const mp4Muxer = isMp4
    ? new Mp4Muxer({
        target: mp4Target!,
        video: {
          codec: 'avc',
          width: outW,
          height: outH,
          frameRate: fps,
        },
        ...(audioCodecChoice && mixedAudio
          ? {
              audio: {
                codec: audioCodecChoice.muxerCodec as 'aac' | 'opus',
                numberOfChannels: mixedAudio.numberOfChannels,
                sampleRate: mixedAudio.sampleRate,
              },
            }
          : {}),
        fastStart: 'in-memory',
      })
    : null;

  const webmMuxer = !isMp4
    ? new WebmMuxer({
        target: webmTarget!,
        video: {
          codec: selectedVideoConfig.codec.startsWith('vp09') ? 'V_VP9' : 'V_VP8',
          width: outW,
          height: outH,
          frameRate: fps,
        },
        ...(audioCodecChoice && mixedAudio
          ? {
              audio: {
                codec: 'A_OPUS',
                numberOfChannels: mixedAudio.numberOfChannels,
                sampleRate: mixedAudio.sampleRate,
              },
            }
          : {}),
      })
    : null;

  let encoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (mp4Muxer) mp4Muxer.addVideoChunk(chunk, meta);
      else if (webmMuxer) webmMuxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  videoEncoder.configure(selectedVideoConfig);

  const renderCanvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(outW, outH)
      : Object.assign(document.createElement('canvas'), { width: outW, height: outH });
  const ctx = renderCanvas.getContext('2d', { alpha: false }) as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D;

  // Group output frames into per-clip monotonic batches so mediabunny CanvasSink
  // decodes every compressed video packet AT MOST ONCE on the GPU hardware VideoDecoder!
  const clipBatches: PlannedOutputFrame[][] = [];
  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
    const outTimeMs = (frameIdx / fps) * 1000;
    const mapped = mapOutputTimeToSource(outTimeMs, trimClips);
    const plan: PlannedOutputFrame = {
      frameIdx,
      outTimeMs,
      sourceTimeMs: mapped.sourceTimeMs,
      sourceTimeSec: Math.max(0, mapped.sourceTimeMs / 1000),
      clipIndex: mapped.clipIndex,
    };
    const lastBatch = clipBatches[clipBatches.length - 1];
    if (
      lastBatch &&
      lastBatch[0].clipIndex === plan.clipIndex &&
      plan.sourceTimeSec >= lastBatch[lastBatch.length - 1].sourceTimeSec
    ) {
      lastBatch.push(plan);
    } else {
      clipBatches.push([plan]);
    }
  }

  const screenInput = new Input({
    source: new BlobSource(resolvedScreenBlob),
    formats: ALL_FORMATS,
  });
  const webcamInput =
    webcamBlob && webcamBlob.size > 0 && settings.webcam.enabled
      ? new Input({ source: new BlobSource(webcamBlob as Blob), formats: ALL_FORMATS })
      : null;

  try {
    const screenVideoTrack = await screenInput.getPrimaryVideoTrack();
    if (!screenVideoTrack) {
      throw new Error('Recorded video contains no decodable video stream.');
    }

    const screenFirstTs = await screenVideoTrack.getFirstTimestamp().catch(() => 0);
    const screenSink = new CanvasSink(screenVideoTrack, {
      poolSize: 2,
      decoderOptions: {
        hardwareAcceleration: 'prefer-hardware',
      },
    });

    const intrinsicW = screenVideoTrack.displayWidth || telemetry.sourceWidth;
    const intrinsicH = screenVideoTrack.displayHeight || telemetry.sourceHeight;

    let webcamSink: CanvasSink | null = null;
    let webcamW = 0;
    let webcamH = 0;
    if (webcamInput) {
      const wcTrack = await webcamInput.getPrimaryVideoTrack().catch(() => null);
      if (wcTrack) {
        webcamW = wcTrack.displayWidth || 640;
        webcamH = wcTrack.displayHeight || 360;
        webcamSink = new CanvasSink(wcTrack, {
          poolSize: 2,
          decoderOptions: { hardwareAcceleration: 'prefer-hardware' },
        });
      }
    }

    const startBenchMs = performance.now();
    let lastValidScreenCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
    let lastValidWebcamCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;

    for (const batch of clipBatches) {
      const timestampsSec = batch.map((f) => Math.max(screenFirstTs, f.sourceTimeSec));
      const screenIter = screenSink.canvasesAtTimestamps(timestampsSec)[Symbol.asyncIterator]();
      const webcamIter = webcamSink
        ? webcamSink.canvasesAtTimestamps(timestampsSec)[Symbol.asyncIterator]()
        : null;

      for (let i = 0; i < batch.length; i++) {
        if (signal?.aborted) {
          throw new Error('Export canceled');
        }
        if (encoderError) {
          throw encoderError;
        }

        const plan = batch[i];
        const [screenStep, webcamStep] = await Promise.all([
          screenIter.next(),
          webcamIter ? webcamIter.next() : Promise.resolve(null),
        ]);

        const screenFrameCanvas = screenStep.value?.canvas || lastValidScreenCanvas;
        if (screenStep.value?.canvas) {
          lastValidScreenCanvas = screenStep.value.canvas;
        }

        const webcamFrameCanvas = webcamStep?.value?.canvas || lastValidWebcamCanvas;
        if (webcamStep?.value?.canvas) {
          lastValidWebcamCanvas = webcamStep.value.canvas;
        }

        const camera = cameraTrack.viewAt(plan.sourceTimeMs);
        const cursor = cursorTrack.sampleAt(plan.sourceTimeMs);

        renderStudioFrame({
          ctx,
          outW,
          outH,
          videoSource: (screenFrameCanvas as CanvasImageSource | null) ?? null,
          sourceWidth: intrinsicW,
          sourceHeight: intrinsicH,
          webcamSource: (webcamFrameCanvas as CanvasImageSource | null) ?? null,
          webcamWidth: webcamW,
          webcamHeight: webcamH,
          wallpaperImage: wallpaperImg,
          settings,
          camera,
          cursor,
          clicks: cursorTrack.clicks,
          keyChords: telemetry.keyChords,
          sourceTimeMs: plan.sourceTimeMs,
          outputTimeMs: plan.outTimeMs,
          textOverlays,
        });

        await waitForEncoderSlot(videoEncoder, 16);

        const timestampUs = Math.round(plan.frameIdx * frameDurationUs);
        const vf = new VideoFrame(renderCanvas as CanvasImageSource, {
          timestamp: timestampUs,
          duration: frameDurationUs,
        });

        videoEncoder.encode(vf, { keyFrame: plan.frameIdx % (fps * 2) === 0 });
        vf.close();

        const done = plan.frameIdx + 1;
        if (done % 24 === 0 || done === totalFrames) {
          const elapsedSec = (performance.now() - startBenchMs) / 1000;
          const fpsRate = done / Math.max(0.02, elapsedSec);
          const etaSeconds = Math.max(0, Math.round((totalFrames - done) / Math.max(1, fpsRate)));
          onProgress({
            phase: 'rendering',
            renderedFrames: done,
            totalFrames,
            percent: Math.min(92, Math.round((done / totalFrames) * 90) + 2),
            etaSeconds,
            fpsSpeed: Math.round(fpsRate),
          });
          await yieldImmediate();
        }
      }

      await screenIter.return?.();
      await webcamIter?.return?.();
    }
  } finally {
    screenInput.dispose();
    webcamInput?.dispose();
    if (signal?.aborted && videoEncoder.state !== 'closed') {
      try {
        videoEncoder.close();
      } catch {}
    }
  }

  // Encode mixed multi-track audio
  if (audioCodecChoice && mixedAudio) {
    onProgress({
      phase: 'encoding-audio',
      renderedFrames: totalFrames,
      totalFrames,
      percent: 94,
      etaSeconds: 1,
    });

    const audioEncoder = new AudioEncoder({
      output: (chunk, meta) => {
        if (mp4Muxer) mp4Muxer.addAudioChunk(chunk, meta);
        else if (webmMuxer) webmMuxer.addAudioChunk(chunk, meta);
      },
      error: (err) => {
        console.warn('AudioEncoder warning:', err);
      },
    });

    audioEncoder.configure({
      codec: audioCodecChoice.webCodec,
      sampleRate: mixedAudio.sampleRate,
      numberOfChannels: mixedAudio.numberOfChannels,
      bitrate: 192_000,
    });

    const chCount = mixedAudio.numberOfChannels;
    const totalSamples = mixedAudio.length;
    const chunkFrames = 4096;
    const channels: Float32Array[] = [];
    for (let c = 0; c < chCount; c++) {
      channels.push(mixedAudio.getChannelData(c));
    }

    for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
      const len = Math.min(chunkFrames, totalSamples - offset);
      const planar = new Float32Array(len * chCount);
      for (let c = 0; c < chCount; c++) {
        planar.set(channels[c].subarray(offset, offset + len), c * len);
      }
      const ad = new AudioData({
        format: 'f32-planar',
        sampleRate: mixedAudio.sampleRate,
        numberOfFrames: len,
        numberOfChannels: chCount,
        timestamp: Math.round((offset / mixedAudio.sampleRate) * 1_000_000),
        data: planar,
      });
      audioEncoder.encode(ad);
      ad.close();
    }

    await audioEncoder.flush();
    audioEncoder.close();
  }

  onProgress({
    phase: 'finalizing',
    renderedFrames: totalFrames,
    totalFrames,
    percent: 97,
    etaSeconds: 0,
  });

  await videoEncoder.flush();
  videoEncoder.close();

  mp4Muxer?.finalize();
  webmMuxer?.finalize();

  const finalBuffer = isMp4 ? mp4Target!.buffer : webmTarget!.buffer;
  const bytes = new Uint8Array(finalBuffer);
  const safeSlug =
    projectName.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'EdSimz-Recording';
  const suggestedName = `${safeSlug}-${options.resolution}-${fps}fps.${options.format}`;

  if (window.edsimz) {
    const saveRes = await window.edsimz.saveBufferToDisk({
      suggestedName,
      format: options.format,
      bytes,
    });

    if (saveRes.canceled) {
      return { canceled: true };
    }

    onProgress({
      phase: 'done',
      renderedFrames: totalFrames,
      totalFrames,
      percent: 100,
      etaSeconds: 0,
      outputPath: saveRes.filePath,
    });
    return { savedPath: saveRes.filePath };
  }

  const mime = isMp4 ? 'video/mp4' : 'video/webm';
  const blob = new Blob([bytes], { type: mime });
  const dlUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = dlUrl;
  a.download = suggestedName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(dlUrl), 10_000);

  onProgress({
    phase: 'done',
    renderedFrames: totalFrames,
    totalFrames,
    percent: 100,
    etaSeconds: 0,
    outputPath: suggestedName,
  });
  return { downloaded: true };
}
