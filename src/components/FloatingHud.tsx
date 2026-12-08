import React, { useEffect, useState } from 'react';
import { ArrowsOutSimple, Pause, Play, Stop } from '@phosphor-icons/react';
import { formatTimecode } from '../engine/timelineMath';
import { formatShortcutBadge, loadStoredShortcuts } from '../shared/shortcuts';

export const FloatingHud: React.FC = () => {
  const [shortcuts] = useState(() => loadStoredShortcuts());
  const [hudState, setHudState] = useState({
    isRecording: true,
    isPaused: false,
    elapsedMs: 0,
    sourceName: 'Display',
  });

  useEffect(() => {
    if (!window.edsimz) return;
    return window.edsimz.onHudState((next) => {
      setHudState(next);
    });
  }, []);

  return (
    <div
      className="h-screen w-screen flex items-center justify-center p-1.5 select-none bg-transparent"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      <div className="w-full h-full rounded-full bg-[#1C1C1F] border border-[#36363E] px-3.5 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              hudState.isPaused ? 'bg-[#A1A1AA]' : 'bg-[#FF453A]'
            }`}
          />
          <span className="font-mono-code text-sm font-semibold text-[#F5F5F7] tracking-tight">
            {formatTimecode(hudState.elapsedMs, false)}
          </span>
          <span className="text-[11px] text-[#A1A1AA] truncate max-w-[88px]">
            {hudState.isPaused ? 'Paused' : hudState.sourceName}
          </span>
        </div>

        <div
          className="flex items-center gap-1.5 shrink-0"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <button
            type="button"
            aria-label={hudState.isPaused ? 'Resume recording' : 'Pause recording'}
            title={
              hudState.isPaused
                ? `Resume (${formatShortcutBadge(shortcuts.pauseResumeRecording)})`
                : `Pause (${formatShortcutBadge(shortcuts.pauseResumeRecording)})`
            }
            onClick={() => window.edsimz?.sendHudAction('toggle-pause')}
            className="w-8 h-8 rounded-full bg-[#2C2C31] hover:bg-[#38383F] text-[#F5F5F7] flex items-center justify-center cursor-pointer"
          >
            {hudState.isPaused ? <Play weight="fill" size={14} /> : <Pause weight="fill" size={14} />}
          </button>

          <button
            type="button"
            title={`Stop & Open Editor (${formatShortcutBadge(shortcuts.toggleRecording)})`}
            onClick={() => window.edsimz?.sendHudAction('stop')}
            className="h-8 px-3 rounded-full bg-[#FF453A] hover:bg-[#FF564C] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Stop weight="fill" size={13} />
            <span>Stop</span>
          </button>

          <button
            type="button"
            aria-label="Show main window"
            title="Show Studio Window"
            onClick={() => window.edsimz?.sendHudAction('expand')}
            className="w-7 h-7 rounded-full hover:bg-[#2C2C31] text-[#A1A1AA] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer"
          >
            <ArrowsOutSimple size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};
