import React from 'react';
import { ArrowArcLeft, ArrowArcRight, GearSix, Plus } from '@phosphor-icons/react';
import { studioActions, useStudioStore } from '../store/studioStore';
import { InspectorPanel } from './InspectorPanel';
import { StudioCanvas } from './StudioCanvas';
import { TimelineEditor } from './TimelineEditor';
import { EdSimzLogoMark } from './VectorArtwork';

export const EditorWorkspace: React.FC = () => {
  const projectName = useStudioStore((s) => s.projectName);
  const canUndo = useStudioStore((s) => s.undoStack.length > 0);
  const canRedo = useStudioStore((s) => s.redoStack.length > 0);
  const shortcuts = useStudioStore((s) => s.shortcuts);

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
    </div>
  );
};

export default EditorWorkspace;
