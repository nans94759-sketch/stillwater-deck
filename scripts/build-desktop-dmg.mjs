import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const isLocalEdition =
  process.argv.includes('--local') || process.env.STILLWATER_BUILD_EDITION === 'local';
const productName = isLocalEdition ? '止水台 本地版' : '止水台';
const identifier = isLocalEdition ? 'com.stillwater.deck.local' : 'com.stillwater.deck';

// 1. Prepare clean frontend & bundled Node server resources
execFileSync('node', [path.join(ROOT, 'scripts', 'prepare-desktop-resources.mjs')], {
  cwd: ROOT,
  stdio: 'inherit',
});

// 2. Build Tauri .app bundle (automatically reuse local rsproxy-sparse cache if present)
const tauriArgs = ['tauri', 'build', '--bundles', 'app'];
let tempConfigPath = '';

try {
  if (isLocalEdition) {
    tempConfigPath = path.join(os.tmpdir(), `stillwater-local-tauri-${process.pid}.json`);
    fs.writeFileSync(
      tempConfigPath,
      JSON.stringify({ productName, identifier }, null, 2),
      'utf8'
    );
    tauriArgs.push('--config', tempConfigPath);
  }

  const cargoSrcDir = path.join(os.homedir(), '.cargo', 'registry', 'src');
  const hasRsproxyCache =
    fs.existsSync(cargoSrcDir) &&
    fs.readdirSync(cargoSrcDir).some((entry) => entry.startsWith('rsproxy.cn-'));
  if (hasRsproxyCache && !process.env.STILLWATER_CARGO_ONLINE) {
    tauriArgs.push(
      '--',
      '--offline',
      '--config',
      'source.crates-io.replace-with="rsproxy-sparse"',
      '--config',
      'source.rsproxy-sparse.registry="sparse+https://rsproxy.cn/index/"'
    );
  }

  console.log(`[desktop:build] Building Tauri macOS .app bundle (${productName})...`);
  execFileSync('npx', tauriArgs, {
    cwd: ROOT,
    stdio: 'inherit',
  });
} finally {
  if (tempConfigPath && fs.existsSync(tempConfigPath)) {
    fs.rmSync(tempConfigPath, { force: true });
  }
}

const appBundleName = `${productName}.app`;
const appPath = path.join(
  ROOT,
  'src-tauri',
  'target',
  'release',
  'bundle',
  'macos',
  appBundleName
);
const nodeSidecar = path.join(appPath, 'Contents', 'MacOS', 'stillwater-node');

// 3. Re-sign nested Node sidecar & .app cleanly (ad-hoc unless APPLE_SIGNING_IDENTITY is set)
const identity = process.env.APPLE_SIGNING_IDENTITY?.trim() || '-';
console.log(`[desktop:build] Signing .app bundle with identity "${identity}"...`);
execFileSync('codesign', ['--force', '--sign', identity, nodeSidecar], { stdio: 'inherit' });
execFileSync('codesign', ['--force', '--sign', identity, appPath], { stdio: 'inherit' });
execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath], {
  stdio: 'inherit',
});

// 4. Build clean compressed drag-to-Applications .dmg from the signed .app
const dmgDir = path.join(ROOT, 'src-tauri', 'target', 'release', 'bundle', 'dmg');
fs.mkdirSync(dmgDir, { recursive: true });
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const dmgName = isLocalEdition
  ? `止水台_本地版_${pkg.version}_aarch64.dmg`
  : `止水台_${pkg.version}_aarch64.dmg`;
const dmgPath = path.join(dmgDir, dmgName);
const stagingDir = path.join(dmgDir, '.dmg-staging');

fs.rmSync(stagingDir, { recursive: true, force: true });
fs.rmSync(dmgPath, { force: true });
fs.mkdirSync(stagingDir, { recursive: true });

// Preserve symlinks & extended attributes/signatures via ditto
execFileSync('ditto', [appPath, path.join(stagingDir, appBundleName)], { stdio: 'inherit' });
fs.symlinkSync('/Applications', path.join(stagingDir, 'Applications'));

console.log(`[desktop:build] Creating compressed DMG: ${dmgPath}`);
execFileSync(
  'hdiutil',
  [
    'create',
    '-volname',
    productName,
    '-srcfolder',
    stagingDir,
    '-ov',
    '-format',
    'UDZO',
    '-imagekey',
    'zlib-level=9',
    dmgPath,
  ],
  { stdio: 'inherit' }
);
fs.rmSync(stagingDir, { recursive: true, force: true });

// Remove intermediate bundle/macos/*.app after packing .dmg so macOS Spotlight/Apps
// does not show duplicate app icons alongside /Applications/*.app.
const lsregister =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
if (fs.existsSync(lsregister)) {
  try {
    execFileSync(lsregister, ['-u', appPath], { stdio: 'ignore' });
  } catch {
    // Ignore if already unregistered
  }
}
fs.rmSync(appPath, { recursive: true, force: true });

const dmgSizeMb = (fs.statSync(dmgPath).size / (1024 * 1024)).toFixed(1);
console.log(`\n[desktop:build] Done!`);
console.log(`  DMG: ${dmgPath} (${dmgSizeMb} MB)`);
console.log(`  (Intermediate .app cleaned up to prevent duplicate Spotlight/Apps icons)`);
