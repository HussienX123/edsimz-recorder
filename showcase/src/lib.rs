//! EdSimz Recorder — Programmatic 5-Scene Flat Vector Motion-Graphic Showcase
//! Built with fframes (1920x1080 @ 30 fps, zero gradients, Apple HIG flat geometry).
use fframes::{
    AnimateRuntimeInput, AudioMap, AudioTimestamp::*, AudioTrack, Color, Duration, FadeCurve,
    FFramesContext, Frame, Overlap, Scene, Scenes, Svgr, Transform, Video,
    animation::{AnimationRuntime, Easing},
    include_media_dir,
};
use std::sync::LazyLock;

// Embed fonts and stereo studio audio cues directly from `media/`.
include_media_dir!(pub struct ShowcaseMedia, "media", stereo);

pub const WIDTH: usize = 1920;
pub const HEIGHT: usize = 1080;

// Scene durations sum to 26.0s (780 frames @ 30 fps).
pub const S1_DUR: f32 = 5.2;
pub const S2_DUR: f32 = 5.4;
pub const S3_DUR: f32 = 5.4;
pub const S4_DUR: f32 = 5.2;
pub const S5_DUR: f32 = 4.8;
pub const TOTAL_SECONDS: f32 = S1_DUR + S2_DUR + S3_DUR + S4_DUR + S5_DUR;
pub const TRANSITION_OVERLAP: f32 = 0.30;

// Apple Pro Studio Flat Token System (Zero Gradients)
const BG_CANVAS: &str = "#111113";
const BG_CARD: &str = "#18181B";
const BG_PANEL: &str = "#202025";
const BG_CONTROL: &str = "#27272E";
const BG_SLATE_STAGE: &str = "#1E2430";
const BORDER_SUBTLE: &str = "#2E2E36";
const BORDER_STRONG: &str = "#3F3F4A";

const INK_PRIMARY: &str = "#F5F5F7";
const INK_SECONDARY: &str = "#A1A1AA";
const INK_MUTED: &str = "#71717A";

const ACCENT_BLUE: &str = "#0A84FF";
const ACCENT_RED: &str = "#FF453A";
const ACCENT_GREEN: &str = "#30D158";
const ACCENT_CYAN: &str = "#64D2FF";

const FONT_SANS: &str = "Inter";
const FONT_MONO: &str = "JetBrains Mono";

static EASE_OUT_FAST: LazyLock<AnimationRuntime> =
    LazyLock::new(|| AnimationRuntime::new(0.35, &Easing::EaseOut));
static EASE_IN_EXIT: LazyLock<AnimationRuntime> =
    LazyLock::new(|| AnimationRuntime::new(TRANSITION_OVERLAP, &Easing::EaseIn));
static EASE_IN_OUT_CAM: LazyLock<AnimationRuntime> =
    LazyLock::new(|| AnimationRuntime::new(1.1, &Easing::EaseInOut));
static EASE_CURSOR_TRAVEL: LazyLock<AnimationRuntime> =
    LazyLock::new(|| AnimationRuntime::new(2.25, &Easing::EaseInOut));
static EASE_EXPORT_BAR: LazyLock<AnimationRuntime> =
    LazyLock::new(|| AnimationRuntime::new(2.3, &Easing::EaseOut));
static EASE_COUNTER: LazyLock<AnimationRuntime> =
    LazyLock::new(|| AnimationRuntime::new(2.1, &Easing::EaseOut));

static SPRING_SNAPPY: LazyLock<AnimationRuntime> = LazyLock::new(|| {
    AnimationRuntime::new(
        2.2,
        &Easing::Spring {
            mass: 1.0,
            stiffness: 280.0,
            damping: 25.0,
        },
    )
});

static SPRING_SOFT: LazyLock<AnimationRuntime> = LazyLock::new(|| {
    AnimationRuntime::new(
        2.6,
        &Easing::Spring {
            mass: 1.0,
            stiffness: 165.0,
            damping: 20.0,
        },
    )
});

pub struct ShowcaseVideo<'a> {
    pub media: &'a ShowcaseMedia,
    pub title: &'a str,
    s1: CursorPhysicsScene,
    s2: AutoZoomCageScene,
    s3: MultiTrackStudioScene,
    s4: SnapshotExportScene,
    s5: OpenSourceOutroScene<'a>,
}

impl<'a> ShowcaseVideo<'a> {
    pub fn new(media: &'a ShowcaseMedia, title: &'a str) -> Self {
        Self {
            media,
            title,
            s1: CursorPhysicsScene,
            s2: AutoZoomCageScene,
            s3: MultiTrackStudioScene,
            s4: SnapshotExportScene,
            s5: OpenSourceOutroScene { title },
        }
    }
}

impl std::fmt::Debug for ShowcaseVideo<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ShowcaseVideo").finish()
    }
}

impl Video for ShowcaseVideo<'_> {
    const FPS: usize = 30;
    const WIDTH: usize = WIDTH;
    const HEIGHT: usize = HEIGHT;
    const BACKGROUND_COLOR: Color = Color::rgb(0x11, 0x11, 0x13);

    fn duration(&self) -> Duration<'_> {
        Duration::Auto
    }

    fn audio(&self) -> AudioMap<'_> {
        // Scene global start times accounting for Overlap::Previous(0.30):
        // S1: 0.00s..5.20s
        // S2: 4.90s..10.60s
        // S3: 10.30s..16.00s
        // S4: 15.70s..21.20s
        // S5: 20.90s..26.00s
        let s2_start = S1_DUR - TRANSITION_OVERLAP;
        let s3_start = S1_DUR + S2_DUR - TRANSITION_OVERLAP;
        let s4_start = S1_DUR + S2_DUR + S3_DUR - TRANSITION_OVERLAP;
        let s5_start = S1_DUR + S2_DUR + S3_DUR + S4_DUR - TRANSITION_OVERLAP;

        AudioMap::from([
            AudioTrack::new("studio_bed.wav", Second(0.0)..Second(TOTAL_SECONDS))
                .gain_db(-7.5)
                .fade_in(0.35)
                .fade_out(1.8)
                .fade_curve(FadeCurve::EqualPower),
            // Scene 1: Lookahead cursor click at 2.50s
            AudioTrack::new("ui_click.wav", Second(2.50)..Eof).gain_db(-5.5),
            // Transition S1 -> S2 & camera zoom at s2_start + 1.05s
            AudioTrack::new("camera_whoosh.wav", Second(s2_start - 0.08)..Eof).gain_db(-8.5),
            AudioTrack::new("ui_click.wav", Second(s2_start + 1.05)..Eof).gain_db(-5.5),
            AudioTrack::new("camera_whoosh.wav", Second(s2_start + 0.96)..Eof).gain_db(-7.5),
            // Transition S2 -> S3 & timeline blade cut
            AudioTrack::new("camera_whoosh.wav", Second(s3_start - 0.08)..Eof).gain_db(-8.5),
            AudioTrack::new("ui_click.wav", Second(s3_start + 1.85)..Eof).gain_db(-6.0),
            // Transition S3 -> S4, snapshot snip & 100% export chime
            AudioTrack::new("camera_whoosh.wav", Second(s4_start - 0.08)..Eof).gain_db(-8.5),
            AudioTrack::new("ui_click.wav", Second(s4_start + 1.00)..Eof).gain_db(-5.5),
            AudioTrack::new("chime.wav", Second(s4_start + 2.85)..Eof).gain_db(-7.5),
            // Transition S4 -> S5 & final logo cursor lock-in chime
            AudioTrack::new("camera_whoosh.wav", Second(s5_start - 0.08)..Eof).gain_db(-8.5),
            AudioTrack::new("ui_click.wav", Second(s5_start + 0.58)..Eof).gain_db(-6.0),
            AudioTrack::new("chime.wav", Second(s5_start + 0.62)..Eof).gain_db(-6.5),
        ])
    }

    fn define_scenes(&self) -> Scenes<'_> {
        Scenes::from(vec![
            &self.s1 as &dyn Scene,
            &self.s2,
            &self.s3,
            &self.s4,
            &self.s5,
        ])
    }

    fn render_frame<'a>(&'a self, frame: Frame, ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        let global_t = frame.global_index as f32 / Self::FPS as f32;
        let progress_w = ((global_t / TOTAL_SECONDS).clamp(0.0, 1.0) * 1600.0).max(1.0);

        fframes::svgr!(
            <svg xmlns="http://www.w3.org/2000/svg" width={WIDTH} height={HEIGHT} viewBox="0 0 1920 1080">
                <rect x="0" y="0" width="1920" height="1080" fill={BG_CANVAS} />
                // Subtle architectural studio frame rails (static, compile-time cached)
                <g opacity="0.45">
                    <line x1="160" y1="84" x2="1760" y2="84" stroke={BORDER_SUBTLE} stroke-width="1" />
                    <line x1="160" y1="968" x2="1760" y2="968" stroke={BORDER_SUBTLE} stroke-width="1" />
                </g>

                {ctx.render_scenes(&frame)}

                // Bottom studio timeline rail
                <rect x="160" y="967" width={progress_w} height="3" fill={ACCENT_BLUE} />
                <text x="160" y="1008" font-family={FONT_MONO} font-weight="500" font-size="28" fill={INK_MUTED}>
                    "EDSIMZ RECORDER  •  OPEN-SOURCE MOTION STUDIO"
                </text>
                <text x="1760" y="1008" text-anchor="end" font-family={FONT_MONO} font-weight="500" font-size="28" fill={INK_MUTED}>
                    "WINDOWS DESKTOP  •  MIT"
                </text>
            </svg>
        )
    }
}

/* ==================== SHARED MOTION & VECTOR ART HELPERS ==================== */

fn fade_in(frame: &Frame, start: f32) -> f32 {
    frame
        .animate_runtime(AnimateRuntimeInput {
            on_second: start,
            from: 0.0_f32,
            to: 1.0_f32,
            animation_runtime: &EASE_OUT_FAST,
        })
        .clamp(0.0, 1.0)
}

fn spring_y(frame: &Frame, start: f32, offset_px: f32) -> f32 {
    if frame.seconds() < start {
        return offset_px;
    }
    frame.animate_runtime(AnimateRuntimeInput {
        on_second: start,
        from: offset_px,
        to: 0.0_f32,
        animation_runtime: &SPRING_SNAPPY,
    })
}

fn scene_envelope(
    frame: &Frame,
    total_scene_len: f32,
    has_overlap_in: bool,
    has_overlap_out: bool,
) -> (f32, f32) {
    let t = frame.seconds();
    let in_alpha = if has_overlap_in {
        (t / TRANSITION_OVERLAP).clamp(0.0, 1.0)
    } else {
        1.0
    };
    let in_x = if has_overlap_in && t < TRANSITION_OVERLAP {
        let u = 1.0 - (t / TRANSITION_OVERLAP).clamp(0.0, 1.0);
        48.0 * u * u
    } else {
        0.0
    };

    if !has_overlap_out {
        return (in_alpha, in_x);
    }

    let exit_start = total_scene_len - TRANSITION_OVERLAP;
    if t > exit_start {
        let out_u = frame
            .animate_runtime(AnimateRuntimeInput {
                on_second: exit_start,
                from: 0.0_f32,
                to: 1.0_f32,
                animation_runtime: &EASE_IN_EXIT,
            })
            .clamp(0.0, 1.0);
        ((in_alpha * (1.0 - out_u)).clamp(0.0, 1.0), in_x - 48.0 * out_u)
    } else {
        (in_alpha, in_x)
    }
}

fn scene_header<'a>(
    step_num: &'a str,
    tag_text: &'a str,
    tag_color: &'a str,
    headline: &'a str,
    subtitle: &'a str,
) -> Svgr<'a> {
    fframes::svgr!(
        <g>
            <rect x="160" y="114" width="68" height="40" rx="9" fill={BG_PANEL} stroke={BORDER_SUBTLE} stroke-width="1.5" />
            <text x="194" y="143" text-anchor="middle" font-family={FONT_MONO} font-weight="700" font-size="28" fill={INK_PRIMARY}>
                {step_num}
            </text>
            <text x="248" y="144" font-family={FONT_MONO} font-weight="600" font-size="28" letter-spacing="2" fill={tag_color}>
                {tag_text}
            </text>
            <text x="160" y="232" font-family={FONT_SANS} font-weight="700" font-size="82" letter-spacing="-2" fill={INK_PRIMARY}>
                {headline}
            </text>
            <text x="160" y="290" font-family={FONT_SANS} font-weight="400" font-size="38" fill={INK_SECONDARY}>
                {subtitle}
            </text>
        </g>
    )
}

/// Custom flat Apple-blue precision vector cursor arrow (`#0A84FF` with `#111113` separation).
fn vector_cursor<'a>(x: f32, y: f32, scale: f32) -> Svgr<'a> {
    fframes::svgr!(
        <g transform={format!("translate({x:.1} {y:.1}) scale({scale:.3})")}>
            <path
                d="M0 0 L38 16 L22 23 L15 39 Z"
                fill={ACCENT_BLUE}
                stroke={BG_CANVAS}
                stroke-width="5"
                stroke-linejoin="round"
            />
            <path d="M0 0 L38 16 L22 23 L15 39 Z" fill={ACCENT_BLUE} />
        </g>
    )
}

/// Expanding flat concentric click shockwave rings.
fn click_ripple<'a>(x: f32, y: f32, elapsed: f32) -> Svgr<'a> {
    if !(0.0..=0.55).contains(&elapsed) {
        return Svgr::empty();
    }
    let u = (elapsed / 0.55).clamp(0.0, 1.0);
    let ease = 1.0 - (1.0 - u).powi(3);
    let alpha = (1.0 - u).powi(2);
    let r_outer = (10.0 + ease * 54.0).max(1.0);
    let r_inner = (5.0 + ease * 28.0).max(1.0);

    fframes::svgr!(
        <g opacity={alpha}>
            <circle cx={x} cy={y} r={r_outer} fill="none" stroke={ACCENT_BLUE} stroke-width="3.5" />
            <circle cx={x} cy={y} r={r_inner} fill="none" stroke={ACCENT_CYAN} stroke-width="2" />
        </g>
    )
}

/// Custom flat geometric EdSimz Recorder App Icon vector component.
fn edsimz_app_icon<'a>(cursor_offset: f32) -> Svgr<'a> {
    let cx_shift = cursor_offset;
    let cy_shift = cursor_offset * 0.75;
    fframes::svgr!(
        <g>
            <rect x="0" y="0" width="300" height="300" rx="66" fill="#16161A" stroke={BORDER_STRONG} stroke-width="4" />
            <rect x="28" y="28" width="244" height="244" rx="46" fill="#1F1F25" stroke={BORDER_SUBTLE} stroke-width="2.5" />
            // Viewfinder brackets
            <path d="M68 104 V68 H104" fill="none" stroke={INK_PRIMARY} stroke-width="14" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M196 68 H232 V104" fill="none" stroke={INK_PRIMARY} stroke-width="14" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M68 196 V232 H104" fill="none" stroke={INK_PRIMARY} stroke-width="14" stroke-linecap="round" stroke-linejoin="round" />
            // Precision ring + Signal-Red Record Core
            <circle cx="144" cy="144" r="56" fill="none" stroke="#34343F" stroke-width="8" />
            <circle cx="144" cy="144" r="39" fill={ACCENT_RED} />
            // Overlapping Vector Cursor
            <g transform={format!("translate({cx_shift:.1} {cy_shift:.1})")}>
                <path
                    d="M162 158 L248 194 L208 210 L192 250 Z"
                    fill={ACCENT_BLUE}
                    stroke="#16161A"
                    stroke-width="12"
                    stroke-linejoin="round"
                />
                <path d="M162 158 L248 194 L208 210 L192 250 Z" fill={ACCENT_BLUE} />
            </g>
        </g>
    )
}

/* ==================== SCENE 1: DECOUPLED CURSOR TELEMETRY ==================== */

#[derive(Debug)]
struct CursorPhysicsScene;

impl Scene for CursorPhysicsScene {
    fn duration(&self) -> Duration<'_> {
        Duration::Seconds(S1_DUR)
    }

    fn render_frame<'a>(&'a self, frame: Frame, _ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        let t = frame.seconds();
        let (env_alpha, env_x) = scene_envelope(&frame, S1_DUR, false, true);

        // Cursor travel progress across x = 700..1360 from t = 0.25s..2.50s
        let travel_u = if t <= 0.25 {
            0.0_f32
        } else {
            frame
                .animate_runtime(AnimateRuntimeInput {
                    on_second: 0.25,
                    from: 0.0_f32,
                    to: 1.0_f32,
                    animation_runtime: &EASE_CURSOR_TRAVEL,
                })
                .clamp(0.0, 1.0)
        };

        let start_x = 700.0_f32;
        let end_x = 1360.0_f32;
        let smooth_x = start_x + (end_x - start_x) * travel_u;
        // Smooth S-curve trajectory for the 2-tau lookahead spring lane
        let smooth_y = 755.0 - 44.0 * (travel_u * std::f32::consts::PI).sin();

        // Raw jittery OS lane coordinates (quantized steps + hand tremor)
        let raw_step_u = ((travel_u * 20.0).floor() / 20.0).clamp(0.0, 1.0);
        let raw_x = start_x + (end_x - start_x) * raw_step_u;
        let jitter = if travel_u > 0.01 && travel_u < 0.99 {
            (t * 43.0).sin() * 15.0 + (t * 71.0).cos() * 9.0
        } else {
            0.0
        };
        let raw_y = 515.0 + jitter;

        let dash_len = 720.0_f32;
        let dash_array = format!("{dash_len:.1} {dash_len:.1}");
        let dash_offset = (dash_len * (1.0 - travel_u)).clamp(0.0, dash_len - 1.0);

        let clicked = t >= 2.50;
        let click_elapsed = t - 2.50;
        let cursor_scale = if (2.48..=2.66).contains(&t) {
            1.16
        } else {
            1.30
        };

        let btn_fill = if clicked { ACCENT_RED } else { BG_CONTROL };
        let btn_border = if clicked { ACCENT_RED } else { BORDER_STRONG };
        let btn_label = if clicked { "Recording 60 fps" } else { "Start Capture" };

        fframes::svgr!(
            <g opacity={env_alpha} transform={Transform::translate(env_x, 0.0)}>
                {scene_header(
                    "01",
                    "DECOUPLED CURSOR TELEMETRY",
                    ACCENT_BLUE,
                    "Zero-lag cursor physics.",
                    "Win32 hooks smoothed 104 ms ahead of every click — OS cursor hidden.",
                )}

                // Laboratory Comparison Card (present on frame 0 so thumbnail is never blank)
                <g transform={Transform::translate(0.0, spring_y(&frame, 0.0, 22.0))}>
                    <rect x="160" y="348" width="1600" height="564" rx="24" fill={BG_CARD} stroke={BORDER_SUBTLE} stroke-width="2" />
                    <line x1="160" y1="630" x2="1760" y2="630" stroke={BORDER_SUBTLE} stroke-width="1.5" />

                    // Lane 1: Raw OS Mouse Input
                    <rect x="204" y="392" width="236" height="44" rx="10" fill={BG_PANEL} />
                    <text x="322" y="423" text-anchor="middle" font-family={FONT_MONO} font-weight="600" font-size="28" fill={INK_SECONDARY}>
                        "RAW INPUT"
                    </text>
                    <text x="204" y="486" font-family={FONT_SANS} font-weight="600" font-size="34" fill={INK_SECONDARY}>
                        "Hand tremor & DPI jitter"
                    </text>
                    <text x="204" y="532" font-family={FONT_MONO} font-weight="500" font-size="28" fill={INK_MUTED}>
                        "Baked into standard video"
                    </text>

                    // Jagged stepped polyline (starts cleanly at x = 700, zero overlap!)
                    <polyline
                        points="700,518 748,494 795,536 845,501 898,542 950,496 1002,532 1054,498 1106,538 1158,504 1210,536 1260,497 1310,530 1360,516"
                        fill="none"
                        stroke="#52525E"
                        stroke-width="4"
                        stroke-dasharray={dash_array.clone()}
                        stroke-dashoffset={dash_offset}
                    />
                    <circle cx={raw_x} cy={raw_y} r="13" fill="#71717A" />

                    // Lane 2: EdSimz 2-tau Lookahead Spring Damper
                    <rect x="204" y="668" width="276" height="44" rx="10" fill="#132942" stroke={ACCENT_BLUE} stroke-width="1.5" />
                    <text x="342" y="699" text-anchor="middle" font-family={FONT_MONO} font-weight="600" font-size="28" fill={ACCENT_CYAN}>
                        "2τ LOOKAHEAD"
                    </text>
                    <text x="204" y="762" font-family={FONT_SANS} font-weight="600" font-size="34" fill={INK_PRIMARY}>
                        "Damped vector cursor"
                    </text>
                    <text x="204" y="808" font-family={FONT_MONO} font-weight="500" font-size="28" fill={ACCENT_GREEN}>
                        "0.0 ms click lag • 4K SVG"
                    </text>

                    // Smooth Bezier curve + Target Action Button
                    <path
                        d="M700 755 C 910 755, 1110 675, 1360 755"
                        fill="none"
                        stroke={ACCENT_BLUE}
                        stroke-width="6"
                        stroke-linecap="round"
                        stroke-dasharray={dash_array}
                        stroke-dashoffset={dash_offset}
                    />

                    <rect x="1310" y="716" width="388" height="78" rx="16" fill={btn_fill} stroke={btn_border} stroke-width="2" />
                    <circle cx="1354" cy="755" r="11" fill={INK_PRIMARY} />
                    <text x="1384" y="766" font-family={FONT_SANS} font-weight="600" font-size="32" fill={INK_PRIMARY}>
                        {btn_label}
                    </text>

                    {click_ripple(end_x, 755.0, click_elapsed)}
                    {vector_cursor(smooth_x, smooth_y, cursor_scale)}
                </g>
            </g>
        )
    }
}

/* ==================== SCENE 2: 45% CAMERA CAGE AUTO-ZOOM ==================== */

#[derive(Debug)]
struct AutoZoomCageScene;

impl Scene for AutoZoomCageScene {
    fn duration(&self) -> Duration<'_> {
        Duration::Seconds(S2_DUR)
    }

    fn overlap(&self) -> Overlap {
        Overlap::Previous(TRANSITION_OVERLAP)
    }

    fn render_frame<'a>(&'a self, frame: Frame, _ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        let total_len = S2_DUR + TRANSITION_OVERLAP;
        let t = frame.seconds();
        let (env_alpha, env_x) = scene_envelope(&frame, total_len, true, true);

        // Camera zoom triggers on click at t = 1.05s: 1.0x -> 1.72x
        let zoom = if t < 1.05 {
            1.0_f32
        } else {
            frame
                .animate_runtime(AnimateRuntimeInput {
                    on_second: 1.05,
                    from: 1.0_f32,
                    to: 1.72_f32,
                    animation_runtime: &SPRING_SOFT,
                })
                .clamp(1.0, 1.85)
        };

        // Cursor moves INSIDE the 45% deadzone cage from 1.2s..3.5s (camera pan = 0!),
        // then crosses right cage boundary after 3.5s, smoothly pulling camera along.
        let cursor_stage_x = if t < 1.2 {
            920.0
        } else if t < 3.5 {
            let u = ((t - 1.2) / 2.3).clamp(0.0, 1.0);
            920.0 + 250.0 * (u * std::f32::consts::PI * 1.35).sin()
        } else {
            let u = ((t - 3.5) / 1.3).clamp(0.0, 1.0);
            1095.0 + 360.0 * u
        };
        let cursor_stage_y = 600.0 + 48.0 * (t * 2.4).sin();

        let cam_pan_x = if t < 3.55 {
            0.0
        } else {
            frame.animate_runtime(AnimateRuntimeInput {
                on_second: 3.55,
                from: 0.0,
                to: -210.0,
                animation_runtime: &EASE_IN_OUT_CAM,
            })
        };

        // Scale around center (960, 625)
        let pivot_x = 960.0_f32;
        let pivot_y = 625.0_f32;
        let tx = pivot_x * (1.0 - zoom) + cam_pan_x;
        let ty = pivot_y * (1.0 - zoom);

        let cage_opacity = fade_in(&frame, 1.15);
        let pushing_edge = t >= 3.55;
        let cage_stroke = if pushing_edge { ACCENT_GREEN } else { ACCENT_BLUE };
        let status_label = if pushing_edge {
            "EDGE CROSSED  •  SMOOTH PAN ENGAGED"
        } else {
            "INSIDE 45% CAGE  •  0.0 PX CAMERA DRIFT"
        };

        fframes::svgr!(
            <g opacity={env_alpha} transform={Transform::translate(env_x, 0.0)}>
                {scene_header(
                    "02",
                    "45% DEADZONE CAMERA CAGE",
                    ACCENT_GREEN,
                    "Auto-zoom without motion sickness.",
                    "Camera locks steady while you work inside the 45% cage, gliding only at the edge.",
                )}

                <defs>
                    <clipPath id="s2-viewport-clip">
                        <rect x="160" y="344" width="1600" height="572" rx="24" />
                    </clipPath>
                </defs>

                // Clipped Studio Stage
                <rect x="160" y="344" width="1600" height="572" rx="24" fill={BG_SLATE_STAGE} stroke={BORDER_SUBTLE} stroke-width="2" />

                <g clip-path="url(#s2-viewport-clip)">
                    <g transform={format!("translate({tx:.1} {ty:.1}) scale({zoom:.3})")}>
                        // Simulated Desktop Application Window inside Stage
                        <rect x="380" y="396" width="1160" height="468" rx="18" fill={BG_CARD} stroke={BORDER_STRONG} stroke-width="2" />
                        <rect x="380" y="396" width="1160" height="48" rx="18" fill={BG_PANEL} />
                        <circle cx="412" cy="420" r="8" fill={ACCENT_RED} />
                        <circle cx="438" cy="420" r="8" fill="#FFD60A" />
                        <circle cx="464" cy="420" r="8" fill={ACCENT_GREEN} />
                        <text x="960" y="430" text-anchor="middle" font-family={FONT_MONO} font-weight="500" font-size="28" fill={INK_SECONDARY}>
                            "StudioInspector.tsx"
                        </text>

                        // Crisp flat UI modules inside window
                        <rect x="424" y="478" width="480" height="164" rx="14" fill={BG_PANEL} stroke={BORDER_SUBTLE} stroke-width="1.5" />
                        <text x="454" y="532" font-family={FONT_SANS} font-weight="600" font-size="32" fill={INK_PRIMARY}>
                            "Zoom Scale: 1.85×"
                        </text>
                        <rect x="454" y="566" width="380" height="14" rx="7" fill={BG_CONTROL} />
                        <rect x="454" y="566" width="268" height="14" rx="7" fill={ACCENT_BLUE} />

                        <rect x="944" y="478" width="552" height="164" rx="14" fill={BG_PANEL} stroke={ACCENT_BLUE} stroke-width="2" />
                        <text x="976" y="532" font-family={FONT_SANS} font-weight="600" font-size="32" fill={INK_PRIMARY}>
                            "Dwell Cluster Detected"
                        </text>
                        <text x="976" y="582" font-family={FONT_MONO} font-weight="500" font-size="28" fill={ACCENT_CYAN}>
                            "Spring settle: 52 ms"
                        </text>

                        <rect x="424" y="674" width="1072" height="148" rx="14" fill={BG_PANEL} stroke={BORDER_SUBTLE} stroke-width="1.5" />
                        <rect x="456" y="712" width="320" height="32" rx="8" fill="#132942" />
                        <rect x="804" y="712" width="440" height="32" rx="8" fill="#123020" />
                        <rect x="456" y="762" width="980" height="24" rx="6" fill={BG_CONTROL} />

                        {click_ripple(920.0, 600.0, t - 1.05)}
                        {vector_cursor(cursor_stage_x, cursor_stage_y, 1.12)}
                    </g>
                </g>

                // 45% Camera Deadzone Cage HUD Overlay (stays in viewport coordinates!)
                <g opacity={cage_opacity}>
                    <rect
                        x="600"
                        y="446"
                        width="720"
                        height="336"
                        rx="16"
                        fill="none"
                        stroke={cage_stroke}
                        stroke-width="3"
                        stroke-dasharray="14 10"
                    />
                    <rect x="620" y="370" width="680" height="52" rx="12" fill={BG_CARD} stroke={cage_stroke} stroke-width="2" />
                    <text x="960" y="406" text-anchor="middle" font-family={FONT_MONO} font-weight="600" font-size="28" fill={INK_PRIMARY}>
                        {status_label}
                    </text>
                </g>
            </g>
        )
    }
}

/* ==================== SCENE 3: DUAL-MONITOR & MULTI-TRACK TIMELINE ==================== */

#[derive(Debug)]
struct MultiTrackStudioScene;

impl Scene for MultiTrackStudioScene {
    fn duration(&self) -> Duration<'_> {
        Duration::Seconds(S3_DUR)
    }

    fn overlap(&self) -> Overlap {
        Overlap::Previous(TRANSITION_OVERLAP)
    }

    fn render_frame<'a>(&'a self, frame: Frame, _ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        let total_len = S3_DUR + TRANSITION_OVERLAP;
        let t = frame.seconds();
        let (env_alpha, env_x) = scene_envelope(&frame, total_len, true, true);

        // Playhead sweeps across timeline x = 450..1680
        let playhead_u = ((t - 0.5) / 4.4).clamp(0.0, 1.0);
        let playhead_x = 450.0 + 1230.0 * playhead_u;

        // Procedural audio waveform bars for System Audio & Voiceover Mic lanes
        let sys_bars: Vec<Svgr> = (0..38)
            .map(|i| {
                let bx = 460 + i * 32;
                let active = (bx as f32) <= playhead_x;
                let h = (14.0 + ((i as f32 * 0.85).sin().abs() * 26.0)).max(6.0);
                let by = 782.0 - h * 0.5;
                let fill = if active { ACCENT_GREEN } else { "#274732" };
                fframes::svgr!(
                    <rect x={bx} y={by} width="18" height={h} rx="4" fill={fill} />
                )
            })
            .collect();

        let mic_bars: Vec<Svgr> = (0..38)
            .map(|i| {
                let bx = 460 + i * 32;
                let active = (bx as f32) <= playhead_x;
                let h = (10.0 + ((i as f32 * 1.35 + 1.1).cos().abs() * 28.0)).max(6.0);
                let by = 862.0 - h * 0.5;
                let fill = if active { ACCENT_CYAN } else { "#1E3A4C" };
                fframes::svgr!(
                    <rect x={bx} y={by} width="18" height={h} rx="4" fill={fill} />
                )
            })
            .collect();

        fframes::svgr!(
            <g opacity={env_alpha} transform={Transform::translate(env_x, 0.0)}>
                {scene_header(
                    "03",
                    "MULTI-MONITOR & MULTI-TRACK EDITOR",
                    ACCENT_CYAN,
                    "Every screen. Every audio lane.",
                    "True physical DPI dual-display capture plus non-destructive video, zoom & audio tracks.",
                )}

                // Top Row: Dual Physical Displays (Staggered Spring Entrances)
                <g opacity={fade_in(&frame, 0.25)} transform={Transform::translate(0.0, spring_y(&frame, 0.25, 42.0))}>
                    <rect x="160" y="336" width="772" height="176" rx="20" fill={BG_CARD} stroke={ACCENT_BLUE} stroke-width="2" />
                    <rect x="196" y="368" width="176" height="112" rx="10" fill={BG_PANEL} stroke={ACCENT_BLUE} stroke-width="2" />
                    <circle cx="284" cy="424" r="14" fill={ACCENT_RED} />
                    <text x="404" y="414" font-family={FONT_SANS} font-weight="700" font-size="36" fill={INK_PRIMARY}>
                        "Display 1  •  Primary"
                    </text>
                    <text x="404" y="464" font-family={FONT_MONO} font-weight="500" font-size="28" fill={ACCENT_CYAN}>
                        "1920 × 1080 • 60 fps clean"
                    </text>
                </g>

                <g opacity={fade_in(&frame, 0.37)} transform={Transform::translate(0.0, spring_y(&frame, 0.37, 42.0))}>
                    <rect x="988" y="336" width="772" height="176" rx="20" fill={BG_CARD} stroke={BORDER_STRONG} stroke-width="2" />
                    <rect x="1024" y="368" width="176" height="112" rx="10" fill={BG_PANEL} stroke={ACCENT_GREEN} stroke-width="2" />
                    <rect x="1052" y="394" width="120" height="60" rx="6" fill="none" stroke={ACCENT_GREEN} stroke-width="2.5" stroke-dasharray="8 6" />
                    <text x="1232" y="414" font-family={FONT_SANS} font-weight="700" font-size="36" fill={INK_PRIMARY}>
                        "Display 2  •  QHD External"
                    </text>
                    <text x="1232" y="464" font-family={FONT_MONO} font-weight="500" font-size="28" fill={ACCENT_GREEN}>
                        "2400 × 1350 • Multi-DPI snip"
                    </text>
                </g>

                // Bottom Card: Multi-Track Studio Timeline
                <g opacity={fade_in(&frame, 0.48)} transform={Transform::translate(0.0, spring_y(&frame, 0.48, 48.0))}>
                    <rect x="160" y="542" width="1600" height="380" rx="24" fill={BG_CARD} stroke={BORDER_SUBTLE} stroke-width="2" />

                    // Lane Headers
                    <text x="200" y="618" font-family={FONT_MONO} font-weight="600" font-size="28" fill={INK_SECONDARY}>"VIDEO"</text>
                    <text x="200" y="700" font-family={FONT_MONO} font-weight="600" font-size="28" fill={ACCENT_BLUE}>"AUTO ZOOM"</text>
                    <text x="200" y="792" font-family={FONT_MONO} font-weight="600" font-size="28" fill={ACCENT_GREEN}>"SYS AUDIO"</text>
                    <text x="200" y="872" font-family={FONT_MONO} font-weight="600" font-size="28" fill={ACCENT_CYAN}>"VOICE MIC"</text>

                    <line x1="428" y1="564" x2="428" y2="900" stroke={BORDER_SUBTLE} stroke-width="1.5" />

                    // Track 1: Non-destructive Video Split Clips
                    <rect x="454" y="578" width="560" height="58" rx="12" fill={BG_CONTROL} stroke={BORDER_STRONG} stroke-width="1.5" />
                    <text x="482" y="617" font-family={FONT_SANS} font-weight="600" font-size="28" fill={INK_PRIMARY}>"Clip 01  •  Intro"</text>
                    <rect x="1030" y="578" width="668" height="58" rx="12" fill={BG_CONTROL} stroke={BORDER_STRONG} stroke-width="1.5" />
                    <text x="1058" y="617" font-family={FONT_SANS} font-weight="600" font-size="28" fill={INK_PRIMARY}>"Clip 02  •  Demo Walkthrough"</text>

                    // Track 2: Parametric Zoom Blocks
                    <rect x="530" y="660" width="380" height="56" rx="12" fill="#132942" stroke={ACCENT_BLUE} stroke-width="2" />
                    <text x="720" y="698" text-anchor="middle" font-family={FONT_MONO} font-weight="600" font-size="28" fill={INK_PRIMARY}>"2.0× Click"</text>

                    <rect x="1110" y="660" width="470" height="56" rx="12" fill="#132942" stroke={ACCENT_BLUE} stroke-width="2" />
                    <text x="1345" y="698" text-anchor="middle" font-family={FONT_MONO} font-weight="600" font-size="28" fill={INK_PRIMARY}>"1.65× Dwell"</text>

                    // Track 3 & 4: Audio Waveforms
                    {sys_bars}
                    {mic_bars}

                    // Sweeping Signal-Red Playhead
                    <line x1={playhead_x} y1="556" x2={playhead_x} y2="908" stroke={ACCENT_RED} stroke-width="3.5" />
                    <rect x={playhead_x - 14.0} y="546" width="28" height="18" rx="5" fill={ACCENT_RED} />
                </g>
            </g>
        )
    }
}

/* ==================== SCENE 4: SNAPSHOT STUDIO & WEBCODECS 4K EXPORT ==================== */

#[derive(Debug)]
struct SnapshotExportScene;

impl Scene for SnapshotExportScene {
    fn duration(&self) -> Duration<'_> {
        Duration::Seconds(S4_DUR)
    }

    fn overlap(&self) -> Overlap {
        Overlap::Previous(TRANSITION_OVERLAP)
    }

    fn render_frame<'a>(&'a self, frame: Frame, _ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        let total_len = S4_DUR + TRANSITION_OVERLAP;
        let t = frame.seconds();
        let (env_alpha, env_x) = scene_envelope(&frame, total_len, true, true);

        // Hardware export FPS counter races 0 -> 312 fps
        let fps_val = if t < 0.55 {
            18
        } else {
            frame
                .animate_runtime(AnimateRuntimeInput {
                    on_second: 0.55,
                    from: 18.0_f32,
                    to: 312.0_f32,
                    animation_runtime: &EASE_COUNTER,
                })
                .round() as i32
        };

        let export_pct = if t < 0.55 {
            0.02_f32
        } else {
            frame
                .animate_runtime(AnimateRuntimeInput {
                    on_second: 0.55,
                    from: 0.02_f32,
                    to: 1.0_f32,
                    animation_runtime: &EASE_EXPORT_BAR,
                })
                .clamp(0.02, 1.0)
        };
        let bar_w = (export_pct * 672.0).max(4.0);
        let pct_int = (export_pct * 100.0).round() as i32;
        let export_done = pct_int >= 100;
        let bar_color = if export_done { ACCENT_GREEN } else { ACCENT_BLUE };

        let card_scale = if t < 1.0 {
            0.94_f32
        } else {
            frame
                .animate_runtime(AnimateRuntimeInput {
                    on_second: 1.0,
                    from: 0.94_f32,
                    to: 1.0_f32,
                    animation_runtime: &SPRING_SNAPPY,
                })
                .clamp(0.92, 1.04)
        };
        let sx = 546.0 * (1.0 - card_scale);
        let sy = 628.0 * (1.0 - card_scale);

        fframes::svgr!(
            <g opacity={env_alpha} transform={Transform::translate(env_x, 0.0)}>
                {scene_header(
                    "04",
                    "SNAPSHOT STUDIO & HARDWARE WEBCODECS",
                    ACCENT_BLUE,
                    "Code snapshots and instant 4K export.",
                    "Region snip across monitors, bordered code cards, and GPU-decoded MP4 & WebM.",
                )}

                // Left Card: Code Snapshot Studio Preview
                <g opacity={fade_in(&frame, 0.25)} transform={Transform::translate(0.0, spring_y(&frame, 0.25, 44.0))}>
                    <rect x="160" y="344" width="772" height="572" rx="24" fill={BG_SLATE_STAGE} stroke={BORDER_SUBTLE} stroke-width="2" />
                    <text x="204" y="400" font-family={FONT_MONO} font-weight="600" font-size="28" fill={ACCENT_CYAN}>
                        "ALT + SHIFT + C  •  SNAPSHOT STUDIO"
                    </text>

                    <g transform={format!("translate({sx:.1} {sy:.1}) scale({card_scale:.3})")}>
                        <rect x="208" y="436" width="676" height="432" rx="18" fill="#14161D" stroke={INK_PRIMARY} stroke-width="3" />
                        <circle cx="244" cy="472" r="8" fill={ACCENT_RED} />
                        <circle cx="270" cy="472" r="8" fill="#FFD60A" />
                        <circle cx="296" cy="472" r="8" fill={ACCENT_GREEN} />
                        <text x="546" y="481" text-anchor="middle" font-family={FONT_MONO} font-weight="500" font-size="28" fill={INK_SECONDARY}>
                            "spring-damper.ts"
                        </text>

                        <text x="244" y="556" font-family={FONT_MONO} font-weight="500" font-size="28" fill={ACCENT_CYAN}>
                            "export function "
                        </text>
                        <text x="504" y="556" font-family={FONT_MONO} font-weight="600" font-size="28" fill={INK_PRIMARY}>
                            "smoothCursor() {"
                        </text>
                        <text x="244" y="612" font-family={FONT_MONO} font-weight="500" font-size="28" fill={INK_SECONDARY}>
                            "  const lead = t + 2 * tau;"
                        </text>
                        <text x="244" y="668" font-family={FONT_MONO} font-weight="500" font-size="28" fill={ACCENT_GREEN}>
                            "  return stepSpring(lead);"
                        </text>
                        <text x="244" y="724" font-family={FONT_MONO} font-weight="600" font-size="28" fill={INK_PRIMARY}>
                            "}"
                        </text>

                        <rect x="244" y="776" width="286" height="52" rx="12" fill={BG_PANEL} stroke={ACCENT_BLUE} stroke-width="1.5" />
                        <text x="387" y="811" text-anchor="middle" font-family={FONT_MONO} font-weight="600" font-size="28" fill={INK_PRIMARY}>
                            "2× Retina PNG"
                        </text>
                    </g>
                </g>

                // Right Card: Hardware WebCodecs Export Counter
                <g opacity={fade_in(&frame, 0.38)} transform={Transform::translate(0.0, spring_y(&frame, 0.38, 44.0))}>
                    <rect x="988" y="344" width="772" height="572" rx="24" fill={BG_CARD} stroke={BORDER_SUBTLE} stroke-width="2" />
                    <text x="1036" y="404" font-family={FONT_MONO} font-weight="600" font-size="28" fill={ACCENT_GREEN}>
                        "SEQUENTIAL HARDWARE WEBCODECS"
                    </text>

                    <text x="1036" y="576" font-family={FONT_MONO} font-weight="700" font-size="136" fill={INK_PRIMARY}>
                        {fps_val.to_string()}
                    </text>
                    <text x="1340" y="576" font-family={FONT_SANS} font-weight="600" font-size="48" fill={ACCENT_BLUE}>
                        "fps decode"
                    </text>

                    <text x="1036" y="652" font-family={FONT_SANS} font-weight="500" font-size="36" fill={INK_SECONDARY}>
                        "Zero frame-seek stutter  •  H.264 & VP9"
                    </text>

                    // Growing export progress bar (never 0 width!)
                    <rect x="1036" y="724" width="672" height="26" rx="13" fill={BG_PANEL} />
                    <rect x="1036" y="724" width={bar_w} height="26" rx="13" fill={bar_color} />

                    <text x="1036" y="818" font-family={FONT_MONO} font-weight="600" font-size="32" fill={INK_PRIMARY}>
                        {format!("{pct_int}%  •  3840 × 2160 UHD")}
                    </text>
                    <text x="1708" y="818" text-anchor="end" font-family={FONT_MONO} font-weight="600" font-size="32" fill={bar_color}>
                        {if export_done { "READY" } else { "ENCODING" }}
                    </text>
                </g>
            </g>
        )
    }
}

/* ==================== SCENE 5: OPEN-SOURCE FINALE & CALL TO ACTION ==================== */

#[derive(Debug)]
struct OpenSourceOutroScene<'a> {
    title: &'a str,
}

impl Scene for OpenSourceOutroScene<'_> {
    fn duration(&self) -> Duration<'_> {
        Duration::Seconds(S5_DUR)
    }

    fn overlap(&self) -> Overlap {
        Overlap::Previous(TRANSITION_OVERLAP)
    }

    fn render_frame<'a>(&'a self, frame: Frame, _ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        let total_len = S5_DUR + TRANSITION_OVERLAP;
        let t = frame.seconds();
        let (env_alpha, env_x) = scene_envelope(&frame, total_len, true, false);

        // App icon cursor springs inward at t = 0.30s and clicks at 0.58s
        let icon_cursor_offset = if t < 0.25 {
            54.0
        } else {
            frame.animate_runtime(AnimateRuntimeInput {
                on_second: 0.25,
                from: 54.0,
                to: 0.0,
                animation_runtime: &SPRING_SNAPPY,
            })
        };

        let pills = [
            ("$0 Free Forever", "No subscriptions or trials", ACCENT_GREEN, 160),
            ("Zero Watermarks", "4K 60 fps MP4, WebM & PNG", ACCENT_BLUE, 710),
            ("100% Local & MIT", "Offline privacy  •  Open source", ACCENT_RED, 1260),
        ];

        let pill_nodes: Vec<Svgr> = pills
            .into_iter()
            .enumerate()
            .map(|(idx, (head, sub, dot_col, px))| {
                let st = 0.55 + idx as f32 * 0.11;
                fframes::svgr!(
                    <g opacity={fade_in(&frame, st)} transform={Transform::translate(0.0, spring_y(&frame, st, 38.0))}>
                        <rect x={px} y="694" width="500" height="168" rx="22" fill={BG_CARD} stroke={BORDER_SUBTLE} stroke-width="2" />
                        <circle cx={px + 44} cy="756" r="11" fill={dot_col} />
                        <text x={px + 74} y="768" font-family={FONT_SANS} font-weight="700" font-size="38" fill={INK_PRIMARY}>
                            {head}
                        </text>
                        <text x={px + 44} y="824" font-family={FONT_SANS} font-weight="400" font-size="30" fill={INK_SECONDARY}>
                            {sub}
                        </text>
                    </g>
                )
            })
            .collect();

        fframes::svgr!(
            <g opacity={env_alpha} transform={Transform::translate(env_x, 0.0)}>
                // Hero App Icon + Brand Lockup
                <g opacity={fade_in(&frame, 0.15)} transform={Transform::translate(160.0, 224.0 + spring_y(&frame, 0.15, 36.0))}>
                    {edsimz_app_icon(icon_cursor_offset)}
                </g>

                <g opacity={fade_in(&frame, 0.25)} transform={Transform::translate(0.0, spring_y(&frame, 0.25, 34.0))}>
                    <text x="516" y="276" font-family={FONT_MONO} font-weight="600" font-size="28" letter-spacing="2" fill={ACCENT_BLUE}>
                        "FREE CAMTASIA, OBS & SCREEN STUDIO ALTERNATIVE"
                    </text>
                    <text x="512" y="384" font-family={FONT_SANS} font-weight="700" font-size="104" letter-spacing="-3" fill={INK_PRIMARY}>
                        {self.title}
                    </text>
                    <text x="516" y="452" font-family={FONT_SANS} font-weight="400" font-size="42" fill={INK_SECONDARY}>
                        "Studio screen recording, auto-zoom & snapshots for Windows."
                    </text>

                    // GitHub Repository Bar
                    <rect x="516" y="492" width="1080" height="84" rx="18" fill={BG_CARD} stroke={ACCENT_BLUE} stroke-width="2.5" />
                    <text x="556" y="546" font-family={FONT_MONO} font-weight="600" font-size="34" fill={INK_PRIMARY}>
                        "github.com/HussienX123/edsimz-recorder"
                    </text>
                </g>

                {pill_nodes}
            </g>
        )
    }
}
