import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const remotionDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(remotionDir, '..');
const outDir = path.join(remotionDir, 'out');
const docsAssetsDir = path.join(repoRoot, 'docs', 'assets');

fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(docsAssetsDir, { recursive: true });

function findFfmpeg() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const winget = path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe');
  if (fs.existsSync(winget)) return winget;
  return 'ffmpeg';
}

const ffmpeg = findFfmpeg();
console.log('[1/4] Generating 48kHz stereo physical foley sound effects (0% music)...');
execFileSync(process.execPath, [path.join(__dirname, 'generate-foley-sfx.mjs')], {
  cwd: remotionDir,
  stdio: 'inherit',
});

const silentMp4 = path.join(outDir, 'video-silent.mp4');
const sfxWav = path.join(outDir, 'foley-sfx.wav');
const finalDocsMp4 = path.join(docsAssetsDir, 'edsimz-recorder-showcase.mp4');
const finalDocsGif = path.join(docsAssetsDir, 'edsimz-recorder-showcase.gif');

function findLocalBrowser() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const localBrowser = findLocalBrowser();
console.log('[2/4] Rendering 1920x1080 @ 60fps Remotion composition...', localBrowser ? `using ${localBrowser}` : '');
const remotionCli = path.join(remotionDir, 'node_modules', '@remotion', 'cli', 'remotion-cli.js');
const renderArgs = [
  remotionCli,
  'render',
  'src/index.ts',
  'EdSimzShowcase',
  silentMp4,
  '--codec=h264',
  '--crf=16',
  '--pixel-format=yuv420p',
  '--concurrency=6',
  '--port=5188',
];
if (localBrowser) {
  renderArgs.push(`--browser-executable=${localBrowser}`);
}
execFileSync(process.execPath, renderArgs, {
  cwd: remotionDir,
  stdio: 'inherit',
});

console.log('[3/4] Muxing & mastering Remotion H.264 video + 48kHz stereo foley SFX via FFmpeg...');
execFileSync(
  ffmpeg,
  [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    silentMp4,
    '-i',
    sfxWav,
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-b:a',
    '256k',
    '-ar',
    '48000',
    '-shortest',
    '-movflags',
    '+faststart',
    finalDocsMp4,
  ],
  { stdio: 'inherit' }
);

console.log('[4/4] Extracting inspection frames, README hero stills, poster, and palette-optimized GIF via FFmpeg...');
const extractions = [
  // Keyframes for visual QA + docs/assets
  { sec: '2.50', out: path.join(outDir, 'frame-act1-x.png') },
  { sec: '4.30', out: path.join(docsAssetsDir, 'showcase-poster.png') },
  { sec: '7.60', out: path.join(docsAssetsDir, 'scene-1-physics.png') },
  { sec: '14.30', out: path.join(docsAssetsDir, 'scene-2-cage.png') },
  { sec: '21.80', out: path.join(docsAssetsDir, 'scene-3-timeline.png') },
  { sec: '25.20', out: path.join(outDir, 'frame-act5-snip.png') },
  { sec: '26.90', out: path.join(docsAssetsDir, 'scene-4-snapshots.png') },
  { sec: '29.60', out: path.join(outDir, 'frame-act6-outro.png') },
];

for (const item of extractions) {
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      item.sec,
      '-i',
      finalDocsMp4,
      '-frames:v',
      '1',
      item.out,
    ],
    { stdio: 'inherit' }
  );
}

// High-craft 2-pass palette GIF for GitHub README autoplay preview (920px wide, 14fps)
execFileSync(
  ffmpeg,
  [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    finalDocsMp4,
    '-vf',
    'fps=13,scale=920:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=192:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4',
    '-loop',
    '0',
    finalDocsGif,
  ],
  { stdio: 'inherit' }
);

console.log('Showcase render complete:', finalDocsMp4);
