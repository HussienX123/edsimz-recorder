import React from 'react';
import {
  AbsoluteFill,
  Easing,
  interpolate,
  Sequence,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {
  AnimatedRedX,
  CamtasiaIcon,
  CursorfulIcon,
  EdSimzAppIcon,
  LoomIcon,
  MechanicalKeycap,
  ObsStudioIcon,
  ScreenStudioIcon,
  StudioCursorOverlay,
} from './BrandIcons';
import { getTypedCharFrames } from './cueSheet.mjs';

const FONT_SANS = '"Inter", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif';
const FONT_MONO = '"JetBrains Mono", "Cascadia Code", Consolas, monospace';

const CHAR_FRAMES = getTypedCharFrames();

function smoothMove(
  frame: number,
  waypoints: Array<[number, number, number]>
): { x: number; y: number } {
  if (frame <= waypoints[0][0]) return { x: waypoints[0][1], y: waypoints[0][2] };
  const last = waypoints[waypoints.length - 1];
  if (frame >= last[0]) return { x: last[1], y: last[2] };

  for (let i = 1; i < waypoints.length; i++) {
    const [t1, x1, y1] = waypoints[i];
    if (frame <= t1) {
      const [t0, x0, y0] = waypoints[i - 1];
      const u = interpolate(frame, [t0, t1], [0, 1], {
        easing: Easing.bezier(0.25, 0.9, 0.28, 1),
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
      return {
        x: x0 + (x1 - x0) * u,
        y: y0 + (y1 - y0) * u,
      };
    }
  }
  return { x: last[1], y: last[2] };
}

/* ==================== ACT 1: COMPETITOR TAKEDOWN ('X') & FREE REVEAL (0..330) ==================== */
const Act1CompetitorTakedown: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const competitors = [
    {
      name: 'Camtasia',
      price: '$180 / yr',
      pain: 'Expensive subscription',
      dealAt: 10,
      slashAt: 84,
      icon: <CamtasiaIcon size={86} />,
    },
    {
      name: 'Screen Studio',
      price: '$229 Paid',
      pain: 'macOS only — no Windows',
      dealAt: 22,
      slashAt: 98,
      icon: <ScreenStudioIcon size={86} />,
    },
    {
      name: 'Loom',
      price: '$15 / mo',
      pain: '5-min free cap & cloud lock-in',
      dealAt: 34,
      slashAt: 112,
      icon: <LoomIcon size={86} />,
    },
    {
      name: 'OBS Studio',
      price: 'Raw Capture',
      pain: 'No auto-zoom • no video editor',
      dealAt: 46,
      slashAt: 126,
      icon: <ObsStudioIcon size={86} />,
    },
    {
      name: 'Cursorful',
      price: 'Paid SaaS',
      pain: 'Paywalled pro exports',
      dealAt: 58,
      slashAt: 140,
      icon: <CursorfulIcon size={86} />,
    },
  ];

  const collapseProgress = interpolate(frame, [174, 194], [0, 1], {
    easing: Easing.inOut(Easing.cubic),
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const heroReveal = spring({
    frame: Math.max(0, frame - 182),
    fps,
    config: { damping: 14, stiffness: 165 },
  });

  const fadeOut = interpolate(frame, [312, 330], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#0C0C0F',
        fontFamily: FONT_SANS,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: fadeOut,
      }}
    >
      {/* Subtle architectural grid lines */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.025) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />

      {/* Phase A: 5 Paid / Bloated Competitors Crossed Out With Bold Red X */}
      {collapseProgress < 0.99 && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 44,
            transform: `scale(${1 - collapseProgress * 0.28}) translateY(${collapseProgress * -40}px)`,
            opacity: 1 - collapseProgress,
          }}
        >
          <div style={{ textAlign: 'center' }}>
            <div
              style={{
                display: 'inline-block',
                padding: '7px 16px',
                borderRadius: 999,
                backgroundColor: '#1E1618',
                border: '1px solid rgba(255, 69, 58, 0.4)',
                color: '#FF6961',
                fontFamily: FONT_MONO,
                fontSize: 15,
                fontWeight: 700,
                letterSpacing: '0.06em',
                marginBottom: 16,
              }}
            >
              TIRED OF PAYWALLS, WATERMARKS &amp; MAC-ONLY TOOLS?
            </div>
            <h1
              style={{
                margin: 0,
                fontSize: 64,
                fontWeight: 800,
                color: '#F5F5F7',
                letterSpacing: '-0.03em',
              }}
            >
              Every screen recorder had a catch.
            </h1>
          </div>

          <div style={{ display: 'flex', gap: 22, alignItems: 'stretch' }}>
            {competitors.map((c) => {
              const deal = spring({
                frame: Math.max(0, frame - c.dealAt),
                fps,
                config: { damping: 14, stiffness: 200 },
              });
              const isSlashed = frame >= c.slashAt;
              const recoil =
                frame >= c.slashAt && frame <= c.slashAt + 10
                  ? Math.sin(((frame - c.slashAt) / 10) * Math.PI) * 6
                  : 0;

              return (
                <div
                  key={c.name}
                  style={{
                    width: 318,
                    padding: '28px 22px',
                    borderRadius: 24,
                    backgroundColor: isSlashed ? '#1A1214' : '#16161B',
                    border: `2px solid ${isSlashed ? '#FF3B30' : '#2C2C36'}`,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 16,
                    transform: `translateY(${(1 - deal) * 48 + recoil}px) scale(${0.88 + 0.12 * deal})`,
                    opacity: frame < c.dealAt ? 0 : 1,
                    position: 'relative',
                    boxShadow: isSlashed
                      ? '0 16px 40px rgba(255, 59, 48, 0.16)'
                      : '0 20px 44px rgba(0, 0, 0, 0.45)',
                  }}
                >
                  <div
                    style={{
                      position: 'relative',
                      width: 112,
                      height: 112,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div
                      style={{
                        opacity: isSlashed ? 0.72 : 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {c.icon}
                    </div>
                    <AnimatedRedX frame={frame} startFrame={c.slashAt} size={112} />
                  </div>

                  <div style={{ textAlign: 'center' }}>
                    <div
                      style={{
                        fontSize: 25,
                        fontWeight: 700,
                        color: isSlashed ? '#A1A1AA' : '#F5F5F7',
                        textDecoration: isSlashed ? 'line-through' : 'none',
                      }}
                    >
                      {c.name}
                    </div>
                    <div
                      style={{
                        marginTop: 6,
                        display: 'inline-block',
                        padding: '4px 12px',
                        borderRadius: 8,
                        backgroundColor: isSlashed ? 'rgba(255,59,48,0.18)' : '#23232B',
                        color: isSlashed ? '#FF6961' : '#E4E4E7',
                        fontFamily: FONT_MONO,
                        fontSize: 15,
                        fontWeight: 700,
                      }}
                    >
                      {c.price}
                    </div>
                    <div
                      style={{
                        marginTop: 10,
                        fontSize: 14,
                        color: '#A1A1AA',
                        lineHeight: 1.35,
                      }}
                    >
                      {c.pain}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Phase B: EdSimz Recorder Hero Reveal as the 100% Free Open-Source Alternative */}
      {frame >= 180 && (
        <div
          style={{
            position: 'absolute',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 24,
            transform: `scale(${0.82 + 0.18 * heroReveal}) translateY(${(1 - heroReveal) * 28}px)`,
            opacity: heroReveal,
          }}
        >
          <div
            style={{
              padding: 16,
              borderRadius: 38,
              backgroundColor: '#15151A',
              border: '2px solid #2E2E3A',
              boxShadow: '0 28px 70px rgba(10, 132, 255, 0.24)',
            }}
          >
            <EdSimzAppIcon size={136} />
          </div>

          <div style={{ textAlign: 'center', maxWidth: 1240 }}>
            <div
              style={{
                fontFamily: FONT_MONO,
                fontSize: 17,
                fontWeight: 700,
                color: '#30D158',
                letterSpacing: '0.08em',
                marginBottom: 10,
              }}
            >
              MEET EDSIMZ RECORDER v1.2
            </div>
            <h2
              style={{
                margin: 0,
                fontSize: 74,
                fontWeight: 800,
                color: '#FFFFFF',
                letterSpacing: '-0.035em',
                lineHeight: 1.06,
              }}
            >
              The 100% Free Alternative.
            </h2>
            <p
              style={{
                margin: '16px 0 0',
                fontSize: 26,
                color: '#A1A1AA',
                fontWeight: 500,
              }}
            >
              Auto-zoom studio recorder, multi-track video &amp; audio editor, and Snipping-Tool
              snapshot studio — built natively for Windows.
            </p>
          </div>

          <div style={{ display: 'flex', gap: 16, marginTop: 8 }}>
            {[
              { label: '$0 Free Forever (MIT)', at: 212, accent: '#30D158' },
              { label: 'Native Windows 10 & 11', at: 226, accent: '#0A84FF' },
              { label: 'Zero Watermarks • 100% Offline', at: 240, accent: '#F5F5F7' },
            ].map((pill) => {
              const p = spring({
                frame: Math.max(0, frame - pill.at),
                fps,
                config: { damping: 14, stiffness: 210 },
              });
              return (
                <div
                  key={pill.label}
                  style={{
                    padding: '12px 24px',
                    borderRadius: 14,
                    backgroundColor: '#191920',
                    border: '1.5px solid #32323E',
                    color: pill.accent,
                    fontFamily: FONT_MONO,
                    fontSize: 18,
                    fontWeight: 700,
                    transform: `scale(${0.86 + 0.14 * p})`,
                    opacity: frame < pill.at ? 0 : p,
                  }}
                >
                  ✓ {pill.label}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};

/* ==================== ACT 2: REAL RECORDER SETUP, SYSTEM AUDIO & F9 HOTKEY (330..630) ==================== */
const Act2RecorderAndF9: React.FC = () => {
  const frame = useCurrentFrame(); // local 0..300 (global 330..630)
  const { fps } = useVideoConfig();
  const globalFrame = frame + 330;

  const winEnter = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 140 },
  });

  const dropdownOpen = globalFrame >= 398 && globalFrame < 452;
  const selectedCustomSysAudio = globalFrame >= 449;
  const f9Pressed = globalFrame >= 515;

  const hudSpring = spring({
    frame: Math.max(0, globalFrame - 522),
    fps,
    config: { damping: 14, stiffness: 185 },
  });

  const cursorPos = smoothMove(globalFrame, [
    [335, 920, 560],
    [396, 1465, 588],
    [445, 1465, 668],
    [505, 1430, 868],
  ]);

  const fadeOut = interpolate(frame, [282, 300], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#0B0B0E',
        fontFamily: FONT_SANS,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: fadeOut,
      }}
    >
      {/* Top Step Callout */}
      <div
        style={{
          position: 'absolute',
          top: 34,
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          padding: '10px 22px',
          borderRadius: 999,
          backgroundColor: '#18181E',
          border: '1px solid #30303B',
        }}
      >
        <span style={{ color: '#0A84FF', fontFamily: FONT_MONO, fontWeight: 700, fontSize: 15 }}>
          STEP 01
        </span>
        <span style={{ color: '#F5F5F7', fontSize: 18, fontWeight: 600 }}>
          Multi-Monitor Physical DPI Capture • Selectable System Audio • Press F9 Like OBS
        </span>
      </div>

      {/* Authentic EdSimz Recorder Desktop Window */}
      <div
        style={{
          width: 1580,
          height: 860,
          marginTop: 48,
          borderRadius: 20,
          backgroundColor: '#111113',
          border: '1.5px solid #2E2E36',
          boxShadow: '0 36px 90px rgba(0,0,0,0.68)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          transform: `scale(${0.92 + 0.08 * winEnter - (f9Pressed ? 0.03 * hudSpring : 0)})`,
          opacity: f9Pressed ? 1 - hudSpring * 0.25 : winEnter,
        }}
      >
        {/* App Header */}
        <div
          style={{
            height: 54,
            padding: '0 24px',
            backgroundColor: '#18181B',
            borderBottom: '1px solid #2E2E34',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <EdSimzAppIcon size={28} />
            <span style={{ color: '#F5F5F7', fontSize: 15, fontWeight: 700 }}>
              EdSimz Recorder
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              padding: 3,
              borderRadius: 10,
              backgroundColor: '#222226',
              border: '1px solid #2E2E34',
              gap: 4,
            }}
          >
            {['Record', 'Editor', 'Snapshots'].map((t, i) => (
              <div
                key={t}
                style={{
                  padding: '6px 18px',
                  borderRadius: 7,
                  backgroundColor: i === 0 ? '#34343B' : 'transparent',
                  color: i === 0 ? '#F5F5F7' : '#A1A1AA',
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                {t}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            {['Open Demo', 'Open Video', '⚙ Shortcuts'].map((btn) => (
              <div
                key={btn}
                style={{
                  padding: '6px 14px',
                  borderRadius: 8,
                  backgroundColor: '#26262B',
                  border: '1px solid #34343B',
                  color: '#E4E4E7',
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {btn}
              </div>
            ))}
          </div>
        </div>

        {/* Two-Column Body */}
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 410px' }}>
          {/* Left Display Grid */}
          <div style={{ padding: 32, display: 'flex', flexDirection: 'column', gap: 22 }}>
            <div>
              <div style={{ fontSize: 22, fontWeight: 700, color: '#F5F5F7' }}>
                Choose a Display or Window
              </div>
              <div style={{ fontSize: 14, color: '#A1A1AA', marginTop: 4 }}>
                Per-Monitor-V2 cursor-free capture (-draw_mouse 0) — zero duplicate OS mouse.
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 18 }}>
              {[
                {
                  title: 'Display 1 • Primary',
                  res: '1920×1080',
                  selected: true,
                  accent: '#0A84FF',
                  label: 'VS Code + Browser',
                },
                {
                  title: 'Display 2 • Mi Monitor',
                  res: '1920×1080',
                  selected: false,
                  accent: '#30D158',
                  label: 'Terminal & Docs',
                },
                {
                  title: 'All Displays • Combined',
                  res: '3840×1080',
                  selected: false,
                  accent: '#FFD60A',
                  label: 'Panoramic Dual-Screen',
                },
              ].map((d) => (
                <div
                  key={d.title}
                  style={{
                    padding: 14,
                    borderRadius: 16,
                    backgroundColor: d.selected ? '#1D2430' : '#18181B',
                    border: `2px solid ${d.selected ? '#0A84FF' : '#2E2E34'}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div
                    style={{
                      height: 175,
                      borderRadius: 11,
                      backgroundColor: '#111115',
                      border: '1px solid #2A2A33',
                      position: 'relative',
                      padding: 16,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span
                      style={{
                        alignSelf: 'flex-start',
                        padding: '3px 9px',
                        borderRadius: 6,
                        backgroundColor: '#1E1E24',
                        border: '1px solid #363640',
                        color: '#E4E4E7',
                        fontSize: 11,
                        fontWeight: 600,
                      }}
                    >
                      Display
                    </span>

                    <div
                      style={{
                        height: 68,
                        borderRadius: 8,
                        backgroundColor: '#1A1E29',
                        border: `1px solid ${d.accent}55`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#D4D4D8',
                        fontFamily: FONT_MONO,
                        fontSize: 13,
                      }}
                    >
                      {d.label}
                    </div>

                    <span
                      style={{
                        alignSelf: 'flex-end',
                        padding: '3px 8px',
                        borderRadius: 6,
                        backgroundColor: '#18181D',
                        border: '1px solid #34343D',
                        color: d.accent,
                        fontFamily: FONT_MONO,
                        fontSize: 12,
                        fontWeight: 700,
                      }}
                    >
                      {d.res}
                    </span>
                  </div>

                  <div style={{ fontSize: 14, fontWeight: 600, color: '#F5F5F7' }}>{d.title}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Capture Settings Sidebar */}
          <div
            style={{
              borderLeft: '1px solid #2E2E34',
              backgroundColor: '#18181B',
              padding: 26,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              position: 'relative',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#F5F5F7' }}>
                Capture Settings
              </div>

              {[
                { label: 'Camera Overlay', val: 'HD Webcam (Squircle PiP)' },
                { label: 'Microphone', val: 'Studio Condenser Mic (48 kHz)' },
              ].map((row) => (
                <div key={row.label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#A1A1AA' }}>
                    {row.label}
                  </span>
                  <div
                    style={{
                      height: 40,
                      padding: '0 14px',
                      borderRadius: 10,
                      backgroundColor: '#222226',
                      border: '1px solid #32323A',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      color: '#F5F5F7',
                      fontSize: 13,
                    }}
                  >
                    <span>{row.val}</span>
                    <span style={{ color: '#71717A' }}>▾</span>
                  </div>
                </div>
              ))}

              {/* Selectable System Audio Source Dropdown */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, position: 'relative' }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#30D158' }}>
                  System Audio Source (WASAPI Loopback)
                </span>
                <div
                  style={{
                    height: 42,
                    padding: '0 14px',
                    borderRadius: 10,
                    backgroundColor: '#222226',
                    border: `2px solid ${dropdownOpen || selectedCustomSysAudio ? '#0A84FF' : '#32323A'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    color: '#FFFFFF',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  <span>
                    {selectedCustomSysAudio
                      ? 'Speakers (Realtek Audio) • Loopback'
                      : 'Default System Output'}
                  </span>
                  <span style={{ color: '#0A84FF' }}>▾</span>
                </div>

                {dropdownOpen && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 72,
                      left: 0,
                      right: 0,
                      borderRadius: 12,
                      backgroundColor: '#1E1E24',
                      border: '1.5px solid #0A84FF',
                      boxShadow: '0 20px 44px rgba(0,0,0,0.7)',
                      padding: 6,
                      zIndex: 40,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    {[
                      'Default Output (Speakers)',
                      'Speakers (Realtek Audio) • Loopback',
                      'Mi Monitor (NVIDIA High Definition Audio)',
                      'Headphones (Oculus Virtual Audio)',
                    ].map((opt, idx) => (
                      <div
                        key={opt}
                        style={{
                          padding: '8px 12px',
                          borderRadius: 8,
                          backgroundColor: idx === 1 ? '#0A84FF' : 'transparent',
                          color: '#F5F5F7',
                          fontSize: 12.5,
                          fontWeight: idx === 1 ? 700 : 500,
                        }}
                      >
                        {opt}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div
                style={{
                  padding: 14,
                  borderRadius: 12,
                  backgroundColor: '#222226',
                  border: '1px solid #2E2E34',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span style={{ fontSize: 13, color: '#E4E4E7', fontWeight: 600 }}>Frame Rate</span>
                <span
                  style={{
                    padding: '4px 12px',
                    borderRadius: 7,
                    backgroundColor: '#32323A',
                    color: '#30D158',
                    fontFamily: FONT_MONO,
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  60 fps
                </span>
              </div>
            </div>

            {/* Bottom Start Recording + Screenshot Buttons */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10 }}>
                <div
                  style={{
                    height: 50,
                    borderRadius: 13,
                    backgroundColor: '#FF453A',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                    color: '#FFFFFF',
                    fontSize: 15,
                    fontWeight: 700,
                  }}
                >
                  <div
                    style={{
                      width: 11,
                      height: 11,
                      borderRadius: '50%',
                      backgroundColor: '#FFFFFF',
                    }}
                  />
                  <span>Start Recording</span>
                </div>
                <div
                  style={{
                    height: 50,
                    padding: '0 18px',
                    borderRadius: 13,
                    backgroundColor: '#26262B',
                    border: '1px solid #383842',
                    display: 'flex',
                    alignItems: 'center',
                    color: '#F5F5F7',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  Screenshot
                </div>
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontFamily: FONT_MONO,
                  fontSize: 12,
                  color: '#A1A1AA',
                }}
              >
                <span>Rec/Stop: F9</span>
                <span style={{ color: '#0A84FF' }}>Edit Shortcuts</span>
                <span>Shot: Alt+Shift+C</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Tactile 3D F9 Keycap Trigger + Floating Recording Pill HUD */}
      {globalFrame >= 492 && (
        <div
          style={{
            position: 'absolute',
            bottom: 66,
            left: 140,
            display: 'flex',
            alignItems: 'center',
            gap: 24,
            zIndex: 60,
          }}
        >
          <MechanicalKeycap
            label="F9"
            sublabel="OBS-Style Start / Stop Hotkey"
            frame={globalFrame}
            pressFrame={515}
          />

          {f9Pressed && (
            <div
              style={{
                height: 64,
                padding: '0 26px',
                borderRadius: 999,
                backgroundColor: '#18181D',
                border: '2px solid #FF453A',
                boxShadow: '0 22px 50px rgba(0,0,0,0.75)',
                display: 'flex',
                alignItems: 'center',
                gap: 16,
                transform: `scale(${0.85 + 0.15 * hudSpring})`,
                opacity: hudSpring,
              }}
            >
              <div
                style={{
                  width: 13,
                  height: 13,
                  borderRadius: '50%',
                  backgroundColor: '#FF453A',
                }}
              />
              <span
                style={{
                  fontFamily: FONT_MONO,
                  fontSize: 20,
                  fontWeight: 700,
                  color: '#FFFFFF',
                }}
              >
                00:0{Math.min(9, Math.floor((globalFrame - 515) / 15))}
              </span>
              <span style={{ color: '#A1A1AA', fontSize: 15, fontWeight: 600 }}>
                Display 1 • 60 fps Cursor-Free
              </span>
            </div>
          )}
        </div>
      )}

      <StudioCursorOverlay
        x={cursorPos.x}
        y={cursorPos.y}
        currentFrame={globalFrame}
        clickFrame={globalFrame >= 448 ? 449 : 398}
        scale={1.08}
      />
    </AbsoluteFill>
  );
};

/* ==================== ACT 3: SMART INPUT-FIELD AUTO-ZOOM & VECTOR CURSOR (630..1060) ==================== */
const Act3SmartInputZoom: React.FC = () => {
  const frame = useCurrentFrame(); // local 0..430 (global 630..1060)
  const { fps } = useVideoConfig();
  const globalFrame = frame + 630;

  // Smart Auto-Zoom springs to 2.22x onto the input field center (960, 365) and HOLDS STEADY during typing!
  const zoomIn = spring({
    frame: Math.max(0, globalFrame - 680),
    fps,
    config: { damping: 17, stiffness: 120 },
  });
  const zoomOut = spring({
    frame: Math.max(0, globalFrame - 1002),
    fps,
    config: { damping: 17, stiffness: 120 },
  });
  const activeZoomAmount = Math.max(0, zoomIn - zoomOut);
  const cameraScale = 1 + 0.62 * activeZoomAmount;

  // Center the input box + typed command cleanly inside the 1080p viewport without clipping edges
  const panY = interpolate(activeZoomAmount, [0, 1], [0, 74]);
  const panX = interpolate(activeZoomAmount, [0, 1], [0, 48]);

  // Cursor clicks input at f=678, then nudges FAR ASIDE at f=715..740 while camera stays LOCKED on the input!
  const cursorPos = smoothMove(globalFrame, [
    [635, 420, 740],
    [676, 730, 395],
    [706, 730, 395],
    [742, 1340, 650],
    [995, 1340, 650],
  ]);
  const isIBeam = globalFrame >= 668 && globalFrame <= 716;

  // Count how many characters have been typed at current globalFrame
  let typedCount = 0;
  for (const item of CHAR_FRAMES) {
    if (globalFrame >= item.frame) typedCount = item.index + 1;
  }
  const typedText = CHAR_FRAMES.slice(0, typedCount)
    .map((c) => c.char)
    .join('');
  const enterPressed = globalFrame >= 954;

  const fadeOut = interpolate(frame, [412, 430], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        background:
          'radial-gradient(circle at 18% 20%, #3B1D70 0%, transparent 52%), radial-gradient(circle at 82% 78%, #0A5C99 0%, transparent 55%), linear-gradient(135deg, #0E1020 0%, #17132E 100%)',
        fontFamily: FONT_SANS,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        opacity: fadeOut,
      }}
    >
      {/* Zoomed Camera Stage */}
      <div
        style={{
          width: 1920,
          height: 1080,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transform: `scale(${cameraScale}) translate(${panX}px, ${panY}px)`,
          transformOrigin: '42% 42%',
        }}
      >
        {/* Recorded Application Card inside Studio Frame */}
        <div
          style={{
            width: 1480,
            height: 820,
            borderRadius: 22,
            backgroundColor: '#121318',
            border: '1.5px solid rgba(255,255,255,0.16)',
            boxShadow: '0 40px 100px rgba(0,0,0,0.65)',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* macOS Dark Studio Window Chrome */}
          <div
            style={{
              height: 46,
              padding: '0 20px',
              backgroundColor: '#1A1B22',
              borderBottom: '1px solid #2A2C37',
              display: 'flex',
              alignItems: 'center',
              gap: 9,
            }}
          >
            <div style={{ width: 12, height: 12, borderRadius: '50%', backgroundColor: '#FF5F57' }} />
            <div style={{ width: 12, height: 12, borderRadius: '50%', backgroundColor: '#FEBC2E' }} />
            <div style={{ width: 12, height: 12, borderRadius: '50%', backgroundColor: '#28C840' }} />
            <span
              style={{
                marginLeft: 'auto',
                marginRight: 'auto',
                color: '#A1A1AA',
                fontFamily: FONT_MONO,
                fontSize: 13,
              }}
            >
              EdSimz Build Console — Single Crisp Vector Cursor
            </span>
          </div>

          {/* Recorded App Content */}
          <div style={{ padding: 48, display: 'flex', flexDirection: 'column', gap: 32 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 26, fontWeight: 700, color: '#F5F5F7' }}>
                  Command &amp; Release Pipeline
                </div>
                <div style={{ fontSize: 15, color: '#A1A1AA', marginTop: 4 }}>
                  Click any input field — Smart Auto-Zoom locks onto the text box while you type.
                </div>
              </div>

              {enterPressed && (
                <div
                  style={{
                    padding: '10px 20px',
                    borderRadius: 12,
                    backgroundColor: 'rgba(48, 209, 88, 0.16)',
                    border: '1.5px solid #30D158',
                    color: '#30D158',
                    fontFamily: FONT_MONO,
                    fontSize: 15,
                    fontWeight: 700,
                  }}
                >
                  ✓ 4K 60.0 fps Pipeline Ready
                </div>
              )}
            </div>

            {/* TARGET INPUT FIELD */}
            <div
              style={{
                padding: '22px 26px',
                borderRadius: 16,
                backgroundColor: '#181A22',
                border:
                  globalFrame >= 678
                    ? '2.5px solid #0A84FF'
                    : '1.5px solid #2E3140',
                boxShadow:
                  globalFrame >= 678 ? '0 0 0 6px rgba(10, 132, 255, 0.16)' : 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  fontFamily: FONT_MONO,
                  fontSize: 22,
                  fontWeight: 600,
                }}
              >
                <span style={{ color: '#0A84FF' }}>&gt;</span>
                {typedCount > 0 ? (
                  <span style={{ color: '#FFFFFF' }}>
                    {typedText}
                    {!enterPressed && (
                      <span
                        style={{
                          display: 'inline-block',
                          width: 3,
                          height: 26,
                          backgroundColor: '#0A84FF',
                          marginLeft: 3,
                          verticalAlign: 'middle',
                        }}
                      />
                    )}
                  </span>
                ) : (
                  <span style={{ color: '#71717A' }}>
                    Type export command or search parameters…
                  </span>
                )}
              </div>

              <span
                style={{
                  padding: '5px 12px',
                  borderRadius: 8,
                  backgroundColor: '#222634',
                  color: '#7CC0FF',
                  fontFamily: FONT_MONO,
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                {globalFrame >= 682 ? '2.20× INPUT FOCUS LOCKED' : 'INPUT'}
              </span>
            </div>

            {/* Metric Cards Below */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 22 }}>
              {[
                { label: 'OS Cursor in Video', val: 'Hidden (0 Ghost)', col: '#30D158' },
                { label: 'Lookahead Spring', val: '0.0 ms Click Lag', col: '#0A84FF' },
                { label: 'Typing Camera Drift', val: '0.0 px (Locked)', col: '#64D2FF' },
              ].map((m) => (
                <div
                  key={m.label}
                  style={{
                    padding: 26,
                    borderRadius: 16,
                    backgroundColor: '#171922',
                    border: '1px solid #282B38',
                  }}
                >
                  <div style={{ fontSize: 14, color: '#A1A1AA', fontWeight: 600 }}>{m.label}</div>
                  <div
                    style={{
                      marginTop: 12,
                      fontSize: 28,
                      fontFamily: FONT_MONO,
                      fontWeight: 800,
                      color: m.col,
                    }}
                  >
                    {m.val}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Single Crisp Vector Cursor inside the Zoomed Stage */}
        <StudioCursorOverlay
          x={cursorPos.x}
          y={cursorPos.y}
          mode={isIBeam ? 'ibeam' : 'arrow'}
          clickFrame={678}
          currentFrame={globalFrame}
          scale={1.05}
        />
      </div>

      {/* Screen-Space HUD Badges Explaining the Smart Input Auto-Zoom */}
      <div
        style={{
          position: 'absolute',
          bottom: 38,
          padding: '12px 24px',
          borderRadius: 999,
          backgroundColor: 'rgba(20, 20, 26, 0.94)',
          border: '1.5px solid #383846',
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          boxShadow: '0 16px 40px rgba(0,0,0,0.55)',
        }}
      >
        <span style={{ color: '#30D158', fontFamily: FONT_MONO, fontWeight: 700, fontSize: 15 }}>
          SMART AUTO-ZOOM
        </span>
        <span style={{ color: '#F5F5F7', fontSize: 17, fontWeight: 600 }}>
          Detects input fields &amp; holds focus steady while typing — even when you move the mouse
          aside.
        </span>
      </div>
    </AbsoluteFill>
  );
};

/* ==================== ACT 4: MULTI-TRACK EDITOR, GRADIENTS & ON-SCREEN TEXT (1060..1430) ==================== */
const Act4StudioEditor: React.FC = () => {
  const frame = useCurrentFrame(); // local 0..370 (global 1060..1430)
  const { fps } = useVideoConfig();
  const globalFrame = frame + 1060;

  const backdrops = [
    'radial-gradient(circle at 20% 20%, #4C1D95 0%, transparent 55%), radial-gradient(circle at 80% 80%, #0284C7 0%, transparent 55%), #0F1021',
    'linear-gradient(135deg, #2E1065 0%, #EA580C 55%, #FACC15 100%)',
    'linear-gradient(135deg, #09131C 0%, #155E75 52%, #22D3EE 100%)',
  ];
  const activeBgIdx = globalFrame >= 1220 ? 2 : globalFrame >= 1175 ? 1 : 0;

  const showTextOverlay = globalFrame >= 1274;
  const textPop = spring({
    frame: Math.max(0, globalFrame - 1274),
    fps,
    config: { damping: 13, stiffness: 190 },
  });

  const playheadPct = interpolate(frame, [10, 355], [14, 84], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const cursorPos = smoothMove(globalFrame, [
    [1070, 960, 500],
    [1128, 1605, 255],
    [1173, 1685, 255],
    [1218, 1765, 255],
    [1270, 1525, 765],
    [1340, 760, 235],
  ]);

  const clickAt =
    globalFrame >= 1270
      ? 1272
      : globalFrame >= 1218
        ? 1220
        : globalFrame >= 1173
          ? 1175
          : 1130;

  const fadeOut = interpolate(frame, [352, 370], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#111113',
        fontFamily: FONT_SANS,
        display: 'flex',
        flexDirection: 'column',
        opacity: fadeOut,
      }}
    >
      {/* Top Studio Editor Bar */}
      <div
        style={{
          height: 54,
          padding: '0 24px',
          backgroundColor: '#18181B',
          borderBottom: '1px solid #2E2E34',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <EdSimzAppIcon size={28} />
          <span style={{ color: '#F5F5F7', fontSize: 15, fontWeight: 700 }}>
            EdSimz Recorder
          </span>
          <span style={{ color: '#52525B' }}>/</span>
          <span style={{ color: '#A1A1AA', fontSize: 14, fontFamily: FONT_MONO }}>
            Product-Launch-Demo
          </span>
        </div>

        <div
          style={{
            display: 'flex',
            padding: 3,
            borderRadius: 10,
            backgroundColor: '#222226',
            border: '1px solid #2E2E34',
            gap: 4,
          }}
        >
          {['Record', 'Editor', 'Snapshots'].map((t, i) => (
            <div
              key={t}
              style={{
                padding: '6px 18px',
                borderRadius: 7,
                backgroundColor: i === 1 ? '#34343B' : 'transparent',
                color: i === 1 ? '#F5F5F7' : '#A1A1AA',
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              {t}
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <div
            style={{
              padding: '6px 14px',
              borderRadius: 8,
              backgroundColor: '#26262B',
              border: '1px solid #34343B',
              color: '#D4D4D8',
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            ⚙ Shortcuts
          </div>
          <div
            style={{
              padding: '6px 16px',
              borderRadius: 8,
              backgroundColor: '#0A84FF',
              color: '#FFFFFF',
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            Export 4K 60fps
          </div>
        </div>
      </div>

      {/* Center Split: Preview Stage + Right Inspector */}
      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 390px', minHeight: 0 }}>
        {/* Video Compositor Viewport */}
        <div
          style={{
            padding: 28,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#111114',
          }}
        >
          <div
            style={{
              width: '100%',
              height: '100%',
              borderRadius: 20,
              background: backdrops[activeBgIdx],
              padding: 44,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
              boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.12)',
            }}
          >
            {/* Inner Framed Window */}
            <div
              style={{
                width: '88%',
                height: '84%',
                borderRadius: 16,
                backgroundColor: '#14161D',
                border: '1px solid rgba(255,255,255,0.18)',
                boxShadow: '0 30px 70px rgba(0,0,0,0.6)',
                padding: 28,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ width: 11, height: 11, borderRadius: '50%', backgroundColor: '#FF5F57' }} />
                <div style={{ width: 11, height: 11, borderRadius: '50%', backgroundColor: '#FEBC2E' }} />
                <div style={{ width: 11, height: 11, borderRadius: '50%', backgroundColor: '#28C840' }} />
              </div>

              <div
                style={{
                  padding: '18px 22px',
                  borderRadius: 12,
                  backgroundColor: '#1C1F2B',
                  border: '1.5px solid #0A84FF',
                  fontFamily: FONT_MONO,
                  fontSize: 19,
                  color: '#FFFFFF',
                }}
              >
                &gt; edsimz export --4k --60fps --no-watermark
              </div>

              <div style={{ display: 'flex', gap: 14 }}>
                <div style={{ flex: 1, height: 84, borderRadius: 12, backgroundColor: '#1B1E28' }} />
                <div style={{ flex: 1, height: 84, borderRadius: 12, backgroundColor: '#1B1E28' }} />
                <div style={{ flex: 1, height: 84, borderRadius: 12, backgroundColor: '#1B1E28' }} />
              </div>
            </div>

            {/* Draggable On-Screen Text Callout Layer */}
            {showTextOverlay && (
              <div
                style={{
                  position: 'absolute',
                  top: 66,
                  padding: '14px 28px',
                  borderRadius: 999,
                  backgroundColor: 'rgba(17, 17, 22, 0.9)',
                  border: '2px solid #FFD60A',
                  boxShadow: '0 20px 44px rgba(0,0,0,0.55)',
                  color: '#FFFFFF',
                  fontSize: 26,
                  fontWeight: 800,
                  letterSpacing: '-0.02em',
                  transform: `scale(${textPop})`,
                }}
              >
                Free Screen Studio + Multi-Track Editor for Windows
              </div>
            )}
          </div>
        </div>

        {/* Right Flat Apple-HIG Inspector */}
        <div
          style={{
            borderLeft: '1px solid #2E2E34',
            backgroundColor: '#18181B',
            padding: 22,
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(5, 1fr)',
              padding: 3,
              borderRadius: 9,
              backgroundColor: '#222226',
              border: '1px solid #2E2E34',
              fontSize: 12,
              fontWeight: 600,
              textAlign: 'center',
            }}
          >
            {['Frame', 'Text', 'Cursor', 'Audio', 'Export'].map((t, idx) => (
              <div
                key={t}
                style={{
                  padding: '6px 0',
                  borderRadius: 6,
                  backgroundColor: idx === 0 ? '#34343C' : 'transparent',
                  color: idx === 0 ? '#FFFFFF' : '#A1A1AA',
                }}
              >
                {t}
              </div>
            ))}
          </div>

          <div style={{ fontSize: 12, fontWeight: 700, color: '#A1A1AA', letterSpacing: '0.05em' }}>
            STUDIO GRADIENT &amp; MESH BACKDROPS
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
            {backdrops.map((bg, idx) => (
              <div
                key={idx}
                style={{
                  height: 64,
                  borderRadius: 12,
                  background: bg,
                  border: activeBgIdx === idx ? '2.5px solid #FFFFFF' : '1px solid #363640',
                }}
              />
            ))}
          </div>

          <div
            style={{
              padding: 16,
              borderRadius: 14,
              backgroundColor: '#222226',
              border: '1px solid #2E2E34',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              fontSize: 13,
              color: '#E4E4E7',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Vector Studio Cursor</span>
              <span style={{ color: '#30D158', fontFamily: FONT_MONO, fontWeight: 700 }}>
                Enabled (Default)
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Padding &amp; Shadow</span>
              <span style={{ color: '#A1A1AA', fontFamily: FONT_MONO }}>8% • 68%</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Window Chrome</span>
              <span style={{ color: '#A1A1AA', fontFamily: FONT_MONO }}>macOS Dark</span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Non-Linear Multi-Track Timeline (Video, Zooms, Text, System Audio, Mic) */}
      <div
        style={{
          height: 280,
          borderTop: '1px solid #2E2E34',
          backgroundColor: '#18181B',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Timeline Toolbar */}
        <div
          style={{
            height: 44,
            padding: '0 20px',
            borderBottom: '1px solid #2E2E34',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', gap: 10 }}>
            {['✂ Split Clip', '1×', '1.5×', '2×'].map((b, i) => (
              <div
                key={b}
                style={{
                  padding: '5px 12px',
                  borderRadius: 7,
                  backgroundColor: i === 1 ? '#0A84FF' : '#26262B',
                  color: '#F5F5F7',
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {b}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <div
              style={{
                padding: '5px 14px',
                borderRadius: 7,
                backgroundColor: showTextOverlay ? '#3A3216' : '#26262B',
                border: `1.5px solid ${showTextOverlay ? '#FFD60A' : '#383842'}`,
                color: '#FFD60A',
                fontSize: 12.5,
                fontWeight: 700,
              }}
            >
              + Add Text (T)
            </div>
            <div
              style={{
                padding: '5px 14px',
                borderRadius: 7,
                backgroundColor: '#26262B',
                border: '1px solid #383842',
                color: '#E4E4E7',
                fontSize: 12.5,
                fontWeight: 600,
              }}
            >
              ♪ Add Audio
            </div>
            <div
              style={{
                padding: '5px 14px',
                borderRadius: 7,
                backgroundColor: '#0A84FF',
                color: '#FFFFFF',
                fontSize: 12.5,
                fontWeight: 700,
              }}
            >
              + Add Zoom (Z)
            </div>
          </div>
        </div>

        {/* Multi-Track Lanes */}
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '180px 1fr' }}>
          <div
            style={{
              borderRight: '1px solid #2E2E34',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              fontSize: 12.5,
              fontWeight: 600,
              color: '#E4E4E7',
            }}
          >
            <div style={{ height: 36, display: 'flex', alignItems: 'center' }}>🎬 Video</div>
            <div style={{ height: 34, display: 'flex', alignItems: 'center', color: '#7CC0FF' }}>
              🔍 Zooms
            </div>
            <div style={{ height: 34, display: 'flex', alignItems: 'center', color: '#FFD60A' }}>
              T On-Screen Text
            </div>
            <div style={{ height: 36, display: 'flex', alignItems: 'center', color: '#30D158' }}>
              🔊 System Audio
            </div>
            <div style={{ height: 36, display: 'flex', alignItems: 'center', color: '#64D2FF' }}>
              🎙 Microphone
            </div>
          </div>

          <div style={{ position: 'relative', padding: '12px 18px', backgroundColor: '#141417', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {/* Video Lane */}
            <div style={{ height: 36, display: 'flex', gap: 6 }}>
              <div style={{ flex: 1, borderRadius: 8, backgroundColor: '#242934', border: '1.5px solid #0A84FF', padding: '0 14px', display: 'flex', alignItems: 'center', color: '#E4E4E7', fontSize: 12 }}>
                Clip 1 (00:00–00:14)
              </div>
              <div style={{ flex: 1, borderRadius: 8, backgroundColor: '#222228', border: '1px solid #363640', padding: '0 14px', display: 'flex', alignItems: 'center', color: '#E4E4E7', fontSize: 12 }}>
                Clip 2 (00:14–00:31) • 1.25×
              </div>
            </div>

            {/* Zooms Lane */}
            <div style={{ height: 34, position: 'relative', borderRadius: 8, backgroundColor: '#1A1A20' }}>
              <div style={{ position: 'absolute', left: '14%', width: '34%', top: 3, bottom: 3, borderRadius: 6, backgroundColor: '#0A84FF', color: '#FFFFFF', fontFamily: FONT_MONO, fontSize: 11.5, fontWeight: 700, display: 'flex', alignItems: 'center', padding: '0 12px' }}>
                2.20× Input
              </div>
              <div style={{ position: 'absolute', left: '58%', width: '24%', top: 3, bottom: 3, borderRadius: 6, backgroundColor: '#183049', border: '1px solid #0A84FF', color: '#B8DCFF', fontFamily: FONT_MONO, fontSize: 11.5, fontWeight: 700, display: 'flex', alignItems: 'center', padding: '0 12px' }}>
                1.95× Follow
              </div>
            </div>

            {/* On-Screen Text Lane */}
            <div style={{ height: 34, position: 'relative', borderRadius: 8, backgroundColor: '#1A1A20' }}>
              {showTextOverlay && (
                <div style={{ position: 'absolute', left: '38%', width: '42%', top: 3, bottom: 3, borderRadius: 6, backgroundColor: '#3D3210', border: '1.5px solid #FFD60A', color: '#FFE566', fontSize: 11.5, fontWeight: 700, display: 'flex', alignItems: 'center', padding: '0 12px' }}>
                  T Free Screen Studio + Multi-Track Editor
                </div>
              )}
            </div>

            {/* System Audio Waveform Lane */}
            <div style={{ height: 36, borderRadius: 8, backgroundColor: '#16241B', border: '1px solid #30D15855', display: 'flex', alignItems: 'center', gap: 4, padding: '0 12px' }}>
              {Array.from({ length: 72 }, (_, idx) => {
                const h = 24 + 68 * Math.abs(Math.sin(idx * 0.43) * Math.cos(idx * 0.19));
                return (
                  <div
                    key={idx}
                    style={{
                      flex: 1,
                      height: `${h}%`,
                      borderRadius: 2,
                      backgroundColor: '#30D158',
                      opacity: (idx / 72) * 100 <= playheadPct ? 0.95 : 0.35,
                    }}
                  />
                );
              })}
            </div>

            {/* Mic Audio Waveform Lane */}
            <div style={{ height: 36, borderRadius: 8, backgroundColor: '#15222B', border: '1px solid #64D2FF55', display: 'flex', alignItems: 'center', gap: 4, padding: '0 12px' }}>
              {Array.from({ length: 72 }, (_, idx) => {
                const h = 20 + 72 * Math.abs(Math.cos(idx * 0.37) * Math.sin(idx * 0.23 + 1));
                return (
                  <div
                    key={idx}
                    style={{
                      flex: 1,
                      height: `${h}%`,
                      borderRadius: 2,
                      backgroundColor: '#64D2FF',
                      opacity: (idx / 72) * 100 <= playheadPct ? 0.95 : 0.35,
                    }}
                  />
                );
              })}
            </div>

            {/* Live Playhead */}
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${playheadPct}%`,
                width: 2.5,
                backgroundColor: '#FF453A',
                zIndex: 20,
              }}
            />
          </div>
        </div>
      </div>

      <StudioCursorOverlay
        x={cursorPos.x}
        y={cursorPos.y}
        currentFrame={globalFrame}
        clickFrame={clickAt}
        scale={1.06}
      />
    </AbsoluteFill>
  );
};

/* ==================== ACT 5: MULTI-SCREEN SNIPPING TOOL + SNAPSHOT STUDIO & HOTKEYS (1430..1690) ==================== */
const Act5SnippingAndShortcuts: React.FC = () => {
  const frame = useCurrentFrame(); // local 0..260 (global 1430..1690)
  const { fps } = useVideoConfig();
  const globalFrame = frame + 1430;

  const isDimmedSnipping = globalFrame >= 1456 && globalFrame < 1548;
  const isCapturedToStudio = globalFrame >= 1548;

  // Cross-screen drag selection box spanning ACROSS Display 1 & Display 2 simultaneously!
  const dragProgress = interpolate(globalFrame, [1478, 1542], [0, 1], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const selX = 560;
  const selY = 260;
  const selW = 790 * dragProgress;
  const selH = 470 * dragProgress;

  const snapReveal = spring({
    frame: Math.max(0, globalFrame - 1548),
    fps,
    config: { damping: 15, stiffness: 175 },
  });

  const shortcutsCardPop = spring({
    frame: Math.max(0, globalFrame - 1618),
    fps,
    config: { damping: 15, stiffness: 185 },
  });

  const fadeOut = interpolate(frame, [244, 260], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#0C0C10',
        fontFamily: FONT_SANS,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: fadeOut,
      }}
    >
      {/* Phase A: Dual Monitors Dimmed Like Windows Snipping Tool + Cross-Screen Selection */}
      {!isCapturedToStudio && (
        <>
          <div style={{ position: 'absolute', top: 34, fontSize: 22, fontWeight: 700, color: '#F5F5F7' }}>
            Windows Snipping-Tool Screenshot — Dims Both Screens &amp; Captures Any Area or Full Screen
          </div>

          <div style={{ display: 'flex', gap: 18, marginTop: 28 }}>
            {['Display 1 • Primary (1920×1080)', 'Display 2 • External (1920×1080)'].map(
              (label, idx) => (
                <div
                  key={label}
                  style={{
                    width: 840,
                    height: 540,
                    borderRadius: 18,
                    backgroundColor: '#171923',
                    border: '2px solid #2E3140',
                    position: 'relative',
                    overflow: 'hidden',
                    padding: 28,
                  }}
                >
                  <div style={{ color: '#A1A1AA', fontFamily: FONT_MONO, fontSize: 14 }}>
                    {label}
                  </div>
                  <div
                    style={{
                      marginTop: 26,
                      padding: 24,
                      borderRadius: 14,
                      backgroundColor: '#1E2230',
                      border: '1px solid #32384E',
                      fontFamily: FONT_MONO,
                      fontSize: 16,
                      color: '#E4E4E7',
                      lineHeight: 1.7,
                    }}
                  >
                    {idx === 0 ? (
                      <>
                        <div style={{ color: '#7CC0FF' }}>// Zero-Lag Lookahead Spring</div>
                        <div>const target = sampleAt(t + 2 * tau);</div>
                        <div>return stepCriticallyDamped(target);</div>
                      </>
                    ) : (
                      <>
                        <div style={{ color: '#30D158' }}>// Multi-Monitor Physical DPI</div>
                        <div>EnablePerMonitorV2();</div>
                        <div>CopyFromScreen(physX, physY, w, h);</div>
                      </>
                    )}
                  </div>

                  {isDimmedSnipping && (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        backgroundColor: 'rgba(6, 6, 10, 0.56)',
                      }}
                    />
                  )}
                </div>
              )
            )}
          </div>

          {/* Floating Windows Snipping-Tool Pill Menu */}
          {isDimmedSnipping && (
            <div
              style={{
                position: 'absolute',
                top: 112,
                padding: 8,
                borderRadius: 16,
                backgroundColor: '#18181D',
                border: '1.5px solid #3E3E4A',
                boxShadow: '0 24px 50px rgba(0,0,0,0.75)',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                zIndex: 40,
              }}
            >
              <div
                style={{
                  padding: '8px 16px',
                  borderRadius: 10,
                  backgroundColor: '#2C2C36',
                  color: '#FFFFFF',
                  fontSize: 14,
                  fontWeight: 700,
                }}
              >
                ✂ Select Area (Both Screens)
              </div>
              <div
                style={{
                  padding: '8px 16px',
                  borderRadius: 10,
                  backgroundColor: '#0A84FF',
                  color: '#FFFFFF',
                  fontSize: 14,
                  fontWeight: 700,
                }}
              >
                🖥 Full Screen (All Screens)
              </div>
              <div
                style={{
                  padding: '8px 14px',
                  borderRadius: 10,
                  backgroundColor: '#25252D',
                  color: '#D4D4D8',
                  fontSize: 14,
                  fontWeight: 600,
                }}
              >
                This Screen
              </div>
              <div style={{ padding: '0 10px', color: '#A1A1AA', fontFamily: FONT_MONO, fontSize: 13 }}>
                Esc
              </div>
            </div>
          )}

          {/* Cross-Screen Bright Selection Cutout Box */}
          {globalFrame >= 1478 && (
            <div
              style={{
                position: 'absolute',
                left: selX,
                top: selY,
                width: selW,
                height: selH,
                border: '3px solid #0A84FF',
                backgroundColor: 'rgba(10, 132, 255, 0.12)',
                boxShadow: '0 0 0 1px rgba(255,255,255,0.25)',
                zIndex: 50,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  top: -34,
                  left: 0,
                  padding: '4px 10px',
                  borderRadius: 7,
                  backgroundColor: '#18181D',
                  border: '1px solid #3A3A46',
                  color: '#FFFFFF',
                  fontFamily: FONT_MONO,
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                {Math.round(selW * 1.9)} × {Math.round(selH * 1.85)} px
              </div>
            </div>
          )}

          <StudioCursorOverlay
            x={globalFrame < 1478 ? 560 : selX + selW}
            y={globalFrame < 1478 ? 260 : selY + selH}
            mode={isDimmedSnipping ? 'crosshair' : 'arrow'}
            clickFrame={1456}
            currentFrame={globalFrame}
          />
        </>
      )}

      {/* Phase B: Instant Gradient-Framed Snapshot Studio Result + Customizable Shortcuts Modal */}
      {isCapturedToStudio && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 560px',
            gap: 32,
            width: 1720,
            alignItems: 'center',
            transform: `scale(${0.92 + 0.08 * snapReveal})`,
            opacity: snapReveal,
          }}
        >
          {/* Styled Gradient Snapshot Card */}
          <div
            style={{
              padding: 46,
              borderRadius: 26,
              background: 'linear-gradient(135deg, #1E1B4B 0%, #0284C7 55%, #38BDF8 100%)',
              boxShadow: '0 36px 90px rgba(0,0,0,0.65)',
              display: 'flex',
              flexDirection: 'column',
              gap: 20,
              position: 'relative',
            }}
          >
            <div
              style={{
                padding: 10,
                borderRadius: 22,
                backgroundColor: 'rgba(255,255,255,0.16)',
                border: '1px solid rgba(255,255,255,0.32)',
              }}
            >
              <div
                style={{
                  borderRadius: 15,
                  backgroundColor: '#14161F',
                  padding: 32,
                  fontFamily: FONT_MONO,
                  fontSize: 19,
                  color: '#F5F5F7',
                  lineHeight: 1.75,
                }}
              >
                <div style={{ color: '#38BDF8', marginBottom: 8 }}>
                  // Snapshot Studio • 2× Retina PNG Ready
                </div>
                <div>export function evaluateLookaheadCursor(tMs: number) {'{'}</div>
                <div>&nbsp;&nbsp;return stepCriticallyDampedSpring(tMs + 104);</div>
                <div>{'}'}</div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <MechanicalKeycap
                label="Ctrl + S"
                sublabel="Instant Save 2× PNG"
                frame={globalFrame}
                pressFrame={1598}
                accent="#0A84FF"
              />
              {globalFrame >= 1602 && (
                <div
                  style={{
                    padding: '12px 22px',
                    borderRadius: 12,
                    backgroundColor: '#112919',
                    border: '1.5px solid #30D158',
                    color: '#30D158',
                    fontFamily: FONT_MONO,
                    fontSize: 16,
                    fontWeight: 700,
                  }}
                >
                  ✓ Saved EdSimz-Snapshot-2x.png
                </div>
              )}
            </div>
          </div>

          {/* Customizable Keyboard Shortcuts Settings Menu */}
          <div
            style={{
              padding: 28,
              borderRadius: 24,
              backgroundColor: '#18181D',
              border: '1.5px solid #32323E',
              boxShadow: '0 30px 70px rgba(0,0,0,0.6)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              transform: `translateY(${(1 - shortcutsCardPop) * 24}px)`,
              opacity: globalFrame >= 1560 ? 1 : 0,
            }}
          >
            <div style={{ fontSize: 20, fontWeight: 700, color: '#FFFFFF' }}>
              ⚙ Custom Shortcuts for Everything
            </div>
            <div style={{ fontSize: 13.5, color: '#A1A1AA', marginBottom: 4 }}>
              Click any hotkey to rebind — works globally like OBS.
            </div>
            {[
              ['Start / Stop Recording', 'F9'],
              ['Pause / Resume Recording', 'F10'],
              ['Take Screenshot (Snipping Tool)', 'Alt + Shift + C'],
              ['Take Full Screenshot (All Screens)', 'Alt + Shift + F'],
              ['Save Screenshot / Export Video', 'Ctrl + S'],
              ['Add On-Screen Text / Auto-Zoom', 'T  /  Z'],
            ].map(([name, key]) => (
              <div
                key={name}
                style={{
                  padding: '11px 16px',
                  borderRadius: 12,
                  backgroundColor: '#212128',
                  border: '1px solid #30303A',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span style={{ fontSize: 14, fontWeight: 600, color: '#E4E4E7' }}>{name}</span>
                <span
                  style={{
                    padding: '5px 12px',
                    borderRadius: 8,
                    backgroundColor: '#141418',
                    border: '1px solid #0A84FF88',
                    color: '#7CC0FF',
                    fontFamily: FONT_MONO,
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  {key}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};

/* ==================== ACT 6: VIRAL REDDIT/DISCORD OUTRO CTA (1690..1860) ==================== */
const Act6Outro: React.FC = () => {
  const frame = useCurrentFrame(); // local 0..170 (global 1690..1860)
  const { fps } = useVideoConfig();

  const pop = spring({
    frame,
    fps,
    config: { damping: 14, stiffness: 165 },
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#0B0B0E',
        fontFamily: FONT_SANS,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 24,
          transform: `scale(${0.88 + 0.12 * pop})`,
          opacity: pop,
        }}
      >
        <EdSimzAppIcon size={132} />

        <div style={{ textAlign: 'center', maxWidth: 1320 }}>
          <h2
            style={{
              margin: 0,
              fontSize: 70,
              fontWeight: 800,
              color: '#FFFFFF',
              letterSpacing: '-0.035em',
            }}
          >
            Stop paying $229 for a screen recorder.
          </h2>
          <p
            style={{
              margin: '14px 0 0',
              fontSize: 28,
              color: '#A1A1AA',
              fontWeight: 500,
            }}
          >
            EdSimz Recorder v1.2 — 100% Free, Open Source &amp; Watermark-Free Forever.
          </p>
        </div>

        <div
          style={{
            marginTop: 8,
            padding: '16px 34px',
            borderRadius: 18,
            backgroundColor: '#0A84FF',
            color: '#FFFFFF',
            fontFamily: FONT_MONO,
            fontSize: 24,
            fontWeight: 700,
            boxShadow: '0 22px 54px rgba(10, 132, 255, 0.36)',
          }}
        >
          github.com/HussienX123/edsimz-recorder
        </div>

        <div
          style={{
            display: 'flex',
            gap: 24,
            marginTop: 6,
            color: '#A1A1AA',
            fontFamily: FONT_MONO,
            fontSize: 16,
            fontWeight: 600,
          }}
        >
          <span>MIT Open Source</span>
          <span>•</span>
          <span>Windows 10 &amp; 11 (x64)</span>
          <span>•</span>
          <span>4K 60fps WebCodecs</span>
          <span>•</span>
          <span>Zero Cloud / 100% Local</span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ==================== MASTER REMOTION COMPOSITION ==================== */
export const ShowcaseVideo: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: '#0B0B0E' }}>
      <Sequence from={0} durationInFrames={330}>
        <Act1CompetitorTakedown />
      </Sequence>
      <Sequence from={330} durationInFrames={300}>
        <Act2RecorderAndF9 />
      </Sequence>
      <Sequence from={630} durationInFrames={430}>
        <Act3SmartInputZoom />
      </Sequence>
      <Sequence from={1060} durationInFrames={370}>
        <Act4StudioEditor />
      </Sequence>
      <Sequence from={1430} durationInFrames={260}>
        <Act5SnippingAndShortcuts />
      </Sequence>
      <Sequence from={1690} durationInFrames={170}>
        <Act6Outro />
      </Sequence>
    </AbsoluteFill>
  );
};
