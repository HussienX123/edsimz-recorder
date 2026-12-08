import React, { useEffect, useMemo, useState } from 'react';

export const RegionSnipOverlay: React.FC = () => {
  const displayIdx = useMemo(() => {
    const parts = window.location.hash.split('/');
    const parsed = Number(parts[2]);
    return Number.isFinite(parsed) ? parsed : 0;
  }, []);

  const [freezeUrl, setFreezeUrl] = useState<string | null>(null);
  const [displayLabel, setDisplayLabel] = useState<string>('Display');
  const [physSize, setPhysSize] = useState<{ w: number; h: number } | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCur, setDragCur] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    window.edsimz?.getSnipFreezeFrame(displayIdx).then((res) => {
      if (res?.dataUrl) {
        setFreezeUrl(res.dataUrl);
        if (res.displayLabel) setDisplayLabel(res.displayLabel);
        if (res.physicalWidth && res.physicalHeight) {
          setPhysSize({ w: res.physicalWidth, h: res.physicalHeight });
        }
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        window.edsimz?.completeRegionSnip({ canceled: true, displayIdx });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [displayIdx]);

  const rect =
    dragStart && dragCur
      ? {
          x: Math.min(dragStart.x, dragCur.x),
          y: Math.min(dragStart.y, dragCur.y),
          width: Math.abs(dragCur.x - dragStart.x),
          height: Math.abs(dragCur.y - dragStart.y),
        }
      : null;

  const physScaleX = physSize ? physSize.w / Math.max(1, window.innerWidth) : 1;
  const physScaleY = physSize ? physSize.h / Math.max(1, window.innerHeight) : 1;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) {
      window.edsimz?.completeRegionSnip({ canceled: true, displayIdx });
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragStart({ x: e.clientX, y: e.clientY });
    setDragCur({ x: e.clientX, y: e.clientY });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart) return;
    setDragCur({ x: e.clientX, y: e.clientY });
  };

  const handlePointerUp = () => {
    if (!rect || rect.width < 10 || rect.height < 10) {
      setDragStart(null);
      setDragCur(null);
      return;
    }
    window.edsimz?.completeRegionSnip({
      canceled: false,
      displayIdx,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    });
  };

  const handleCaptureWholeMonitor = (e: React.PointerEvent | React.MouseEvent) => {
    e.stopPropagation();
    window.edsimz?.completeRegionSnip({
      canceled: false,
      displayIdx,
      x: 0,
      y: 0,
      width: window.innerWidth,
      height: window.innerHeight,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    });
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

      {!rect ? (
        <div className="absolute inset-0 bg-black/40 pointer-events-none" />
      ) : (
        <div
          style={{
            left: rect.x,
            top: rect.y,
            width: rect.width,
            height: rect.height,
            boxShadow: '0 0 0 9999px rgba(10, 10, 12, 0.55)',
          }}
          className="absolute border-2 border-[#0A84FF] pointer-events-none"
        >
          <span className="absolute -top-7 left-0 px-2 py-0.5 rounded-md bg-[#18181B] border border-[#36363E] font-mono-code text-[11px] text-[#F5F5F7] whitespace-nowrap">
            {Math.round(rect.width * physScaleX)} × {Math.round(rect.height * physScaleY)} px
          </span>
        </div>
      )}

      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute top-5 left-1/2 -translate-x-1/2 px-3.5 py-2 rounded-full bg-[#18181B] border border-[#36363E] text-xs font-medium text-[#F5F5F7] flex items-center gap-3 z-20"
      >
        <span className="font-mono-code text-[#A1A1AA]">{displayLabel}</span>
        <span>Drag to snip region</span>
        <button
          type="button"
          onClick={handleCaptureWholeMonitor}
          className="px-3 py-1 rounded-full bg-[#0A84FF] hover:bg-[#1E90FF] text-white text-[11px] font-semibold cursor-pointer"
        >
          Capture Full Display
        </button>
        <span className="text-[#71717A] font-mono-code">Esc</span>
      </div>
    </div>
  );
};
