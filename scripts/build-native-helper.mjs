import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const csPath = path.join(rootDir, 'electron', 'EdSimzNativeHelper.cs');
const outDir = path.join(rootDir, 'dist-electron');
const outExe = path.join(outDir, 'edsimz-native-helper.exe');

if (process.platform !== 'win32') {
  console.log('Skipping Windows native helper compilation on non-win32 platform.');
  process.exit(0);
}

const fxDir = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319';
const cscPath = path.join(fxDir, 'csc.exe');
const wpfDir = path.join(fxDir, 'WPF');

if (!fs.existsSync(cscPath)) {
  throw new Error(`csc.exe not found at ${cscPath}`);
}

fs.mkdirSync(outDir, { recursive: true });

execFileSync(
  cscPath,
  [
    '/nologo',
    '/optimize+',
    '/platform:x64',
    '/target:exe',
    `/out:${outExe}`,
    '/r:System.dll',
    '/r:System.Core.dll',
    '/r:System.Drawing.dll',
    '/r:System.Windows.Forms.dll',
    `/r:${path.join(wpfDir, 'UIAutomationClient.dll')}`,
    `/r:${path.join(wpfDir, 'UIAutomationTypes.dll')}`,
    `/r:${path.join(wpfDir, 'WindowsBase.dll')}`,
    csPath,
  ],
  { stdio: 'inherit' }
);

console.log(`Compiled fast Win32 native helper (${Math.round(fs.statSync(outExe).size / 1024)} KB): ${outExe}`);
