import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rcedit } from 'rcedit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const electronDist = path.join(rootDir, 'node_modules', 'electron', 'dist');
const releaseDir = path.join(rootDir, 'release', 'EdSimz Recorder');
const resourcesDir = path.join(releaseDir, 'resources');
const appDir = path.join(resourcesDir, 'app');
const buildIconDir = path.join(rootDir, 'build');

if (!fs.existsSync(electronDist)) {
  throw new Error(`Electron runtime not found at: ${electronDist}`);
}

if (fs.existsSync(releaseDir)) {
  fs.rmSync(releaseDir, { recursive: true, force: true });
}

fs.mkdirSync(releaseDir, { recursive: true });
fs.cpSync(electronDist, releaseDir, { recursive: true });

const defaultAsar = path.join(resourcesDir, 'default_app.asar');
if (fs.existsSync(defaultAsar)) {
  fs.rmSync(defaultAsar, { force: true });
}

fs.mkdirSync(appDir, { recursive: true });

const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const appVersion = rootPkg.version ?? '1.1.0';
const appPkg = {
  name: rootPkg.name,
  productName: rootPkg.productName ?? 'EdSimz Recorder',
  version: appVersion,
  description: rootPkg.description,
  main: 'dist-electron/main.cjs',
};
fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify(appPkg, null, 2), 'utf8');

fs.cpSync(path.join(rootDir, 'dist'), path.join(appDir, 'dist'), { recursive: true });
fs.cpSync(path.join(rootDir, 'dist-electron'), path.join(appDir, 'dist-electron'), {
  recursive: true,
});

const appBuildDir = path.join(appDir, 'build');
fs.mkdirSync(appBuildDir, { recursive: true });
for (const iconFile of ['icon.ico', 'icon.png', 'icon.svg']) {
  const srcIcon = path.join(buildIconDir, iconFile);
  if (fs.existsSync(srcIcon)) {
    fs.copyFileSync(srcIcon, path.join(appBuildDir, iconFile));
  }
}

for (const nativeDep of ['uiohook-napi', 'node-gyp-build']) {
  const srcDep = path.join(rootDir, 'node_modules', nativeDep);
  if (fs.existsSync(srcDep)) {
    const destDep = path.join(appDir, 'node_modules', nativeDep);
    fs.mkdirSync(path.dirname(destDep), { recursive: true });
    fs.cpSync(srcDep, destDep, { recursive: true });
  }
}

const srcExe = path.join(releaseDir, 'electron.exe');
const destExe = path.join(releaseDir, 'EdSimz Recorder.exe');
if (fs.existsSync(srcExe)) {
  fs.renameSync(srcExe, destExe);
}

const icoPath = path.join(buildIconDir, 'icon.ico');
if (fs.existsSync(destExe) && fs.existsSync(icoPath)) {
  await rcedit(destExe, {
    icon: icoPath,
    'file-version': appVersion,
    'product-version': appVersion,
    'version-string': {
      ProductName: 'EdSimz Recorder',
      FileDescription: 'EdSimz Recorder — Free Screen Recorder & Motion Studio',
      CompanyName: 'EdSimz',
      InternalFilename: 'EdSimz Recorder',
      OriginalFilename: 'EdSimz Recorder.exe',
      LegalCopyright: 'MIT License — Free & Open Source',
    },
  });
  console.log(`Embedded custom app icon and PE version resources into: ${destExe}`);
}

console.log(`Packaged Windows desktop app: ${destExe}`);
