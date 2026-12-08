import React, { Suspense, useEffect, useState } from 'react';
import { RecorderSetup } from './components/RecorderSetup';
import { matchesShortcutEvent } from './shared/shortcuts';
import { studioActions, useStudioStore } from './store/studioStore';

const EditorWorkspace = React.lazy(() => import('./components/EditorWorkspace'));
const SnapshotStudio = React.lazy(() =>
  import('./components/SnapshotStudio').then((m) => ({ default: m.SnapshotStudio }))
);
const RegionSnipOverlay = React.lazy(() =>
  import('./components/RegionSnipOverlay').then((m) => ({ default: m.RegionSnipOverlay }))
);
const FloatingHud = React.lazy(() =>
  import('./components/FloatingHud').then((m) => ({ default: m.FloatingHud }))
);
const ShortcutsModal = React.lazy(() =>
  import('./components/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal }))
);

export const App: React.FC = () => {
  const [hashRoute, setHashRoute] = useState(() => window.location.hash);

  const view = useStudioStore((s) => s.view);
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

  // Defer shortcut sync & background workspace pre-warm until after initial paint
  useEffect(() => {
    if (isHudWindow || isSnipWindow) return;
    const syncTimer = window.setTimeout(() => {
      studioActions.syncShortcutsToElectron();
    }, 550);
    const warmTimer = window.setTimeout(() => {
      void import('./components/SnapshotStudio');
      void import('./components/EditorWorkspace');
    }, 1100);
    return () => {
      window.clearTimeout(syncTimer);
      window.clearTimeout(warmTimer);
    };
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
    return (
      <Suspense fallback={null}>
        <FloatingHud />
      </Suspense>
    );
  }

  if (isSnipWindow) {
    return (
      <Suspense fallback={<div className="h-screen w-screen bg-black" />}>
        <RegionSnipOverlay />
      </Suspense>
    );
  }

  if (view === 'snapshot') {
    return (
      <>
        <Suspense fallback={<div className="h-screen w-screen bg-[#111113]" />}>
          <SnapshotStudio />
        </Suspense>
        {shortcutsModalOpen && (
          <Suspense fallback={null}>
            <ShortcutsModal />
          </Suspense>
        )}
      </>
    );
  }

  if (view === 'recorder' || !telemetry) {
    return (
      <>
        <RecorderSetup />
        {shortcutsModalOpen && (
          <Suspense fallback={null}>
            <ShortcutsModal />
          </Suspense>
        )}
      </>
    );
  }

  return (
    <>
      <Suspense fallback={<div className="h-screen w-screen bg-[#111113]" />}>
        <EditorWorkspace />
      </Suspense>
      {shortcutsModalOpen && (
        <Suspense fallback={null}>
          <ShortcutsModal />
        </Suspense>
      )}
    </>
  );
};

export default App;
