import React, { useEffect, useState } from 'react';
import {
  ArrowCounterClockwise,
  Globe,
  Keyboard,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import {
  formatShortcutBadge,
  isValidGlobalAccelerator,
  keyboardEventToAccelerator,
  SHORTCUT_DEFINITIONS,
  type ShortcutActionId,
  type ShortcutDefinition,
} from '../shared/shortcuts';
import { studioActions, useStudioStore } from '../store/studioStore';

export const ShortcutsModal: React.FC = () => {
  const open = useStudioStore((s) => s.shortcutsModalOpen);
  const shortcuts = useStudioStore((s) => s.shortcuts);
  const failedGlobals = useStudioStore((s) => s.failedGlobalShortcuts);

  const [listeningId, setListeningId] = useState<ShortcutActionId | null>(null);
  const [validationMsg, setValidationMsg] = useState<string | null>(null);
  const wasSuspendedRef = React.useRef(false);

  // Suspend OS global shortcuts while listening so pressing F9 or Alt+Shift+C binds the key instead of firing it
  useEffect(() => {
    if (!open) {
      setListeningId(null);
      setValidationMsg(null);
      if (wasSuspendedRef.current) {
        wasSuspendedRef.current = false;
        window.edsimz?.setShortcutsSuspended(false).catch(() => {});
      }
      return;
    }
    const shouldSuspend = listeningId !== null;
    if (shouldSuspend !== wasSuspendedRef.current) {
      wasSuspendedRef.current = shouldSuspend;
      window.edsimz?.setShortcutsSuspended(shouldSuspend).catch(() => {});
    }
    return () => {
      if (wasSuspendedRef.current) {
        wasSuspendedRef.current = false;
        window.edsimz?.setShortcutsSuspended(false).catch(() => {});
      }
    };
  }, [open, listeningId]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (!listeningId) {
        if (e.key === 'Escape') {
          e.preventDefault();
          studioActions.setShortcutsModalOpen(false);
        }
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setListeningId(null);
        setValidationMsg(null);
        return;
      }

      // Allow clearing a shortcut with Backspace or Delete when no modifiers are held
      if (
        (e.key === 'Backspace' || e.key === 'Delete') &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        !e.metaKey
      ) {
        studioActions.updateShortcut(listeningId, '');
        setListeningId(null);
        setValidationMsg(null);
        return;
      }

      const accel = keyboardEventToAccelerator(e);
      if (!accel) {
        // Pure modifier pressed — wait for main key
        return;
      }

      const def = SHORTCUT_DEFINITIONS.find((d) => d.id === listeningId);
      if (def?.scope === 'global') {
        const check = isValidGlobalAccelerator(accel);
        if (!check.valid) {
          setValidationMsg(check.reason || 'Invalid global shortcut.');
          return;
        }
      }

      setValidationMsg(null);
      studioActions.updateShortcut(listeningId, accel);
      setListeningId(null);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, listeningId]);

  if (!open) return null;

  const globalDefs = SHORTCUT_DEFINITIONS.filter((d) => d.scope === 'global');
  const appDefs = SHORTCUT_DEFINITIONS.filter((d) => d.scope === 'app');

  const renderRow = (def: ShortcutDefinition) => {
    const isListening = listeningId === def.id;
    const current = shortcuts[def.id] || '';
    const isFailedGlobal = def.scope === 'global' && Boolean(current) && failedGlobals.includes(def.id);

    return (
      <div
        key={def.id}
        className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-4 ${
          isListening
            ? 'bg-[#1D2838] border-[#0A84FF]'
            : 'bg-[#202025] border-[#2E2E35] hover:border-[#3E3E48]'
        }`}
      >
        <div className="min-w-0 flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[#F5F5F7]">{def.label}</span>
            {isFailedGlobal && (
              <span
                title="Another application on Windows is currently holding this global shortcut"
                className="px-1.5 py-0.5 rounded bg-[#3A1E1E] border border-[#FF453A]/40 text-[10px] font-medium text-[#FCA5A5] flex items-center gap-1"
              >
                <WarningCircle size={11} />
                <span>In use by OS</span>
              </span>
            )}
          </div>
          <span className="text-[11px] text-[#A1A1AA] truncate">{def.description}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setValidationMsg(null);
              setListeningId(isListening ? null : def.id);
            }}
            className={`h-8 px-3 rounded-lg border font-mono-code text-xs font-medium cursor-pointer transition ${
              isListening
                ? 'bg-[#0A84FF] border-[#5EB0FF] text-white'
                : current
                  ? 'bg-[#16161A] border-[#383842] text-[#F5F5F7] hover:border-[#0A84FF]'
                  : 'bg-[#16161A] border-[#2C2C34] text-[#71717A] hover:text-[#D4D4D8]'
            }`}
          >
            {isListening ? 'Press keys…' : formatShortcutBadge(current)}
          </button>

          {current && !isListening && (
            <button
              type="button"
              title="Clear shortcut"
              aria-label={`Clear ${def.label} shortcut`}
              onClick={() => studioActions.updateShortcut(def.id, '')}
              className="w-7 h-8 rounded-lg hover:bg-[#2E2E36] text-[#71717A] hover:text-[#E4E4E7] flex items-center justify-center cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      onClick={() => {
        if (!listeningId) studioActions.setShortcutsModalOpen(false);
      }}
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[86vh] rounded-2xl bg-[#18181B] border border-[#2E2E36] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#2E2E34] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#24242B] border border-[#34343E] flex items-center justify-center text-[#0A84FF]">
              <Keyboard size={18} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F5F5F7]">
                Keyboard Shortcuts &amp; Hotkeys
              </h2>
              <p className="text-[11px] text-[#A1A1AA]">
                Click any shortcut badge and press a new key combination (`Backspace` clears, `Esc`
                cancels).
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close shortcuts settings"
            onClick={() => studioActions.setShortcutsModalOpen(false)}
            className="w-8 h-8 rounded-lg bg-[#24242A] hover:bg-[#303038] border border-[#34343D] text-[#D4D4D8] flex items-center justify-center cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        {/* Validation Banner */}
        {validationMsg && (
          <div className="mx-5 mt-3 px-3.5 py-2 rounded-xl bg-[#2A1717] border border-[#FF453A]/40 text-xs text-[#FCA5A5] flex items-center gap-2 shrink-0">
            <WarningCircle size={15} className="shrink-0" />
            <span>{validationMsg}</span>
          </div>
        )}

        {/* Scrollable Shortcut Sections */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5 px-0.5">
              <Globe size={13} className="text-[#0A84FF]" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Global Capture &amp; Screenshot Hotkeys (Work Anywhere in Windows)
              </span>
            </div>
            <div className="flex flex-col gap-2">{globalDefs.map(renderRow)}</div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5 px-0.5">
              <Keyboard size={13} className="text-[#30D158]" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Editor &amp; Snapshot Studio Shortcuts
              </span>
            </div>
            <div className="flex flex-col gap-2">{appDefs.map(renderRow)}</div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#2E2E34] bg-[#151518] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setListeningId(null);
              setValidationMsg(null);
              studioActions.resetAllShortcuts();
            }}
            className="h-8 px-3 rounded-lg bg-[#24242A] hover:bg-[#2F2F37] border border-[#34343D] text-xs font-medium text-[#D4D4D8] flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowCounterClockwise size={13} />
            <span>Reset to Defaults</span>
          </button>

          <button
            type="button"
            onClick={() => studioActions.setShortcutsModalOpen(false)}
            className="h-8 px-4 rounded-lg bg-[#0A84FF] hover:bg-[#1E90FF] text-xs font-semibold text-white cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
