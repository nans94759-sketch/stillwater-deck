import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expandHomePath } from './system.js';
import type {
  DiscoveredSshHost,
  ServerConfig,
  ServerContainerInfo,
  ServerMetrics,
  ServerPortInfo,
  ServerProcessInfo,
} from '../shared/types.js';

const execFileAsync = promisify(execFile);

const REMOTE_PROBE_SCRIPT = [
  'echo "===HOST==="; hostname',
  'echo "===OS==="; (. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME") || uname -o',
  'echo "===KERNEL==="; uname -sr',
  'echo "===UPTIME==="; cat /proc/uptime 2>/dev/null || echo "0 0"',
  'echo "===LOAD==="; cat /proc/loadavg 2>/dev/null || echo "0 0 0"',
  'echo "===CORES==="; nproc 2>/dev/null || echo 1',
  'echo "===CPU==="; read _ a1 b1 c1 d1 e1 f1 g1 _ < /proc/stat; sleep 0.3; read _ a2 b2 c2 d2 e2 f2 g2 _ < /proc/stat; t1=$((a1+b1+c1+d1+e1+f1+g1)); t2=$((a2+b2+c2+d2+e2+f2+g2)); id=$((d2-d1+e2-e1)); td=$((t2-t1)); if [ "$td" -gt 0 ]; then echo $(( (td-id)*100/td )); else echo 0; fi',
  'echo "===MEM==="; free -m | awk \'/^Mem:/ {print $2, $3, $7}\'',
  'echo "===DISK==="; df -Pm / | awk \'NR==2 {print $2, $3, $4, $5}\'',
  'echo "===PORTS==="; ss -tlnp 2>/dev/null | awk \'NR>1 {print $4, $6}\' | head -n 30',
  'echo "===PROCS==="; ps -eo pid,comm,%cpu,%mem --sort=-%mem | awk \'NR>1 && NR<=7 {print $1, $2, $3, $4}\'',
  'echo "===DOCKER==="; command -v docker >/dev/null && docker ps -a --format "{{.Names}}|{{.Status}}" 2>/dev/null | head -n 15 || true',
].join('\n');

interface MetricsCacheEntry {
  expiresAt: number;
  metrics: ServerMetrics;
}

const CACHE_TTL_MS = 25 * 1000;
const metricsCache = new Map<string, MetricsCacheEntry>();

function isValidHost(host: string): boolean {
  return /^[A-Za-z0-9._:-]+$/.test(host.trim());
}

function isValidUser(user: string): boolean {
  return /^[A-Za-z0-9._-]+$/.test(user.trim());
}

function parseSections(output: string): Record<string, string[]> {
  const sections: Record<string, string[]> = {};
  let current = '';
  for (const rawLine of output.split(/\r?\n/)) {
    const marker = rawLine.match(/^===([A-Z]+)===$/);
    if (marker) {
      current = marker[1];
      sections[current] = [];
      continue;
    }
    if (current && rawLine.trim()) {
      sections[current].push(rawLine.trim());
    }
  }
  return sections;
}

function parsePorts(lines: string[]): ServerPortInfo[] {
  const portMap = new Map<number, ServerPortInfo>();

  for (const line of lines) {
    const parts = line.split(/\s+/);
    const addr = parts[0] || '';
    const procPart = parts.slice(1).join(' ');
    const portMatch = addr.match(/:(\d+)$/);
    if (!portMatch) continue;
    const port = Number(portMatch[1]);
    if (!Number.isFinite(port)) continue;

    const procMatch = procPart.match(/\("([^"]+)"/);
    const processName = procMatch ? procMatch[1] : 'unknown';
    const isLocal =
      addr.startsWith('127.') ||
      addr.startsWith('[::1]') ||
      addr.includes('%lo:');
    const scope: 'public' | 'local' = isLocal ? 'local' : 'public';

    const existing = portMap.get(port);
    if (!existing || (existing.scope === 'local' && scope === 'public')) {
      portMap.set(port, { port, process: processName, scope });
    }
  }

  return Array.from(portMap.values()).sort((a, b) => {
    if (a.scope !== b.scope) return a.scope === 'public' ? -1 : 1;
    return a.port - b.port;
  });
}

function parseProcesses(lines: string[]): ServerProcessInfo[] {
  const procs: ServerProcessInfo[] = [];
  for (const line of lines) {
    const parts = line.split(/\s+/);
    if (parts.length < 4) continue;
    procs.push({
      pid: parts[0],
      command: parts[1],
      cpu: Number(parts[2]) || 0,
      mem: Number(parts[3]) || 0,
    });
  }
  return procs;
}

function parseContainers(lines: string[]): ServerContainerInfo[] {
  const items: ServerContainerInfo[] = [];
  for (const line of lines) {
    const [name, ...rest] = line.split('|');
    if (!name) continue;
    const status = rest.join('|').trim();
    const lower = status.toLowerCase();
    const healthy =
      lower.startsWith('up') &&
      !lower.includes('unhealthy') &&
      !lower.includes('restarting');
    items.push({ name: name.trim(), status, healthy });
  }
  return items;
}

function offlineMetrics(serverId: string, latencyMs: number, error: string): ServerMetrics {
  return {
    serverId,
    online: false,
    latencyMs,
    checkedAt: new Date().toISOString(),
    hostname: '',
    os: '',
    kernel: '',
    uptimeSeconds: 0,
    cpuCores: 0,
    cpuPercent: 0,
    loadAvg: ['0', '0', '0'],
    memTotalMb: 0,
    memUsedMb: 0,
    memAvailableMb: 0,
    memPercent: 0,
    diskTotalGb: 0,
    diskUsedGb: 0,
    diskAvailableGb: 0,
    diskPercent: 0,
    ports: [],
    topProcesses: [],
    containers: [],
    error,
  };
}

export async function probeServer(
  server: ServerConfig,
  forceRefresh = false
): Promise<ServerMetrics> {
  const cached = metricsCache.get(server.id);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.metrics;
  }

  if (!isValidHost(server.host) || !isValidUser(server.user)) {
    return offlineMetrics(server.id, 0, '主机地址或用户名格式无效');
  }

  const port = Number(server.port) || 22;
  const sshArgs: string[] = [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=5',
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-p',
    String(port),
  ];

  if (server.identityFile?.trim()) {
    const resolvedKey = expandHomePath(server.identityFile);
    try {
      await fs.access(resolvedKey);
    } catch {
      return offlineMetrics(server.id, 0, `本机未找到私钥文件：${resolvedKey}`);
    }
    sshArgs.push('-i', resolvedKey);
  }

  sshArgs.push(`${server.user.trim()}@${server.host.trim()}`, REMOTE_PROBE_SCRIPT);

  const startedAt = Date.now();
  try {
    const { stdout } = await execFileAsync('/usr/bin/ssh', sshArgs, {
      timeout: 9000,
      maxBuffer: 256 * 1024,
    });
    const latencyMs = Math.max(1, Date.now() - startedAt - 300); // subtract 0.3s CPU sample window
    const s = parseSections(stdout);

    const uptimeSeconds = Math.floor(Number((s.UPTIME?.[0] || '0').split(/\s+/)[0]) || 0);
    const loadParts = (s.LOAD?.[0] || '0 0 0').split(/\s+/);
    const cpuCores = Number(s.CORES?.[0]) || 1;
    const cpuPercent = Math.max(0, Math.min(100, Number(s.CPU?.[0]) || 0));

    const memParts = (s.MEM?.[0] || '0 0 0').split(/\s+/).map(Number);
    const memTotalMb = memParts[0] || 0;
    const memUsedMb = memParts[1] || 0;
    const memAvailableMb = memParts[2] || Math.max(0, memTotalMb - memUsedMb);
    const memPercent = memTotalMb > 0 ? Math.round((memUsedMb / memTotalMb) * 100) : 0;

    const diskParts = (s.DISK?.[0] || '0 0 0 0%').split(/\s+/);
    const diskTotalGb = Math.round(((Number(diskParts[0]) || 0) / 1024) * 10) / 10;
    const diskUsedGb = Math.round(((Number(diskParts[1]) || 0) / 1024) * 10) / 10;
    const diskAvailableGb = Math.round(((Number(diskParts[2]) || 0) / 1024) * 10) / 10;
    const diskPercent = Number((diskParts[3] || '0').replace('%', '')) || 0;

    const metrics: ServerMetrics = {
      serverId: server.id,
      online: true,
      latencyMs,
      checkedAt: new Date().toISOString(),
      hostname: s.HOST?.[0] || server.host,
      os: s.OS?.[0] || 'Linux',
      kernel: s.KERNEL?.[0] || '',
      uptimeSeconds,
      cpuCores,
      cpuPercent,
      loadAvg: [loadParts[0] || '0', loadParts[1] || '0', loadParts[2] || '0'],
      memTotalMb,
      memUsedMb,
      memAvailableMb,
      memPercent,
      diskTotalGb,
      diskUsedGb,
      diskAvailableGb,
      diskPercent,
      ports: parsePorts(s.PORTS || []),
      topProcesses: parseProcesses(s.PROCS || []),
      containers: parseContainers(s.DOCKER || []),
    };

    metricsCache.set(server.id, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      metrics,
    });
    return metrics;
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const rawMsg = err instanceof Error ? err.message : 'SSH 连接失败';
    const shortMsg = rawMsg.includes('Permission denied')
      ? 'SSH 密钥认证被拒绝，请检查私钥路径或权限'
      : rawMsg.includes('timed out') || rawMsg.includes('TIMEOUT')
        ? 'SSH 连接超时（主机可能离线或防火墙拦截）'
        : rawMsg.split('\n')[0].slice(0, 140);
    const fallback = offlineMetrics(server.id, latencyMs, shortMsg);
    metricsCache.set(server.id, {
      expiresAt: Date.now() + 8000,
      metrics: fallback,
    });
    return fallback;
  }
}

export async function probeAllServers(
  servers: ServerConfig[],
  forceRefresh = false
): Promise<Record<string, ServerMetrics>> {
  const pairs = await Promise.all(
    servers.map(async (srv) => [srv.id, await probeServer(srv, forceRefresh)] as const)
  );
  return Object.fromEntries(pairs);
}

function shellQuote(arg: string): string {
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

export async function openSshTerminal(server: ServerConfig): Promise<void> {
  if (!isValidHost(server.host) || !isValidUser(server.user)) {
    throw new Error('主机或用户名包含非法字符');
  }
  const port = Math.max(1, Math.min(65535, Number(server.port) || 22));
  const cmdParts = ['ssh', '-p', String(port)];
  if (server.identityFile?.trim()) {
    const resolvedKey = expandHomePath(server.identityFile);
    await fs.access(resolvedKey);
    cmdParts.push('-i', shellQuote(resolvedKey));
  }
  cmdParts.push(`${server.user.trim()}@${server.host.trim()}`);
  const sshCommand = cmdParts.join(' ');
  const appleScript = `tell application "Terminal"\nactivate\ndo script "${sshCommand.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"\nend tell`;
  await execFileAsync('/usr/bin/osascript', ['-e', appleScript]);
}

export function parseSshConfigText(text: string, homeDir = os.homedir()): DiscoveredSshHost[] {
  const hosts: DiscoveredSshHost[] = [];
  let current: {
    aliases: string[];
    hostName?: string;
    user?: string;
    port?: number;
    identityFile?: string;
  } | null = null;

  const flush = () => {
    if (!current || !current.hostName) return;
    const alias = current.aliases.find((a) => !/[*?]/.test(a));
    if (!alias) return;
    let keyPath = (current.identityFile || '').trim();
    if (keyPath.startsWith('~/')) {
      keyPath = `~/${keyPath.slice(2)}`;
    } else if (keyPath.startsWith(homeDir + '/')) {
      keyPath = `~/${keyPath.slice(homeDir.length + 1)}`;
    }
    hosts.push({
      name: alias,
      host: current.hostName.trim(),
      user: (current.user || 'root').trim(),
      port: Number.isFinite(current.port) && current.port! > 0 ? current.port! : 22,
      keyPath,
    });
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const match = line.match(/^([A-Za-z]+)\s+(.+)$/);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const val = match[2].trim().replace(/^['"]|['"]$/g, '');

    if (key === 'host') {
      flush();
      const aliases = val.split(/\s+/).filter(Boolean);
      const hasConcrete = aliases.some((a) => !/[*?]/.test(a));
      current = hasConcrete ? { aliases } : null;
      continue;
    }
    if (!current) continue;
    if (key === 'hostname') current.hostName = val;
    else if (key === 'user') current.user = val;
    else if (key === 'port') {
      const p = Number(val);
      if (Number.isFinite(p) && p > 0 && p <= 65535) current.port = p;
    } else if (key === 'identityfile' && !current.identityFile) {
      current.identityFile = val;
    }
  }
  flush();
  return hosts;
}

export async function discoverSshHosts(homeDir = os.homedir()): Promise<DiscoveredSshHost[]> {
  const sshConfigPath = path.join(homeDir, '.ssh', 'config');
  try {
    const text = await fs.readFile(sshConfigPath, 'utf-8');
    return parseSshConfigText(text, homeDir);
  } catch {
    return [];
  }
}
