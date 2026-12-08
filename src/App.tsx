import React, { useEffect, useState } from 'react';
import { ArrowArcLeft, ArrowArcRight, GearSix, Plus } from '@phosphor-icons/react';
import { FloatingHud } from './components/FloatingHud';
import { InspectorPanel } from './components/InspectorPanel';
import { RecorderSetup } from './components/RecorderSetup';
import { RegionSnipOverlay } from './components/RegionSnipOverlay';
import { ShortcutsModal } from './components/ShortcutsModal';
import { SnapshotStudio } from './components/SnapshotStudio';
import { StudioCanvas } from './components/StudioCanvas';
import { TimelineEditor } from './components/TimelineEditor';
import { EdSimzLogoMark } from './components/VectorArtwork';
import { matchesShortcutEvent } from './shared/shortcuts';
import { studioActions, useStudioStore } from './store/studioStore';

export const App: React.FC = () => {
  const [hashRoute, setHashRoute] = useState(() => window.location.hash);

  const view = useStudioStore((s) => s.view);
  const projectName = useStudioStore((s) => s.projectName);
  const canUndo = useStudioStore((s) => s.undoStack.length > 0);
  const canRedo = useStudioStore((s) => s.redoStack.length > 0);
  const telemetry = useStudioStore((s) => s.telemetry);
  const shortcuts = useStudioStore((s) => s.shortcuts);
  const shortcutsModalOpen = useStudioStore((s) => s.shortcutsModalOpen);

  useEffect(() => {
    const onHash = () => setHashRoute(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const isHudWindow = hashRoute.startsWith('#/hud');
  const isSnipWindow = hashRoute.startsWith('#/snip');

  // Sync persisted user shortcuts into Electron globalShortcut on startup
  useEffect(() => {
    if (isHudWindow || isSnipWindow) return;
    studioActions.syncShortcutsToElectron();
  }, [isHudWindow, isSnipWindow]);

  // Global OS-wide shortcut & HUD command listeners (active across ALL views & when minimized!)
  useEffect(() => {
    if (isHudWindow || isSnipWindow || !window.edsimz) return;

    const unsubGlobal = window.edsimz.onGlobalShortcutAction((actionId) => {
      if (actionId === 'toggleRecording') {
        studioActions.toggleStartStopRecording({ viaGlobalHotkey: true });
      } else if (actionId === 'pauseResumeRecording') {
        studioActions.togglePauseRecordingSession();
      } else if (actionId === 'takeScreenshotSnip') {
        studioActions.triggerSnipScreenshot();
      } else if (actionId === 'takeFullScreenshot') {
        studioActions.triggerFullAllScreensScreenshot();
      }
    });

    const unsubHudCmd = window.edsimz.onRecorderCommand((cmd) => {
      if (cmd === 'stop') {
        studioActions.stopRecordingSession();
      } else if (cmd === 'toggle-pause') {
        studioActions.togglePauseRecordingSession();
      }
    });

    const unsubQuickSnip = window.edsimz.onTriggerQuickRegionSnip(() => {
      studioActions.triggerSnipScreenshot();
    });

    return () => {
      unsubGlobal();
      unsubHudCmd();
      unsubQuickSnip();
    };
  }, [isHudWindow, isSnipWindow]);

  // Customizable In-App Keyboard Shortcuts across Recorder, Video Editor & Snapshot Studio
  useEffect(() => {
    if (isHudWindow || isSnipWindow || shortcutsModalOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );

      // Browser-mode fallback for global hotkeys when running outside Electron
      if (!window.edsimz) {
        if (matchesShortcutEvent(e, shortcuts.toggleRecording)) {
          e.preventDefault();
          studioActions.toggleStartStopRecording({ viaGlobalHotkey: true });
          return;
        }
        if (matchesShortcutEvent(e, shortcuts.pauseResumeRecording)) {
          e.preventDefault();
          studioActions.togglePauseRecordingSession();
          return;
        }
      }

      // Save Screenshot / Export Video (allowed even if an input field has focus, e.g. Ctrl+S)
      if (matchesShortcutEvent(e, shortcuts.saveOrExport)) {
        if (view === 'snapshot' || view === 'editor') {
          e.preventDefault();
          studioActions.triggerSaveOrExportShortcut();
          return;
        }
      }

      if (isTextInput) return;

      if (view === 'snapshot') {
        if (
          matchesShortcutEvent(e, shortcuts.copySnapshot) ||
          ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'c')
        ) {
          e.preventDefault();
          studioActions.triggerCopySnapshotShortcut();
          return;
        }
        if (matchesShortcutEvent(e, shortcuts.addText)) {
          e.preventDefault();
          studioActions.addSnapshotTextOverlay();
          return;
        }
        if (matchesShortcutEvent(e, shortcuts.undo)) {
          e.preventDefault();
          studioActions.deleteLastSnapshotAnnotation();
          return;
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          const cur = studioActions.getState();
          if (cur.selectedSnapshotAnnotationId) {
            e.preventDefault();
            studioActions.deleteSnapshotAnnotation(cur.selectedSnapshotAnnotationId);
          }
        }
        return;
      }

      if (view === 'editor' && telemetry) {
        if (matchesShortcutEvent(e, shortcuts.playPausePreview)) {
          e.preventDefault();
          studioActions.togglePlay();
        } else if (matchesShortcutEvent(e, shortcuts.undo)) {
          e.preventDefault();
          studioActions.undo();
        } else if (
          matchesShortcutEvent(e, shortcuts.redo) ||
          ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
        ) {
          e.preventDefault();
          studioActions.redo();
        } else if (matchesShortcutEvent(e, shortcuts.splitClip)) {
          e.preventDefault();
          studioActions.splitClipAtPlayhead();
        } else if (matchesShortcutEvent(e, shortcuts.addZoom)) {
          e.preventDefault();
          studioActions.addZoomAtPlayhead();
        } else if (matchesShortcutEvent(e, shortcuts.addText)) {
          e.preventDefault();
          studioActions.addTextOverlayAtPlayhead();
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          const cur = studioActions.getState();
          if (cur.selectedTextId) {
            e.preventDefault();
            studioActions.deleteTextOverlay(cur.selectedTextId);
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isHudWindow, isSnipWindow, shortcutsModalOpen, shortcuts, view, telemetry]);

  if (isHudWindow) {
    return <FloatingHud />;
  }

  if (isSnipWindow) {
    return <RegionSnipOverlay />;
  }

  if (view === 'snapshot') {
    return (
      <>
        <SnapshotStudio />
        <ShortcutsModal />
      </>
    );
  }

  if (view === 'recorder' || !telemetry) {
    return (
      <>
        <RecorderSetup />
        <ShortcutsModal />
      </>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[#111113] text-[#F5F5F7] overflow-hidden">
      {/* Apple HIG Flat Desktop Toolbar */}
      <header className="h-12 px-4 border-b border-[#2E2E34] bg-[#18181B] grid grid-cols-3 items-center gap-4 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <EdSimzLogoMark size={26} className="shrink-0" />
          <span className="text-[13px] font-semibold tracking-[-0.01em] text-[#F5F5F7] shrink-0">
            EdSimz Recorder
          </span>
          <span className="text-[#52525B]">/</span>
          <input
            type="text"
            aria-label="Project title"
            value={projectName}
            onChange={(e) => studioActions.setProjectName(e.target.value)}
            className="h-7 px-2 rounded-md bg-transparent hover:bg-[#222226] focus:bg-[#222226] border border-transparent focus:border-[#3F3F46] text-xs font-medium text-[#E4E4E7] outline-none w-48 transition"
          />
        </div>

        {/* Center Segmented Navigation (Apple HIG Tab / Segmented Control) */}
        <nav aria-label="Workspace mode" className="justify-self-center">
          <div className="p-0.5 rounded-lg bg-[#222226] border border-[#2E2E34] flex items-center">
            <button
              type="button"
              onClick={() => studioActions.setView('recorder')}
              className="px-3.5 py-1 rounded-md text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F7] cursor-pointer"
            >
              Record
            </button>
            <button
              type="button"
              className="px-3.5 py-1 rounded-md bg-[#34343B] text-xs font-semibold text-[#F5F5F7] cursor-default"
            >
              Editor
            </button>
            <button
              type="button"
              onClick={() => studioActions.setView('snapshot')}
              className="px-3.5 py-1 rounded-md text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F7] cursor-pointer"
            >
              Snapshots
            </button>
          </div>
        </nav>

        <div className="flex items-center justify-end gap-2">
          <div className="flex items-center bg-[#222226] p-0.5 rounded-lg border border-[#2E2E34]">
            <button
              type="button"
              disabled={!canUndo}
              aria-label="Undo"
              title={`Undo (${shortcuts.undo || 'Ctrl+Z'})`}
              onClick={() => studioActions.undo()}
              className="w-7 h-6 rounded-md hover:bg-[#2E2E34] text-[#D4D4D8] disabled:opacity-30 flex items-center justify-center cursor-pointer"
            >
              <ArrowArcLeft size={14} />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              aria-label="Redo"
              title={`Redo (${shortcuts.redo || 'Ctrl+Y'})`}
              onClick={() => studioActions.redo()}
              className="w-7 h-6 rounded-md hover:bg-[#2E2E34] text-[#D4D4D8] disabled:opacity-30 flex items-center justify-center cursor-pointer"
            >
              <ArrowArcRight size={14} />
            </button>
          </div>

          <button
            type="button"
            title="Customize Keyboard Shortcuts & Hotkeys"
            onClick={() => studioActions.setShortcutsModalOpen(true)}
            className="h-7 px-2.5 rounded-lg bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-xs font-medium text-[#D4D4D8] hover:text-white flex items-center gap-1.5 cursor-pointer"
          >
            <GearSix size={14} />
            <span>Shortcuts</span>
          </button>

          <button
            type="button"
            onClick={() => studioActions.setView('recorder')}
            className="h-7 px-3 rounded-lg bg-[#26262B] hover:bg-[#303036] border border-[#34343B] text-xs font-medium text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={13} />
            <span>New Recording</span>
          </button>
        </div>
      </header>

      {/* Center Split: 60fps Compositor Viewport + Right Studio Inspector */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <StudioCanvas />
        <InspectorPanel />
      </div>

      {/* Bottom Non-Linear Multi-Track Timeline */}
      <TimelineEditor />
      <ShortcutsModal />
    </div>
  );
};

export default App;
