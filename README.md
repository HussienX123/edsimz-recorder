<div align="center">
  <img src="./docs/assets/icon.svg" alt="EdSimz Recorder Icon" width="108" height="108" />

  <h1>EdSimz Recorder</h1>

  <p>
    <strong>Free, Open-Source Screen Recorder, Automatic Cursor-Zoom Video Editor &amp; Code Snapshot Studio for Windows</strong>
  </p>

  <p>
    <a href="https://github.com/HussienX123/edsimz-recorder/releases/latest"><img src="https://img.shields.io/badge/Download-Windows%20x64%20(Free)-0A84FF?style=flat-square" alt="Download Free for Windows" /></a>
    <a href="https://opensource.org/licenses/MIT"><img src="https://img.shields.io/badge/License-MIT%20Open%20Source-30D158?style=flat-square" alt="MIT License" /></a>
    <a href="https://hussienx123.github.io/edsimz-recorder/"><img src="https://img.shields.io/badge/Website%20%26%20Video-Live%20Showcase-18181B?style=flat-square" alt="Official Website" /></a>
    <a href="https://hussienx123.github.io/edsimz-recorder/llms.txt"><img src="https://img.shields.io/badge/AI%20Index-llms.txt-27272D?style=flat-square" alt="llms.txt" /></a>
  </p>

  <p>
    <a href="https://github.com/HussienX123/edsimz-recorder/releases/latest"><strong>Download Free Windows Build</strong></a>
    &nbsp;&bull;&nbsp;
    <a href="https://hussienx123.github.io/edsimz-recorder/"><strong>Watch 1080p Showcase Video</strong></a>
    &nbsp;&bull;&nbsp;
    <a href="#edsimz-recorder-vs-camtasia-screen-studio-obs--loom"><strong>Compare vs. Camtasia &amp; OBS</strong></a>
    &nbsp;&bull;&nbsp;
    <a href="#frequently-asked-questions"><strong>FAQ</strong></a>
  </p>
</div>

---

**Updated December 2026:** **EdSimz Recorder** is a 100% free, MIT-licensed open-source Windows alternative to **Camtasia**, **Screen Studio**, **OBS Studio**, **Loom**, and **Cursorful**. It combines cursor-free 60 fps multi-monitor screen capture, zero-lag lookahead spring cursor smoothing, automatic click zoom, multi-track video and audio timeline editing, code snapshots, and 4K hardware WebCodecs MP4/WebM export with zero watermarks.

<div align="center">
  <a href="https://hussienx123.github.io/edsimz-recorder/">
    <img src="./docs/assets/edsimz-recorder-showcase.gif" alt="EdSimz Recorder — Official Motion-Graphic Showcase (Zero-Lag Cursor Physics, 45% Auto-Zoom Cage, Multi-Track Audio Editor & Code Snapshots)" width="100%" />
  </a>
</div>

> **Watch the full 1080p motion-graphic showcase with stereo studio audio (rendered programmatically in Rust with [`fframes`](https://github.com/dmtrKovalenko/fframes)):**
> **[https://hussienx123.github.io/edsimz-recorder/](https://hussienx123.github.io/edsimz-recorder/)** or download **[`edsimz-recorder-showcase.mp4`](https://github.com/HussienX123/edsimz-recorder/releases/download/v1.1.0/edsimz-recorder-showcase.mp4)**.

<table>
  <tr>
    <td width="50%">
      <img src="./docs/assets/scene-1-physics.png" alt="EdSimz Recorder 2-tau Lookahead Spring Cursor Smoothing vs Raw Mouse Jitter" />
      <sub><strong>01 &bull; Zero-Lag 2&tau; Cursor Physics:</strong> Win32 mouse hooks smoothed 104 ms ahead with 0.0 ms click lag.</sub>
    </td>
    <td width="50%">
      <img src="./docs/assets/scene-2-cage.png" alt="EdSimz Recorder 45% Deadzone Camera Cage Automatic Click Zoom" />
      <sub><strong>02 &bull; 45% Deadzone Camera Cage:</strong> Automatic click and dwell zoom without motion sickness.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./docs/assets/scene-3-timeline.png" alt="EdSimz Recorder Dual-Monitor Physical DPI Capture and Multi-Track Video Audio Timeline Editor" />
      <sub><strong>03 &bull; Dual-Screen &amp; Multi-Track Timeline:</strong> True physical DPI displays plus Video, Zoom, System Audio &amp; Mic lanes.</sub>
    </td>
    <td width="50%">
      <img src="./docs/assets/scene-4-snapshots.png" alt="EdSimz Recorder Alt+Shift+C Code Snapshot Studio and 4K Hardware WebCodecs Export" />
      <sub><strong>04 &bull; Code Snapshots &amp; 4K WebCodecs:</strong> Global <code>Alt+Shift+C</code> region/code cards and sequential hardware MP4/WebM export.</sub>
    </td>
  </tr>
</table>

---

## Key Facts at a Glance

- **EdSimz Recorder is 100% free forever** under the MIT open-source license with zero watermarks or time limits.
- **EdSimz Recorder replaces Camtasia ($179.88/yr) and Screen Studio ($229)** with native Windows 10 and Windows 11 desktop software.
- **EdSimz Recorder hides the raw OS pointer during capture** (`-draw_mouse 0`) and renders a crisp 4K vector cursor afterward.
- **EdSimz Recorder smooths hand tremor with a 2&tau; (104 ms) lookahead spring** so clicks land with 0.0 ms phase lag.
- **EdSimz Recorder prevents motion sickness** using a 45% deadzone camera cage during automatic click and dwell zooms.
- **EdSimz Recorder captures dual and multi-monitor hybrid-GPU setups** at true physical pixel DPI plus panoramic all-screen recording.
- **EdSimz Recorder includes a multi-track timeline editor** for video cuts, zoom blocks, system audio, voiceover mic, and music.
- **EdSimz Recorder includes a global Screenshot &amp; Code Snapshot Studio** (`Alt + Shift + C`) for bordered 2&times;/3&times; Retina PNG cards.
- **EdSimz Recorder runs 100% locally offline** with zero accounts, zero cloud uploads, and zero telemetry servers.

---

## EdSimz Recorder vs. Camtasia, Screen Studio, OBS &amp; Loom

| Feature | **EdSimz Recorder** | Camtasia | Screen Studio | OBS Studio | Loom | Cursorful |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Price** | **$0 Free Forever** | $179.88 / yr | $229 or $29/mo | $0 Free | $15 / mo | Paid SaaS |
| **License** | **MIT Open Source** | Proprietary | Proprietary | GPL v2 | Proprietary | Proprietary |
| **Windows 10 &amp; 11 Native** | **Yes (x64)** | Yes | No (macOS only) | Yes | Yes | Browser / Win |
| **Watermark-Free 4K Export** | **Yes (Unlimited)** | Paid only | Paid only | Yes | 5-min free cap | Paid tier |
| **Automatic Click &amp; Dwell Zoom** | **Yes (45% Cage)** | Manual keyframes | Yes | External plugins | No | Yes |
| **Lookahead Cursor Smoothing** | **Yes (2&tau; Spring)** | No | Yes | No (baked mouse) | No | Yes |
| **Post-Capture Cursor Restyling** | **Yes (4K SVG)** | Limited | Yes | No | No | Yes |
| **Multi-Track Video + Audio Editor** | **Yes (Built in)** | Yes | Single-track trim | No editor | Basic trim | Single track |
| **Screenshot &amp; Code Snapshots** | **Yes (`Alt+Shift+C`)** | Snagit sold extra | No | No | No | No |
| **100% Offline Local Privacy** | **Yes (Zero cloud)** | Account required | License check | Yes | Cloud upload | Cloud editor |

---

## Core Engineering Architecture

### 1. Decoupled Cursor Telemetry &amp; Zero-Lag `2τ` Lookahead Spring
Standard screen recorders capture the operating system cursor inside the video pixels: if your hand shakes, the jitter is permanent, and zooming into 1080p footage blurs the pointer.

EdSimz Recorder decouples capture into two synchronized streams:
1. **Cursor-Free Native Video (`ffmpeg -f gdigrab -draw_mouse 0`)**: Records clean physical pixels without the Windows cursor so there is never a duplicate ghost pointer behind your custom vector cursor.
2. **High-Frequency Win32 Input Hook (`uiohook-napi` + `GetCursorInfo`)**: Records physical cursor coordinates, mouse clicks, wheel scrolls, keyboard shortcut chords, and Win32 cursor shapes (`default`, `pointer`, `text`, `crosshair`, `grab`).

During playback and export, `src/engine/spring.ts` integrates an analytical **critically damped spring** ($\omega = 2 / \tau$, $\zeta = 1$) against future trajectory samples at $t + 2\tau$ (`104 ms` lookahead at $\tau = 52\text{ ms}$). Hand tremor disappears completely while the vector cursor arrives dead-center on buttons at the exact millisecond of every click (`0.0 ms` phase lag).

### 2. Automatic Click Zoom &amp; The 45% Deadzone Camera Cage
`src/engine/autoZoom.ts` clusters clicks and deliberate cursor dwells into editable timeline zoom blocks (`1.25×` to `2.8×`) while automatically suppressing zoom during rapid typing so text entry never whips the viewport around.

While zoomed in, **EdSimz Recorder** enforces a **45% Deadzone Camera Cage**:
- As long as your cursor works inside the central 45% of the zoomed frame, **camera drift is locked to `0.0 px`**.
- When the cursor pushes past the cage edge, the camera glides smoothly along with critically damped spring inertia.

### 3. Hybrid-GPU Multi-Monitor Physical DPI Engine
Windows laptops with hybrid GPUs (e.g., an internal 125%-DPI `1920×1080` panel on integrated graphics + an external `2400×1350` QHD monitor on discrete NVIDIA graphics) often cause Chromium `desktopCapturer` to hide one display or report scaled DIP dimensions.

`electron/main.ts` queries Win32 `[System.Windows.Forms.Screen]::AllScreens` and `GetDpiForMonitor` directly under `SetProcessDPIAware()`, exposing:
- Every connected physical monitor at its true pixel resolution
- Panoramic **All Displays** capture across your entire virtual desktop
- Individual DWM-framed application windows
- Simultaneous **multi-monitor freeze-frame region snipping** (`Alt + Shift + C`) across all screens at once

### 4. Multi-Track Video &amp; Audio Timeline Editor
Built directly into the desktop app with an Apple Pro Studio flat interface (zero visual clutter, zero gradients):
- **Video Track**: Non-destructive blade split (`B` or Split at Playhead), clip trimming, segment deletion, and full Undo/Redo (`Ctrl+Z` / `Ctrl+Y`).
- **Auto-Zoom Track**: Add, drag, resize, retarget, or delete zoom blocks (`1.25×` to `2.8×`) or regenerate automatic zooms in one click.
- **Multi-Track Audio Lanes**: Separate waveform lanes for **System Loopback Audio**, **Microphone Voiceover**, and imported **Background Music / SFX** (`.mp3`, `.wav`, `.ogg`, `.m4a`, `.flac`) with draggable offsets, trim handles, mute buttons, and `0%–200%` gain controls.

### 5. Screenshot &amp; Code Snapshot Studio (`Alt + Shift + C`)
Switch to the **Snapshots** tab or press `Alt + Shift + C` globally:
- **Screen / Window / Multi-Monitor Region Snip**: Frame any UI capture in calibrated flat architectural studio backdrops (`Graphite Studio`, `Midnight Slate`, `Gallery Paper`, `System Cobalt`, `Alpine Green`, and more) with macOS window chrome, crisp borders, arrows, rectangles, numbered step badges, and text callouts.
- **Code Snapshot Mode**: Paste TypeScript, JavaScript, Python, Rust, or JSON code to render syntax-highlighted developer cards (similar to Ray.so and Carbon) exported at `1×`, `2×`, or `3×` Retina PNG, WebP, JPEG, or straight to your clipboard.

### 6. Fast Sequential Hardware WebCodecs 4K Export
Instead of seeking an HTML5 `<video>` element frame-by-frame (which causes $O(N \cdot K)$ keyframe re-decoding and frame stutter), `src/engine/exporter.ts` uses:
- **`mediabunny` `CanvasSink.canvasesAtTimestamps()`** for sequential forward hardware `VideoDecoder` packet streaming
- **Pre-baked offscreen backdrop and drop-shadow sprite caches** in `src/engine/compositor.ts`
- **Hardware `VideoEncoder` (`avc1` H.264 MP4 via `mp4-muxer` &amp; `vp09` VP9 WebM via `webm-muxer`)** with event-driven `dequeue` backpressure and `OfflineAudioContext` multi-track audio mixing up to **4K UHD (`3840×2160`) @ 60 fps**.

---

## Motion-Graphic Showcase Scenes (`showcase/` — Built with `fframes`)

The repository includes its own programmatic motion-graphic video project in [`showcase/`](./showcase) built in Rust with [`dmtrKovalenko/fframes`](https://github.com/dmtrKovalenko/fframes):

| Scene | Timestamp | Mechanical Highlight |
| :--- | :--- | :--- |
| **01 &bull; Cursor Physics** | `00:00 – 00:05` | Raw jittery OS mouse input vs. `2τ` lookahead spring vector cursor &amp; click shockwave |
| **02 &bull; 45% Camera Cage** | `00:05 – 00:10` | `1.72×` automatic click zoom locking `0.0 px` drift inside the 45% deadzone cage |
| **03 &bull; Multi-Track Studio** | `00:10 – 00:16` | Dual physical displays (`1920×1080` + `2400×1350`) + Video, Zoom, System Audio &amp; Mic lanes |
| **04 &bull; Snapshots &amp; 4K** | `00:16 – 00:21` | `Alt+Shift+C` macOS-framed TypeScript code card + sequential hardware WebCodecs export |
| **05 &bull; Open-Source Finale** | `00:21 – 00:26` | Custom geometric app icon + `$0 Free Forever • Zero Watermarks • 100% Local & MIT` |

---

## Quick Start &amp; Installation

### Option A — Download Standalone Windows App (Recommended, Zero Setup)
1. Download the latest **`EdSimz-Recorder-Windows-x64.zip`** from **[GitHub Releases](https://github.com/HussienX123/edsimz-recorder/releases/latest)**.
2. Extract anywhere and launch **`EdSimz Recorder.exe`**.
3. *(Optional, recommended for cursor-free native capture)* Ensure FFmpeg is available on Windows:
   ```powershell
   winget install Gyan.FFmpeg
   ```

### Option B — Run &amp; Build from Source
```bash
git clone https://github.com/HussienX123/edsimz-recorder.git
cd edsimz-recorder
npm install

# Launch in live development mode (Vite + Electron)
npm run dev

# Run engine unit tests (spring physics, auto-zoom clustering, timeline math)
npm test

# Package standalone Windows executable with embedded custom .ico
npm run package:win
```

---

## Frequently Asked Questions

### What is the best free alternative to Camtasia for Windows?
**EdSimz Recorder** is a 100% free, MIT-licensed open-source alternative to Camtasia for Windows 10 and Windows 11. Unlike Camtasia's $179.88 annual subscription, EdSimz Recorder includes 60 fps screen recording, automatic cursor zoom, multi-track video and audio timeline editing, and 4K MP4 export with zero watermarks.

### Is there a free Screen Studio alternative for Windows?
Yes. Screen Studio is paid and macOS-only, while **EdSimz Recorder** brings automatic click-zoom camera motion, decoupled lookahead spring cursor smoothing, flat architectural backdrops, macOS and dark window frames, click ripples, and 4K 60 fps export natively to Windows completely free.

### How does EdSimz Recorder compare to OBS Studio for tutorials and product demos?
OBS Studio excels at live streaming, but it permanently bakes your raw mouse cursor into video frames and includes no timeline editor. **EdSimz Recorder** captures cursor-free video, smooths cursor movement afterward, automatically zooms onto clicks, and includes a built-in multi-track video and audio editor.

### Does EdSimz Recorder add a watermark or limit recording length?
No. **EdSimz Recorder** is free forever under the MIT open-source license with zero watermarks, zero recording time caps, zero resolution paywalls, and no account login.

### Is EdSimz Recorder a private offline alternative to Loom and Cursorful?
Yes. Every video recording, audio track, code snapshot, and 4K export is processed 100% locally on your computer with zero cloud uploads or telemetry.

---

## Repository Structure

```text
edsimz-recorder/
├── electron/               # Electron 35 main process, Win32 DPI display engine, FFmpeg cursor-free capture & preload IPC
├── src/
│   ├── components/         # Flat Apple-HIG Studio UI (RecorderSetup, StudioCanvas, TimelineEditor, InspectorPanel, SnapshotStudio)
│   ├── engine/             # Lookahead 2τ spring damper, 45% camera cage, auto-zoom clustering, OffscreenCanvas compositor & WebCodecs exporter
│   ├── shared/             # Strict TypeScript telemetry, project, audio track & snapshot types
│   └── store/              # External-store reactive studio state with non-destructive Undo/Redo history
├── build/                  # Custom flat geometric vector icon (icon.svg, icon.png, multi-size Windows icon.ico)
├── scripts/                # Windows .ico vector generator & standalone PE executable packager (rcedit)
├── showcase/               # Programmatic 1080p motion-graphic showcase film built in Rust with fframes
├── docs/                   # GitHub Pages SEO + AEO product hub (Schema.org JSON-LD, llms.txt, llms-full.txt, sitemap.xml)
└── tests/                  # Vitest unit tests for spring physics, auto-zoom & timeline splicing
```

## License

Released under the **[MIT License](./LICENSE)** — 100% free for personal, educational, open-source, and commercial use.
