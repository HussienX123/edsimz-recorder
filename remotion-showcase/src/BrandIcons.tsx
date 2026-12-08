import React from 'react';
import { interpolate, spring } from 'remotion';

/** Official EdSimz Recorder Flat Architectural Vector Icon */
export const EdSimzAppIcon: React.FC<{ size?: number }> = ({ size = 112 }) => (
  <svg width={size} height={size} viewBox="0 0 1024 1024" fill="none">
    <rect x="64" y="64" width="896" height="896" rx="208" fill="#18181D" />
    <rect
      x="78"
      y="78"
      width="868"
      height="868"
      rx="196"
      stroke="#32323D"
      strokeWidth="24"
    />
    <path
      d="M232 356 V264 C232 246.327 246.327 232 264 232 H356"
      stroke="#0A84FF"
      strokeWidth="44"
      strokeLinecap="round"
    />
    <path
      d="M668 232 H760 C777.673 232 792 246.327 792 264 V356"
      stroke="#0A84FF"
      strokeWidth="44"
      strokeLinecap="round"
    />
    <path
      d="M232 668 V760 C232 777.673 246.327 792 264 792 H356"
      stroke="#0A84FF"
      strokeWidth="44"
      strokeLinecap="round"
    />
    <path
      d="M792 668 V760 C792 777.673 777.673 792 760 792 H668"
      stroke="#0A84FF"
      strokeWidth="44"
      strokeLinecap="round"
    />
    <circle cx="484" cy="484" r="118" fill="#FF453A" />
    <path
      d="M526 516 L768 614 L646 664 L702 778 L636 810 L580 696 L502 776 Z"
      fill="#F5F5F7"
      stroke="#18181D"
      strokeWidth="26"
      strokeLinejoin="round"
    />
  </svg>
);

/** 1. Camtasia Brand Icon (Signature Green Squircle + Bold White Angled 'C' Ribbon) */
export const CamtasiaIcon: React.FC<{ size?: number }> = ({ size = 84 }) => (
  <svg width={size} height={size} viewBox="0 0 120 120" fill="none">
    <rect x="6" y="6" width="108" height="108" rx="26" fill="#23B04B" />
    <path
      d="M79 34H50C38.954 34 30 42.954 30 54V66C30 77.046 38.954 86 50 86H79L67 70H51C47.686 70 45 67.314 45 64V56C45 52.686 47.686 50 51 50H67L79 34Z"
      fill="#FFFFFF"
    />
    <path d="M73 45L92 33V87L73 75V45Z" fill="#FFFFFF" />
  </svg>
);

/** 2. Screen Studio Brand Icon (macOS Violet/Indigo Squircle + Multi-Ring Camera Lens) */
export const ScreenStudioIcon: React.FC<{ size?: number }> = ({ size = 84 }) => (
  <svg width={size} height={size} viewBox="0 0 120 120" fill="none">
    <rect x="6" y="6" width="108" height="108" rx="26" fill="#1C1733" stroke="#6D4AFF" strokeWidth="4" />
    <circle cx="60" cy="60" r="35" fill="#2D235A" stroke="#8B5CF6" strokeWidth="5" />
    <circle cx="60" cy="60" r="22" fill="#5B21B6" />
    <circle cx="60" cy="60" r="11" fill="#DDD6FE" />
    <circle cx="52" cy="51" r="4.5" fill="#FFFFFF" />
    <circle cx="84" cy="34" r="4.5" fill="#EF4444" />
  </svg>
);

/** 3. Loom Brand Icon (Signature Blurple Squircle + 10-Spoke Geometric Sunburst Flower) */
export const LoomIcon: React.FC<{ size?: number }> = ({ size = 84 }) => {
  const spokes = Array.from({ length: 10 }, (_, i) => i * 18);
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" fill="none">
      <rect x="6" y="6" width="108" height="108" rx="26" fill="#625DF5" />
      {spokes.map((deg) => (
        <g key={deg} transform={`rotate(${deg} 60 60)`}>
          <line
            x1="60"
            y1="24"
            x2="60"
            y2="96"
            stroke="#FFFFFF"
            strokeWidth="7.5"
            strokeLinecap="round"
          />
        </g>
      ))}
      <circle cx="60" cy="60" r="14" fill="#625DF5" />
    </svg>
  );
};

/** 4. OBS Studio Brand Icon (Signature Black Disc + White Ring + 3 Curved Pinwheel Blades) */
export const ObsStudioIcon: React.FC<{ size?: number }> = ({ size = 84 }) => (
  <svg width={size} height={size} viewBox="0 0 120 120" fill="none">
    <rect x="6" y="6" width="108" height="108" rx="26" fill="#151518" stroke="#36363F" strokeWidth="3" />
    <circle cx="60" cy="60" r="40" fill="#0D0D10" stroke="#F4F4F6" strokeWidth="5.5" />
    {[0, 120, 240].map((deg) => (
      <g key={deg} transform={`rotate(${deg} 60 60)`}>
        <path
          d="M60 60 C46 49, 43 31, 58 24 C49 35, 55 48, 67 53 C65 57, 62 59, 60 60 Z"
          fill="#FFFFFF"
        />
        <circle cx="57" cy="40" r="10.5" fill="#FFFFFF" />
        <circle cx="62" cy="43" r="8" fill="#0D0D10" />
      </g>
    ))}
  </svg>
);

/** 5. Cursorful Brand Icon (Deep Navy Squircle + Cyan Zoom Ring & White Cursor Arrow) */
export const CursorfulIcon: React.FC<{ size?: number }> = ({ size = 84 }) => (
  <svg width={size} height={size} viewBox="0 0 120 120" fill="none">
    <rect x="6" y="6" width="108" height="108" rx="26" fill="#0D1D33" stroke="#22D3EE" strokeWidth="3.5" />
    <circle cx="56" cy="56" r="28" stroke="#38BDF8" strokeWidth="6" strokeDasharray="115 35" />
    <path
      d="M52 46 L86 60 L71 67 L78 82 L69 86 L62 71 L51 81 Z"
      fill="#FFFFFF"
    />
  </svg>
);

/** Animated Bold Red 'X' Slash drawn over crossed-out competitors */
export const AnimatedRedX: React.FC<{
  frame: number;
  startFrame: number;
  size?: number;
}> = ({ frame, startFrame, size = 108 }) => {
  if (frame < startFrame) return null;
  const p1 = interpolate(frame - startFrame, [0, 6], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const p2 = interpolate(frame - (startFrame + 4), [0, 6], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const len = 114;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      style={{
        position: 'absolute',
        inset: 0,
        margin: 'auto',
        filter: 'drop-shadow(0 6px 18px rgba(255, 59, 48, 0.55))',
        pointerEvents: 'none',
      }}
    >
      <line
        x1="20"
        y1="20"
        x2="100"
        y2="100"
        stroke="#FF3B30"
        strokeWidth="14"
        strokeLinecap="round"
        strokeDasharray={len}
        strokeDashoffset={len * (1 - p1)}
      />
      <line
        x1="100"
        y1="20"
        x2="20"
        y2="100"
        stroke="#FF3B30"
        strokeWidth="14"
        strokeLinecap="round"
        strokeDasharray={len}
        strokeDashoffset={len * (1 - p2)}
      />
    </svg>
  );
};

/** Studio 4K Vector Cursor (Arrow Pointer or Text I-Beam) + Click Ripple */
export const StudioCursorOverlay: React.FC<{
  x: number;
  y: number;
  mode?: 'arrow' | 'ibeam' | 'crosshair';
  clickFrame?: number;
  currentFrame: number;
  scale?: number;
}> = ({ x, y, mode = 'arrow', clickFrame, currentFrame, scale = 1 }) => {
  const sinceClick = clickFrame !== undefined ? currentFrame - clickFrame : -1;
  const showRipple = sinceClick >= 0 && sinceClick <= 26;
  const rippleProgress = showRipple ? sinceClick / 26 : 0;
  const pressSquash =
    sinceClick >= 0 && sinceClick <= 8
      ? 1 - 0.14 * Math.sin((sinceClick / 8) * Math.PI)
      : 1;

  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        pointerEvents: 'none',
        zIndex: 80,
      }}
    >
      {showRipple && (
        <div
          style={{
            position: 'absolute',
            left: -42,
            top: -42,
            width: 84,
            height: 84,
            borderRadius: '50%',
            border: '3px solid #0A84FF',
            backgroundColor: 'rgba(10, 132, 255, 0.16)',
            transform: `scale(${0.25 + rippleProgress * 1.15})`,
            opacity: 1 - rippleProgress,
          }}
        />
      )}

      <div
        style={{
          transform: `scale(${scale * pressSquash})`,
          transformOrigin: mode === 'arrow' ? '4px 4px' : 'center center',
          filter: 'drop-shadow(0 8px 16px rgba(0,0,0,0.52))',
        }}
      >
        {mode === 'ibeam' ? (
          <svg width="28" height="38" viewBox="0 0 28 38" fill="none" style={{ marginLeft: -14, marginTop: -19 }}>
            <path
              d="M8 4 H20 M14 4 V34 M8 34 H20"
              stroke="#111115"
              strokeWidth="6"
              strokeLinecap="round"
            />
            <path
              d="M8 4 H20 M14 4 V34 M8 34 H20"
              stroke="#FFFFFF"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>
        ) : mode === 'crosshair' ? (
          <svg width="34" height="34" viewBox="0 0 34 34" fill="none" style={{ marginLeft: -17, marginTop: -17 }}>
            <line x1="17" y1="2" x2="17" y2="32" stroke="#FFFFFF" strokeWidth="2.5" />
            <line x1="2" y1="17" x2="32" y2="17" stroke="#FFFFFF" strokeWidth="2.5" />
            <circle cx="17" cy="17" r="4" stroke="#0A84FF" strokeWidth="2.5" />
          </svg>
        ) : (
          <svg width="38" height="44" viewBox="0 0 38 44" fill="none">
            <path
              d="M4 3 L33 18.5 L20 23.5 L26.5 36.5 L19.5 40 L13 27 L4 35.5 Z"
              fill="#141418"
              stroke="#FFFFFF"
              strokeWidth="3"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>
    </div>
  );
};

/** Tactile 3D Mechanical Keycap Badge (for F9, Enter, Ctrl + S) */
export const MechanicalKeycap: React.FC<{
  label: string;
  sublabel?: string;
  frame: number;
  pressFrame: number;
  accent?: string;
}> = ({ label, sublabel, frame, pressFrame, accent = '#FF453A' }) => {
  const enter = spring({
    frame: Math.max(0, frame - (pressFrame - 22)),
    fps: 60,
    config: { damping: 14, stiffness: 190 },
  });
  const pressDelta = frame - pressFrame;
  const depressed =
    pressDelta >= 0 && pressDelta <= 12
      ? Math.sin((pressDelta / 12) * Math.PI)
      : 0;

  return (
    <div
      style={{
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 8,
        transform: `scale(${0.85 + 0.15 * enter})`,
        opacity: enter,
      }}
    >
      <div
        style={{
          padding: '0 26px',
          height: 74,
          minWidth: 92,
          borderRadius: 18,
          backgroundColor: depressed > 0.35 ? accent : '#202027',
          border: `2px solid ${depressed > 0.35 ? '#FFFFFF' : '#444452'}`,
          boxShadow: `0 ${Math.round(10 * (1 - depressed * 0.75))}px 0 #0D0D11, 0 18px 36px rgba(0,0,0,0.55)`,
          transform: `translateY(${depressed * 7}px)`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: '"JetBrains Mono", Consolas, monospace',
          fontSize: 28,
          fontWeight: 800,
          color: '#FFFFFF',
          letterSpacing: '-0.02em',
        }}
      >
        {label}
      </div>
      {sublabel && (
        <span
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: '#D4D4D8',
            backgroundColor: '#18181D',
            border: '1px solid #2E2E36',
            padding: '4px 12px',
            borderRadius: 999,
          }}
        >
          {sublabel}
        </span>
      )}
    </div>
  );
};
