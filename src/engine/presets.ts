import type { BackgroundConfig, StudioStyleSettings } from '../shared/types';

export interface CuratedBackgroundPreset {
  id: string;
  name: string;
  config: BackgroundConfig;
}

/**
 * Flat, architectural Apple-inspired studio backdrops (zero AI-slop gradients by default;
 * solid calibrated studio pigments for clean high-contrast framing).
 */
export const CURATED_BACKGROUNDS: CuratedBackgroundPreset[] = [
  {
    id: 'apple-graphite',
    name: 'Graphite Studio',
    config: {
      type: 'solid',
      presetId: 'apple-graphite',
      colors: ['#1C1C1E'],
      angleDeg: 0,
      wallpaperBlur: 0,
      grainOpacity: 0,
    },
  },
  {
    id: 'midnight-ink',
    name: 'Midnight Slate',
    config: {
      type: 'solid',
      presetId: 'midnight-ink',
      colors: ['#131924'],
      angleDeg: 0,
      wallpaperBlur: 0,
      grainOpacity: 0,
    },
  },
  {
    id: 'studio-paper',
    name: 'Gallery Paper',
    config: {
      type: 'solid',
      presetId: 'studio-paper',
      colors: ['#ECEAE4'],
      angleDeg: 0,
      wallpaperBlur: 0,
      grainOpacity: 0,
    },
  },
  {
    id: 'silver-mist',
    name: 'Silver Aluminum',
    config: {
      type: 'solid',
      presetId: 'silver-mist',
      colors: ['#D4D6DC'],
      angleDeg: 0,
      wallpaperBlur: 0,
      grainOpacity: 0,
    },
  },
  {
    id: 'deep-cobalt',
    name: 'System Cobalt',
    config: {
      type: 'solid',
      presetId: 'deep-cobalt',
      colors: ['#152542'],
      angleDeg: 0,
      wallpaperBlur: 0,
      grainOpacity: 0,
    },
  },
  {
    id: 'alpine-pine',
    name: 'Alpine Green',
    config: {
      type: 'solid',
      presetId: 'alpine-pine',
      colors: ['#15261E'],
      angleDeg: 0,
      wallpaperBlur: 0,
      grainOpacity: 0,
    },
  },
  {
    id: 'warm-stone',
    name: 'Warm Stone',
    config: {
      type: 'solid',
      presetId: 'warm-stone',
      colors: ['#272422'],
      angleDeg: 0,
      wallpaperBlur: 0,
      grainOpacity: 0,
    },
  },
  {
    id: 'nordic-teal',
    name: 'Pacific Teal',
    config: {
      type: 'solid',
      presetId: 'nordic-teal',
      colors: ['#12272D'],
      angleDeg: 0,
      wallpaperBlur: 0,
      grainOpacity: 0,
    },
  },
  {
    id: 'plum-slate',
    name: 'Muted Aubergine',
    config: {
      type: 'solid',
      presetId: 'plum-slate',
      colors: ['#241A29'],
      angleDeg: 0,
      wallpaperBlur: 0,
      grainOpacity: 0,
    },
  },
  {
    id: 'sandstone-light',
    name: 'Warm Sand',
    config: {
      type: 'solid',
      presetId: 'sandstone-light',
      colors: ['#DFD8CC'],
      angleDeg: 0,
      wallpaperBlur: 0,
      grainOpacity: 0,
    },
  },
  {
    id: 'pitch-black',
    name: 'True Black',
    config: {
      type: 'solid',
      presetId: 'pitch-black',
      colors: ['#0A0A0C'],
      angleDeg: 0,
      wallpaperBlur: 0,
      grainOpacity: 0,
    },
  },
  {
    id: 'sky-chalk',
    name: 'Studio Chalk',
    config: {
      type: 'solid',
      presetId: 'sky-chalk',
      colors: ['#E2E8F0'],
      angleDeg: 0,
      wallpaperBlur: 0,
      grainOpacity: 0,
    },
  },
];

export const DEFAULT_STUDIO_SETTINGS: StudioStyleSettings = {
  aspectRatio: '16:9',
  background: CURATED_BACKGROUNDS[1].config,
  padding: 0.075,
  cornerRadius: 16,
  shadowIntensity: 0.55,
  insetBorderOpacity: 0.18,
  windowFrame: 'macos-dark',
  windowTitle: 'EdSimz Recorder',

  showCustomCursor: true,
  osCursorBakedInVideo: false,
  cursorSkin: 'studio-dark',
  cursorSize: 1.45,
  cursorSmoothing: 'smooth',
  cursorSway: true,
  cursorShadow: true,
  hideIdleCursor: false,
  motionBlur: 0.3,
  clickRipple: true,
  clickRippleColor: '#0A84FF',
  clickRingSize: 1.0,
  clickSound: false,

  showKeystrokes: true,

  applyZooms: true,
  defaultZoomDepth: 'moderate',

  webcam: {
    enabled: true,
    shape: 'squircle',
    corner: 'bottom-right',
    size: 0.22,
    margin: 0.035,
    mirror: true,
    borderColor: '#FFFFFF',
    borderWidth: 2,
    shadow: true,
    duckOnZoom: true,
  },

  systemAudioVolume: 1.0,
  micAudioVolume: 1.0,
};
