import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const buildDir = path.join(rootDir, 'build');
const publicDir = path.join(rootDir, 'public');
const docsAssetsDir = path.join(rootDir, 'docs', 'assets');

fs.mkdirSync(buildDir, { recursive: true });
fs.mkdirSync(publicDir, { recursive: true });
fs.mkdirSync(docsAssetsDir, { recursive: true });

// Render flat geometric vector icon via .NET System.Drawing at 1024px master + downsampled multi-size PNGs
const psScriptPath = path.join(buildDir, '_render_icons.ps1');
const psScript = `
Add-Type -AssemblyName System.Drawing

function New-RoundedRectPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2.0
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

$master = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($master)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
$g.Clear([System.Drawing.Color]::Transparent)

# 1. Base Squircle (#16161A) + Hairline (#2E2E36)
$basePath = New-RoundedRectPath 48 48 928 928 216
$baseBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 0x16, 0x16, 0x1A))
$g.FillPath($baseBrush, $basePath)

$borderPath = New-RoundedRectPath 54 54 916 916 210
$borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 0x2E, 0x2E, 0x36), 12)
$g.DrawPath($borderPen, $borderPath)

# 2. Inner Studio Stage (#1F1F25)
$stagePath = New-RoundedRectPath 136 136 752 752 148
$stageBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 0x1F, 0x1F, 0x25))
$stagePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 0x2C, 0x2C, 0x35), 8)
$g.FillPath($stageBrush, $stagePath)
$g.DrawPath($stagePen, $stagePath)

# 3. Viewfinder Corner Brackets (#F5F5F7)
$bracketPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 0xF5, 0xF5, 0xF7), 46)
$bracketPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$bracketPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$bracketPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

# Top-Left
$tl = [System.Drawing.PointF[]]@(
  (New-Object System.Drawing.PointF(248, 358)),
  (New-Object System.Drawing.PointF(248, 248)),
  (New-Object System.Drawing.PointF(358, 248))
)
$g.DrawLines($bracketPen, $tl)

# Top-Right
$tr = [System.Drawing.PointF[]]@(
  (New-Object System.Drawing.PointF(666, 248)),
  (New-Object System.Drawing.PointF(776, 248)),
  (New-Object System.Drawing.PointF(776, 358))
)
$g.DrawLines($bracketPen, $tr)

# Bottom-Left
$bl = [System.Drawing.PointF[]]@(
  (New-Object System.Drawing.PointF(248, 666)),
  (New-Object System.Drawing.PointF(248, 776)),
  (New-Object System.Drawing.PointF(358, 776))
)
$g.DrawLines($bracketPen, $bl)

# 4. Outer Ring (#32323C) + Flat Signal-Red Record Core (#FF453A)
$ringPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 0x34, 0x34, 0x3F), 24)
$g.DrawEllipse($ringPen, 308, 308, 368, 368)

$redBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 0xFF, 0x45, 0x3A))
$g.FillEllipse($redBrush, 364, 364, 256, 256)

# 5. Overlapping Precision Vector Cursor (#0A84FF with #16161A knockout outline)
$cursorPts = [System.Drawing.PointF[]]@(
  (New-Object System.Drawing.PointF(552, 536)),
  (New-Object System.Drawing.PointF(834, 654)),
  (New-Object System.Drawing.PointF(700, 706)),
  (New-Object System.Drawing.PointF(648, 840))
)
$cursorPath = New-Object System.Drawing.Drawing2D.GraphicsPath
$cursorPath.AddPolygon($cursorPts)

$knockoutPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 0x16, 0x16, 0x1A), 42)
$knockoutPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
$g.DrawPath($knockoutPen, $cursorPath)

$blueBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 0x0A, 0x84, 0xFF))
$g.FillPath($blueBrush, $cursorPath)

$sizes = @(512, 256, 128, 64, 48, 32, 16)
foreach ($sz in $sizes) {
  $bmp = New-Object System.Drawing.Bitmap($sz, $sz, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $sg = [System.Drawing.Graphics]::FromImage($bmp)
  $sg.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $sg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $sg.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $sg.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $sg.DrawImage($master, 0, 0, $sz, $sz)
  $outPath = Join-Path $args[0] ("icon-" + $sz + ".png")
  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $sg.Dispose()
  $bmp.Dispose()
}

$g.Dispose()
$master.Dispose()
`;

fs.writeFileSync(psScriptPath, psScript, 'utf8');
try {
  execFileSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psScriptPath, buildDir],
    { stdio: 'inherit' }
  );
} finally {
  fs.rmSync(psScriptPath, { force: true });
}

// Assemble multi-resolution Windows ICO (256, 128, 64, 48, 32, 16) using PNG-compressed frames
const icoSizes = [256, 128, 64, 48, 32, 16];
const frames = icoSizes.map((size) => ({
  size,
  bytes: fs.readFileSync(path.join(buildDir, `icon-${size}.png`)),
}));

const headerSize = 6;
const dirEntrySize = 16;
let dataOffset = headerSize + dirEntrySize * frames.length;
const totalBytes = dataOffset + frames.reduce((acc, f) => acc + f.bytes.length, 0);
const icoBuf = Buffer.alloc(totalBytes);

// ICONDIR header: Reserved=0, Type=1 (ICO), Count=frames.length
icoBuf.writeUInt16LE(0, 0);
icoBuf.writeUInt16LE(1, 2);
icoBuf.writeUInt16LE(frames.length, 4);

frames.forEach((frame, idx) => {
  const entryOffset = headerSize + idx * dirEntrySize;
  icoBuf.writeUInt8(frame.size === 256 ? 0 : frame.size, entryOffset + 0); // Width (0 = 256)
  icoBuf.writeUInt8(frame.size === 256 ? 0 : frame.size, entryOffset + 1); // Height (0 = 256)
  icoBuf.writeUInt8(0, entryOffset + 2); // Color count
  icoBuf.writeUInt8(0, entryOffset + 3); // Reserved
  icoBuf.writeUInt16LE(1, entryOffset + 4); // Color planes
  icoBuf.writeUInt16LE(32, entryOffset + 6); // Bits per pixel
  icoBuf.writeUInt32LE(frame.bytes.length, entryOffset + 8); // Image size
  icoBuf.writeUInt32LE(dataOffset, entryOffset + 12); // Image offset

  frame.bytes.copy(icoBuf, dataOffset);
  dataOffset += frame.bytes.length;
});

const icoPath = path.join(buildDir, 'icon.ico');
fs.writeFileSync(icoPath, icoBuf);

// Copy primary PNGs and SVGs for app window, favicon, docs, and README
fs.copyFileSync(path.join(buildDir, 'icon-512.png'), path.join(buildDir, 'icon.png'));
fs.copyFileSync(path.join(buildDir, 'icon-512.png'), path.join(docsAssetsDir, 'icon.png'));
fs.copyFileSync(path.join(buildDir, 'icon.svg'), path.join(publicDir, 'icon.svg'));
fs.copyFileSync(path.join(buildDir, 'icon.svg'), path.join(docsAssetsDir, 'icon.svg'));
fs.copyFileSync(icoPath, path.join(publicDir, 'favicon.ico'));
fs.copyFileSync(icoPath, path.join(docsAssetsDir, 'favicon.ico'));

for (const sz of [512, 128, 64, 48, 32, 16]) {
  fs.rmSync(path.join(buildDir, `icon-${sz}.png`), { force: true });
}

console.log(`Generated build/icon.ico (${icoBuf.length} bytes), build/icon.png, and build/icon.svg`);
