import type { BackgroundConfig, StudioStyleSettings } from '../shared/types';

export interface CuratedBackgroundPreset {
  id: string;
  name: string;
  category: 'gradient' | 'solid';
  config: BackgroundConfig;
}

/**
 * Converts a BackgroundConfig into a live CSS preview string for swatch buttons.
 */
export function backgroundConfigToCss(bg: BackgroundConfig): string {
  if (bg.type === 'solid') {
    return bg.colors[0] || '#18181B';
  }
  if (bg.type === 'mesh') {
    const c0 = bg.colors[0] || '#0D101B';
    const c1 = bg.colors[1] || '#4F46E5';
    const c2 = bg.colors[2] || '#EC4899';
    const c3 = bg.colors[3] || '#0EA5E9';
    return `radial-gradient(circle at 18% 20%, ${c1}cc 0%, transparent 62%), radial-gradient(circle at 84% 78%, ${c2}b8 0%, transparent 60%), radial-gradient(circle at 80% 18%, ${c3}bd 0%, transparent 56%), ${c0}`;
  }
  const cols = bg.colors.length >= 2 ? bg.colors : [bg.colors[0] || '#1E293B', '#3B82F6'];
  return `linear-gradient(${bg.angleDeg ?? 135}deg, ${cols.join(', ')})`;
}

/**
 * Rich Studio Gradient, Mesh & Solid Backdrops for framing recorded videos and screenshots.
 * (While the EdSimz Recorder desktop chrome remains crisp flat Apple-HIG, video stages and
 * code/screenshot snapshots get full rich gradients, mesh lighting, and clean solids!)
 */
export const CURATED_BACKGROUNDS: CuratedBackgroundPreset[] = [
  {
    id: 'aurora-mesh',
    name: 'Aurora Studio Mesh',
    category: 'gradient',
    config: {
      type: 'mesh',
      presetId: 'aurora-mesh',
      colors: ['#0B1020', '#2563EB', '#14B8A6', '#7C3AED'],
      angleDeg: 135,
      wallpaperBlur: 0,
      grainOpacity: 0.03,
    },
  },
  {
    id: 'sonoma-sunset',
    name: 'Sonoma Sunset',
    category: 'gradient',
    config: {
      type: 'gradient',
      presetId: 'sonoma-sunset',
      colors: ['#1A1230', '#C2415E', '#F59E0B'],
      angleDeg: 132,
      wallpaperBlur: 0,
      grainOpacity: 0.025,
    },
  },
  {
    id: 'oceanic-cobalt',
    name: 'Oceanic Cobalt',
    category: 'gradient',
    config: {
      type: 'gradient',
      presetId: 'oceanic-cobalt',
      colors: ['#0A192F', '#0A84FF', '#38BDF8'],
      angleDeg: 135,
      wallpaperBlur: 0,
      grainOpacity: 0.02,
    },
  },
  {
    id: 'cosmic-indigo',
    name: 'Cosmic Indigo',
    category: 'gradient',
    config: {
      type: 'gradient',
      presetId: 'cosmic-indigo',
      colors: ['#0F1026', '#4F46E5', '#EC4899'],
      angleDeg: 128,
      wallpaperBlur: 0,
      grainOpacity: 0.025,
    },
  },
  {
    id: 'emerald-dusk',
    name: 'Emerald Dusk',
    category: 'gradient',
    config: {
      type: 'gradient',
      presetId: 'emerald-dusk',
      colors: ['#081C18', '#0F766E', '#34D399'],
      angleDeg: 138,
      wallpaperBlur: 0,
      grainOpacity: 0.02,
    },
  },
  {
    id: 'ember-mesh',
    name: 'Warm Ember Mesh',
    category: 'gradient',
    config: {
      type: 'mesh',
      presetId: 'ember-mesh',
      colors: ['#120F17', '#EA580C', '#F59E0B', '#BE123C'],
      angleDeg: 135,
      wallpaperBlur: 0,
      grainOpacity: 0.03,
    },
  },
  {
    id: 'polar-dawn',
    name: 'Polar Dawn',
    category: 'gradient',
    config: {
      type: 'gradient',
      presetId: 'polar-dawn',
      colors: ['#E0F2FE', '#C7D2FE', '#F5D0FE'],
      angleDeg: 135,
      wallpaperBlur: 0,
      grainOpacity: 0.015,
    },
  },
  {
    id: 'rose-quartz',
    name: 'Rose Quartz',
    category: 'gradient',
    config: {
      type: 'gradient',
      presetId: 'rose-quartz',
      colors: ['#231426', '#9D174D', '#FB7185'],
      angleDeg: 140,
      wallpaperBlur: 0,
      grainOpacity: 0.02,
    },
  },
  {
    id: 'midnight-cyan',
    name: 'Midnight Cyan',
    category: 'gradient',
    config: {
      type: 'gradient',
      presetId: 'midnight-cyan',
      colors: ['#09131C', '#155E75', '#22D3EE'],
      angleDeg: 125,
      wallpaperBlur: 0,
      grainOpacity: 0.02,
    },
  },
  {
    id: 'golden-hour',
    name: 'Golden Hour',
    category: 'gradient',
    config: {
      type: 'gradient',
      presetId: 'golden-hour',
      colors: ['#FEF3C7', '#FDBA74', '#FDA4AF'],
      angleDeg: 130,
      wallpaperBlur: 0,
      grainOpacity: 0.015,
    },
  },
  {
    id: 'velvet-noir',
    name: 'Velvet Noir',
    category: 'gradient',
    config: {
      type: 'gradient',
      presetId: 'velvet-noir',
      colors: ['#111115', '#272736', '#141824'],
      angleDeg: 145,
      wallpaperBlur: 0,
      grainOpacity: 0.025,
    },
  },
  {
    id: 'nordic-sky',
    name: 'Nordic Sky',
    category: 'gradient',
    config: {
      type: 'gradient',
      presetId: 'nordic-sky',
      colors: ['#1E293B', '#334155', '#64748B'],
      angleDeg: 135,
      wallpaperBlur: 0,
      grainOpacity: 0.015,
    },
  },
  {
    id: 'apple-graphite',
    name: 'Graphite Solid',
    category: 'solid',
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
    name: 'Midnight Solid',
    category: 'solid',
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
    name: 'Gallery Paper Solid',
    category: 'solid',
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
    id: 'pitch-black',
    name: 'True Black Solid',
    category: 'solid',
    config: {
      type: 'solid',
      presetId: 'pitch-black',
      colors: ['#0A0A0C'],
      angleDeg: 0,
      wallpaperBlur: 0,
      grainOpacity: 0,
    },
  },
];

export const DEFAULT_STUDIO_SETTINGS: StudioStyleSettings = {
  aspectRatio: '16:9',
  background: structuredClone(CURATED_BACKGROUNDS[0].config),
  crop: { top: 0, right: 0, bottom: 0, left: 0 },
  padding: 0.075,
  cornerRadius: 16,
  shadowIntensity: 0.68,
  insetBorderOpacity: 0.24,
  windowFrame: 'macos-dark',
  windowTitle: 'EdSimz Studio',

  showCustomCursor: true,
  osCursorBakedInVideo: false,
  cursorSkin: 'studio-dark',
  cursorSize: 1.5,
  cursorSmoothing: 'smooth',
  cursorSway: true,
  cursorShadow: true,
  hideIdleCursor: false,
  motionBlur: 0.25,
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
    size: 0.21,
    margin: 0.04,
    mirror: true,
    borderColor: '#FFFFFF',
    borderWidth: 2,
    shadow: true,
    duckOnZoom: true,
  },
  systemAudioVolume: 1.0,
  micAudioVolume: 1.0,
};
