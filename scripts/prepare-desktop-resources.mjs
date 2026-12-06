import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function findBun() {
  const candidates = [
    path.join(os.homedir(), '.bun', 'bin', 'bun'),
    '/opt/homebrew/bin/bun',
    '/usr/local/bin/bun',
    'bun',
  ];
  for (const c of candidates) {
    if (c === 'bun' || fs.existsSync(c)) return c;
  }
  throw new Error('未找到 bun 打包工具，无法生成服务端单文件包');
}

const bunBin = findBun();
const serverOutDir = path.join(ROOT, 'src-tauri', 'resources', 'server');
const distOutDir = path.join(ROOT, 'src-tauri', 'resources', 'dist');
fs.mkdirSync(serverOutDir, { recursive: true });

console.log('[desktop:prepare] Building frontend dist/ via Vite...');
execFileSync('npx', ['vite', 'build'], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, NODE_ENV: 'production' },
});

// Copy dist/ into src-tauri/resources/dist excluding personal expert-slides/
fs.rmSync(distOutDir, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'dist'), distOutDir, {
  recursive: true,
  filter: (src) => {
    const rel = path.relative(path.join(ROOT, 'dist'), src);
    if (rel === 'expert-slides' || rel.startsWith(`expert-slides${path.sep}`)) {
      return false;
    }
    return true;
  },
});

console.log('[desktop:prepare] Bundling standalone Node server & MCP scripts...');
execFileSync(
  bunBin,
  [
    'build',
    'server/index.ts',
    '--target=node',
    '--format=cjs',
    '--outfile',
    path.join(serverOutDir, 'index.cjs'),
  ],
  {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production' },
  }
);

execFileSync(
  bunBin,
  [
    'build',
    'server/mcp.ts',
    '--target=node',
    '--format=cjs',
    '--outfile',
    path.join(serverOutDir, 'mcp.cjs'),
  ],
  {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production' },
  }
);

const sidecarPath = path.join(
  ROOT,
  'src-tauri',
  'binaries',
  'stillwater-node-aarch64-apple-darwin'
);
if (!fs.existsSync(sidecarPath)) {
  throw new Error(
    `缺少官方独立 Node 二进制：${sidecarPath}\n请先下载 node-v24.x-darwin-arm64 并提取 bin/node 至该路径。`
  );
}

console.log('[desktop:prepare] Ready! Clean dist/ (no expert-slides) + server/index.cjs + server/mcp.cjs + stillwater-node verified.');
