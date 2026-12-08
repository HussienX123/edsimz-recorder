import React, { useEffect, useMemo, useState } from 'react';
import { CornersOut, Crop, Desktop, Monitor, X } from '@phosphor-icons/react';

interface MonitorMeta {
  physX: number;
  physY: number;
  physicalWidth: number;
  physicalHeight: number;
  totalDisplays: number;
}

export const RegionSnipOverlay: React.FC = () => {
  const displayIdx = useMemo(() => {
    const parts = window.location.hash.split('/');
    const parsed = Number(parts[2]);
    return Number.isFinite(parsed) ? parsed : 0;
  }, []);

  const [freezeUrl, setFreezeUrl] = useState<string | null>(null);
  const [displayLabel, setDisplayLabel] = useState<string>('Display');
  const [meta, setMeta] = useState<MonitorMeta>({
    physX: 0,
    physY: 0,
    physicalWidth: 1920,
    physicalHeight: 1080,
    totalDisplays: 1,
  });

  // Global physical desktop selection coordinates so dragging works across ANY or BOTH monitors simultaneously!
  const [dragOriginPhys, setDragOriginPhys] = useState<{ x: number; y: number } | null>(null);
  const [globalSel, setGlobalSel] = useState<{
    active: boolean;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }>({ active: false, x1: 0, y1: 0, x2: 0, y2: 0 });

  useEffect(() => {
    window.edsimz?.getSnipFreezeFrame(displayIdx).then((res) => {
      if (res?.dataUrl) {
        setFreezeUrl(res.dataUrl);
        if (res.displayLabel) setDisplayLabel(res.displayLabel);
        setMeta({
          physX: res.physX ?? 0,
          physY: res.physY ?? 0,
          physicalWidth: res.physicalWidth || Math.round(window.innerWidth * (res.scaleFactor || 1)),
          physicalHeight:
            res.physicalHeight || Math.round(window.innerHeight * (res.scaleFactor || 1)),
          totalDisplays: res.totalDisplays ?? 1,
        });
      }
    });

    const unsubSync = window.edsimz?.onSnipSelectionState((sel) => {
      setGlobalSel(sel);
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        window.edsimz?.completeRegionSnip({ canceled: true, displayIdx });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unsubSync?.();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [displayIdx]);

  const clientToGlobalPhys = (clientX: number, clientY: number): { x: number; y: number } => {
    const vw = Math.max(1, window.innerWidth);
    const vh = Math.max(1, window.innerHeight);
    return {
      x: meta.physX + (clientX / vw) * meta.physicalWidth,
      y: meta.physY + (clientY / vh) * meta.physicalHeight,
    };
  };

  const globalPhysRect = useMemo(() => {
    if (!globalSel.active) return null;
    const x = Math.min(globalSel.x1, globalSel.x2);
    const y = Math.min(globalSel.y1, globalSel.y2);
    const width = Math.abs(globalSel.x2 - globalSel.x1);
    const height = Math.abs(globalSel.y2 - globalSel.y1);
    return { x, y, width, height };
  }, [globalSel]);

  // Project global physical selection box onto THIS monitor's local CSS viewport
  const localViewportRect = useMemo(() => {
    if (!globalPhysRect) return null;
    const monLeft = meta.physX;
    const monTop = meta.physY;
    const monRight = meta.physX + meta.physicalWidth;
    const monBottom = meta.physY + meta.physicalHeight;

    const ix1 = Math.max(monLeft, globalPhysRect.x);
    const iy1 = Math.max(monTop, globalPhysRect.y);
    const ix2 = Math.min(monRight, globalPhysRect.x + globalPhysRect.width);
    const iy2 = Math.min(monBottom, globalPhysRect.y + globalPhysRect.height);

    if (ix2 <= ix1 || iy2 <= iy1) return null;

    const vw = Math.max(1, window.innerWidth);
    const vh = Math.max(1, window.innerHeight);
    return {
      x: ((ix1 - monLeft) / Math.max(1, meta.physicalWidth)) * vw,
      y: ((iy1 - monTop) / Math.max(1, meta.physicalHeight)) * vh,
      width: ((ix2 - ix1) / Math.max(1, meta.physicalWidth)) * vw,
      height: ((iy2 - iy1) / Math.max(1, meta.physicalHeight)) * vh,
    };
  }, [globalPhysRect, meta]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) {
      window.edsimz?.completeRegionSnip({ canceled: true, displayIdx });
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = clientToGlobalPhys(e.clientX, e.clientY);
    setDragOriginPhys(pt);
    const nextSel = { active: true, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
    setGlobalSel(nextSel);
    window.edsimz?.syncSnipSelection(nextSel);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOriginPhys) return;
    const pt = clientToGlobalPhys(e.clientX, e.clientY);
    const nextSel = {
      active: true,
      x1: dragOriginPhys.x,
      y1: dragOriginPhys.y,
      x2: pt.x,
      y2: pt.y,
    };
    setGlobalSel(nextSel);
    window.edsimz?.syncSnipSelection(nextSel);
  };

  const handlePointerUp = () => {
    if (!dragOriginPhys) return;
    setDragOriginPhys(null);
    if (!globalPhysRect || globalPhysRect.width < 12 || globalPhysRect.height < 12) {
      const cleared = { active: false, x1: 0, y1: 0, x2: 0, y2: 0 };
      setGlobalSel(cleared);
      window.edsimz?.syncSnipSelection(cleared);
      return;
    }
    window.edsimz?.completeRegionSnip({
      canceled: false,
      mode: 'region',
      displayIdx,
      globalPhysRect: {
        x: Math.round(globalPhysRect.x),
        y: Math.round(globalPhysRect.y),
        width: Math.round(globalPhysRect.width),
        height: Math.round(globalPhysRect.height),
      },
    });
  };

  const handleCaptureFullAllScreens = (e: React.PointerEvent | React.MouseEvent) => {
    e.stopPropagation();
    window.edsimz?.completeRegionSnip({
      canceled: false,
      mode: 'full-all',
      displayIdx,
    });
  };

  const handleCaptureThisDisplay = (e: React.PointerEvent | React.MouseEvent) => {
    e.stopPropagation();
    window.edsimz?.completeRegionSnip({
      canceled: false,
      mode: 'full-display',
      displayIdx,
    });
  };

  const handleCancel = (e: React.PointerEvent | React.MouseEvent) => {
    e.stopPropagation();
    window.edsimz?.completeRegionSnip({ canceled: true, displayIdx });
  };

  return (
    <div
      onPointerEnter={() => window.focus()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onContextMenu={(e) => {
        e.preventDefault();
        window.edsimz?.completeRegionSnip({ canceled: true, displayIdx });
      }}
      className="fixed inset-0 select-none cursor-crosshair overflow-hidden bg-black"
    >
      {freezeUrl && (
        <img
          src={freezeUrl}
          alt=""
          draggable={false}
          className="w-full h-full object-fill pointer-events-none"
        />
      )}

      {/* Dimmed Snipping-Tool Backdrop + Bright Selection Cutout */}
      {!localViewportRect ? (
        <div className="absolute inset-0 bg-[#08080B]/48 pointer-events-none" />
      ) : (
        <div
          style={{
            left: localViewportRect.x,
            top: localViewportRect.y,
            width: localViewportRect.width,
            height: localViewportRect.height,
            boxShadow: '0 0 0 9999px rgba(8, 8, 11, 0.56)',
          }}
          className="absolute border-2 border-[#0A84FF] pointer-events-none"
        >
          {globalPhysRect && (
            <span
              className={`absolute ${
                localViewportRect.y < 36 ? 'top-2 left-2' : '-top-7 left-0'
              } px-2 py-0.5 rounded-md bg-[#18181B] border border-[#36363E] font-mono-code text-[11px] text-[#F5F5F7] whitespace-nowrap`}
            >
              {Math.round(globalPhysRect.width)} × {Math.round(globalPhysRect.height)} px
            </span>
          )}
        </div>
      )}

      {/* Windows Snipping-Tool Style Floating Top Pill Menu */}
      {!globalSel.active && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-5 left-1/2 -translate-x-1/2 p-1.5 rounded-xl bg-[#18181B]/96 border border-[#383842] shadow-2xl text-xs font-medium text-[#F5F5F7] flex items-center gap-1.5 z-20"
        >
          <div
            title="Drag anywhere across your screen(s) to snip a rectangular region"
            className="h-8 px-3 rounded-lg bg-[#2C2C34] border border-[#3F3F48] text-[#F5F5F7] flex items-center gap-1.5"
          >
            <Crop size={15} className="text-[#0A84FF]" />
            <span>Select Area</span>
          </div>

          <button
            type="button"
            onClick={handleCaptureFullAllScreens}
            title={
              meta.totalDisplays > 1
                ? 'Capture a full screenshot across all connected screens'
                : 'Capture a full screenshot of the entire screen'
            }
            className="h-8 px-3 rounded-lg bg-[#0A84FF] hover:bg-[#1E90FF] text-white font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            {meta.totalDisplays > 1 ? <Monitor size={15} /> : <CornersOut size={15} />}
            <span>
              {meta.totalDisplays > 1 ? 'Full Screen (All Screens)' : 'Full Screen'}
            </span>
          </button>

          {meta.totalDisplays > 1 && (
            <button
              type="button"
              onClick={handleCaptureThisDisplay}
              title={`Capture full ${displayLabel}`}
              className="h-8 px-3 rounded-lg bg-[#26262C] hover:bg-[#32323A] border border-[#383842] text-[#E4E4E7] flex items-center gap-1.5 cursor-pointer"
            >
              <Desktop size={14} className="text-[#A1A1AA]" />
              <span>This Screen</span>
            </button>
          )}

          <div className="h-5 w-px bg-[#34343D] mx-0.5" />

          <button
            type="button"
            onClick={handleCancel}
            title="Cancel screenshot (Esc or Right-Click)"
            className="h-8 px-2.5 rounded-lg hover:bg-[#2E2E36] text-[#A1A1AA] hover:text-[#F5F5F7] flex items-center gap-1 cursor-pointer"
          >
            <X size={14} />
            <span className="font-mono-code text-[11px]">Esc</span>
          </button>
        </div>
      )}
    </div>
  );
};
