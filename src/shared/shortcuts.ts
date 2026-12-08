export type ShortcutActionId =
  | 'toggleRecording'
  | 'pauseResumeRecording'
  | 'takeScreenshotSnip'
  | 'takeFullScreenshot'
  | 'saveOrExport'
  | 'copySnapshot'
  | 'playPausePreview'
  | 'splitClip'
  | 'addZoom'
  | 'addText'
  | 'undo'
  | 'redo';

export type ShortcutMap = Record<ShortcutActionId, string>;

export interface ShortcutDefinition {
  id: ShortcutActionId;
  label: string;
  description: string;
  scope: 'global' | 'app';
  defaultAccelerator: string;
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  {
    id: 'toggleRecording',
    label: 'Start / Stop Recording',
    description: 'OBS-style global hotkey to start or finish video recording from anywhere',
    scope: 'global',
    defaultAccelerator: 'F9',
  },
  {
    id: 'pauseResumeRecording',
    label: 'Pause / Resume Recording',
    description: 'Pause or resume an active screen recording anywhere in Windows',
    scope: 'global',
    defaultAccelerator: 'F10',
  },
  {
    id: 'takeScreenshotSnip',
    label: 'Take Screenshot (Snipping Tool)',
    description: 'Dims all screens to select any area or click Full Screen',
    scope: 'global',
    defaultAccelerator: 'Alt+Shift+C',
  },
  {
    id: 'takeFullScreenshot',
    label: 'Take Full Screenshot (All Screens)',
    description: 'Instantly captures a full screenshot without opening the snip selector',
    scope: 'global',
    defaultAccelerator: 'Alt+Shift+F',
  },
  {
    id: 'saveOrExport',
    label: 'Save Screenshot / Export Video',
    description: 'Saves the current screenshot to disk or starts video export',
    scope: 'app',
    defaultAccelerator: 'Ctrl+S',
  },
  {
    id: 'copySnapshot',
    label: 'Copy Screenshot to Clipboard',
    description: 'Copies the styled high-DPI PNG straight to the system clipboard',
    scope: 'app',
    defaultAccelerator: 'Ctrl+Shift+C',
  },
  {
    id: 'playPausePreview',
    label: 'Play / Pause Video Preview',
    description: 'Toggles timeline playback in the video editor',
    scope: 'app',
    defaultAccelerator: 'Space',
  },
  {
    id: 'splitClip',
    label: 'Split Clip at Playhead',
    description: 'Cuts the video clip at the current playhead timestamp',
    scope: 'app',
    defaultAccelerator: 'S',
  },
  {
    id: 'addZoom',
    label: 'Add Camera Zoom',
    description: 'Inserts a camera zoom keyframe block at the playhead',
    scope: 'app',
    defaultAccelerator: 'Z',
  },
  {
    id: 'addText',
    label: 'Add On-Screen Text',
    description: 'Inserts a draggable on-screen text layer on video or screenshot',
    scope: 'app',
    defaultAccelerator: 'T',
  },
  {
    id: 'undo',
    label: 'Undo',
    description: 'Reverts the last edit in the video editor or snapshot annotations',
    scope: 'app',
    defaultAccelerator: 'Ctrl+Z',
  },
  {
    id: 'redo',
    label: 'Redo',
    description: 'Re-applies an undone edit in the video editor',
    scope: 'app',
    defaultAccelerator: 'Ctrl+Y',
  },
];

export const DEFAULT_SHORTCUTS: ShortcutMap = SHORTCUT_DEFINITIONS.reduce((acc, item) => {
  acc[item.id] = item.defaultAccelerator;
  return acc;
}, {} as ShortcutMap);

export const GLOBAL_SHORTCUT_IDS: ShortcutActionId[] = SHORTCUT_DEFINITIONS.filter(
  (d) => d.scope === 'global'
).map((d) => d.id);

const STORAGE_KEY = 'edsimz.shortcuts.v1';

export function loadStoredShortcuts(): ShortcutMap {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_SHORTCUTS };
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SHORTCUTS };
    const parsed = JSON.parse(raw) as Partial<ShortcutMap>;
    const merged: ShortcutMap = { ...DEFAULT_SHORTCUTS };
    for (const def of SHORTCUT_DEFINITIONS) {
      if (typeof parsed[def.id] === 'string') {
        merged[def.id] = parsed[def.id]!;
      }
    }
    return merged;
  } catch {
    return { ...DEFAULT_SHORTCUTS };
  }
}

export function saveStoredShortcuts(map: ShortcutMap): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    }
  } catch {}
}

const PURE_MODIFIER_KEYS = new Set([
  'Control',
  'Shift',
  'Alt',
  'Meta',
  'OS',
  'AltGraph',
  'CapsLock',
  'NumLock',
]);

export function normalizeMainKeyToken(e: { key: string; code: string }): string | null {
  if (PURE_MODIFIER_KEYS.has(e.key)) return null;

  if (e.code === 'Space' || e.key === ' ') return 'Space';
  if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(e.key)) return e.key.toUpperCase();
  if (/^Key([A-Z])$/.test(e.code)) return e.code.slice(3).toUpperCase();
  if (/^Digit([0-9])$/.test(e.code)) return e.code.slice(5);
  if (/^Numpad([0-9])$/.test(e.code)) return `num${e.code.slice(6)}`;

  switch (e.key) {
    case 'PrintScreen':
      return 'PrintScreen';
    case 'Pause':
      return 'Pause';
    case 'ScrollLock':
      return 'ScrollLock';
    case 'Insert':
      return 'Insert';
    case 'Delete':
      return 'Delete';
    case 'Backspace':
      return 'Backspace';
    case 'Tab':
      return 'Tab';
    case 'Enter':
      return 'Enter';
    case 'Home':
      return 'Home';
    case 'End':
      return 'End';
    case 'PageUp':
      return 'PageUp';
    case 'PageDown':
      return 'PageDown';
    case 'ArrowUp':
      return 'Up';
    case 'ArrowDown':
      return 'Down';
    case 'ArrowLeft':
      return 'Left';
    case 'ArrowRight':
      return 'Right';
    case '+':
    case '=':
      return 'Plus';
    case '-':
      return '-';
    case ',':
      return ',';
    case '.':
      return '.';
    case '/':
      return '/';
    case ';':
      return ';';
    case "'":
      return "'";
    case '[':
      return '[';
    case ']':
      return ']';
    case '\\':
      return '\\';
    case '`':
      return '`';
    default:
      break;
  }

  if (e.key.length === 1 && /^[a-zA-Z0-9]$/.test(e.key)) {
    return e.key.toUpperCase();
  }
  return null;
}

/**
 * Converts a browser/Electron KeyboardEvent into an Electron-compatible Accelerator string
 * (e.g. `F9`, `Ctrl+S`, `Alt+Shift+C`, `Space`). Returns `null` if only modifier keys are pressed.
 */
export function keyboardEventToAccelerator(e: {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}): string | null {
  const mainKey = normalizeMainKeyToken(e);
  if (!mainKey) return null;

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(mainKey);
  return parts.join('+');
}

/**
 * Validates whether an accelerator is safe for OS-wide global registration
 * (prevents binding a bare single typing letter like `A` or `Space` globally across Windows).
 */
export function isValidGlobalAccelerator(accelerator: string): {
  valid: boolean;
  reason?: string;
} {
  if (!accelerator) return { valid: true };
  const parts = accelerator.split('+').filter(Boolean);
  const hasMod = parts.some((p) => p === 'Ctrl' || p === 'Alt' || p === 'Shift' || p === 'CommandOrControl');
  const mainKey = parts[parts.length - 1] || '';
  const isStandaloneSafeKey =
    /^F([1-9]|1[0-9]|2[0-4])$/i.test(mainKey) ||
    mainKey === 'PrintScreen' ||
    mainKey === 'Pause' ||
    mainKey === 'ScrollLock' ||
    mainKey === 'Insert';

  if (!hasMod && !isStandaloneSafeKey) {
    return {
      valid: false,
      reason: 'Global shortcuts require F1–F24, PrintScreen, Pause, Insert, or Ctrl / Alt / Shift + key.',
    };
  }
  return { valid: true };
}

/**
 * Checks if a live DOM `KeyboardEvent` matches a configured accelerator string.
 */
export function matchesShortcutEvent(
  e: {
    key: string;
    code: string;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    metaKey: boolean;
  },
  accelerator: string
): boolean {
  if (!accelerator) return false;
  const pressed = keyboardEventToAccelerator(e);
  if (!pressed) return false;
  return pressed.toUpperCase() === accelerator.trim().toUpperCase();
}

export function formatShortcutBadge(accelerator: string): string {
  if (!accelerator) return 'Unbound';
  return accelerator
    .replace(/CommandOrControl/gi, 'Ctrl')
    .split('+')
    .map((p) => p.trim())
    .join(' + ');
}
