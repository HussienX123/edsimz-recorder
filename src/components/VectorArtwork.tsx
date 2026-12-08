import React from 'react';

/**
 * Flat, gradient-free Apple-HIG geometric brand mark for EdSimz Recorder:
 * Viewfinder brackets + Record tally circle + crisp geometric vector cursor.
 */
export const EdSimzLogoMark: React.FC<{ size?: number; className?: string }> = ({
  size = 28,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect width="64" height="64" rx="15" fill="#1F1F24" />
    <rect x="1" y="1" width="62" height="62" rx="14" stroke="#34343D" strokeWidth="2" />

    {/* Viewfinder corner brackets (flat crisp strokes) */}
    <path
      d="M14 23V16C14 14.8954 14.8954 14 16 14H23"
      stroke="#E4E4E7"
      strokeWidth="3.2"
      strokeLinecap="round"
    />
    <path
      d="M41 14H48C49.1046 14 50 14.8954 50 16V23"
      stroke="#E4E4E7"
      strokeWidth="3.2"
      strokeLinecap="round"
    />
    <path
      d="M14 41V48C14 49.1046 14.8954 50 16 50H23"
      stroke="#E4E4E7"
      strokeWidth="3.2"
      strokeLinecap="round"
    />

    {/* Flat Record signal disc */}
    <circle cx="26" cy="26" r="8.5" fill="#FF453A" />

    {/* Flat overlapping geometric cursor arrow */}
    <path
      d="M29 27L49 35.2L39.8 38.8L44.2 48.2L39.6 50.3L35.2 40.9L29 47.4V27Z"
      fill="#0A84FF"
    />
    <path
      d="M29 27L49 35.2L39.8 38.8L44.2 48.2L39.6 50.3L35.2 40.9L29 47.4V27Z"
      stroke="#F5F5F7"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Flat architectural vector illustration for Display cards when a live thumbnail is loading.
 */
export const VectorDisplayIllustration: React.FC<{ className?: string }> = ({
  className = '',
}) => (
  <svg
    width="120"
    height="76"
    viewBox="0 0 120 76"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect x="14" y="8" width="92" height="54" rx="7" fill="#1C1C21" stroke="#3A3A44" strokeWidth="2" />
    <rect x="22" y="16" width="32" height="20" rx="3" fill="#27272E" />
    <rect x="58" y="16" width="40" height="8" rx="2" fill="#27272E" />
    <rect x="58" y="28" width="28" height="8" rx="2" fill="#0A84FF" />
    <rect x="22" y="41" width="76" height="13" rx="3" fill="#232329" />
    <path d="M50 62H70L74 70H46L50 62Z" fill="#32323B" />
  </svg>
);

/**
 * Flat vector schematic illustrating decoupled cursor spring & 45% camera cage in the Recorder sidebar.
 */
export const VectorCageDiagram: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    width="100%"
    height="68"
    viewBox="0 0 300 68"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect x="1" y="1" width="298" height="66" rx="10" fill="#18181C" stroke="#2C2C33" />
    {/* 45% Camera Cage dashed frame */}
    <rect
      x="96"
      y="12"
      width="108"
      height="44"
      rx="6"
      fill="#1F1F25"
      stroke="#0A84FF"
      strokeWidth="1.5"
      strokeDasharray="4 3"
    />
    {/* Smooth Bezier trajectory */}
    <path
      d="M24 50C62 50 78 22 128 30C166 36 196 20 268 24"
      stroke="#71717A"
      strokeWidth="1.75"
      strokeLinecap="round"
    />
    <circle cx="148" cy="32" r="4.5" fill="#FF453A" />
    <path d="M151 33L164 38.5L158 40.8L160.8 46.8L157.8 48.1L155 42.1L151 46.2V33Z" fill="#F5F5F7" />
    <text x="16" y="23" fill="#A1A1AA" fontSize="10" fontFamily="system-ui, sans-serif" fontWeight="600">
      Spring Cursor
    </text>
    <text x="214" y="54" fill="#0A84FF" fontSize="10" fontFamily="monospace" fontWeight="600">
      45% Cage
    </text>
  </svg>
);
