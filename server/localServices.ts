import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveProjectRoot } from './store.js';
import { classifyLocalProcess, type SafetyContext } from '../shared/localServiceSafety.js';
import type {
  LocalDockerContainer,
  LocalHostSummary,
  LocalServiceItem,
  LocalServicePort,
  LocalServicesSnapshot,
  StopLocalServiceResult,
  StopLocalServiceTarget,
} from '../shared/types.js';

const execFileAsync = promisify(execFile);

interface PsRow {
  pid: number;
  ppid: number;
  uid: number;
  cpuPercent: number;
  memoryMb: number;
  elapsed: string;
  comm: string;
  command: string;
}

const SNAPSHOT_TTL_MS = 3000;
let cachedSnapshot: { expiresAt: number; data: LocalServicesSnapshot } | null = null;

function parseListeningPorts(lsofOutput: string): Map<number, LocalServicePort[]> {
  const byPid = new Map<number, LocalServicePort[]>();
  let currentPid: number | null = null;

  for (const line of lsofOutput.split(/\r?\n/)) {
    if (!line) continue;
    const tag = line[0];
    const value = line.slice(1);
    if (tag === 'p') {
      const parsed = Number(value);
      currentPid = Number.isFinite(parsed) ? parsed : null;
      continue;
    }
    if (tag === 'n' && currentPid !== null) {
      // Examples: 127.0.0.1:8830, [::1]:3000, *:5173
      const match = value.match(/^(.*):(\d+)$/);
      if (!match) continue;
      const rawHost = match[1].replace(/^\[|\]$/g, '');
      const port = Number(match[2]);
      if (!Number.isFinite(port)) continue;
      const isLocal = rawHost === '127.0.0.1' || rawHost === '::1' || rawHost === 'localhost';
      const scope: 'local' | 'public' = isLocal ? 'local' : 'public';
      const list = byPid.get(currentPid) ?? [];
      const existing = list.find((p) => p.port === port);
      if (!existing) {
        list.push({ port, host: rawHost || '*', scope });
      } else if (existing.scope === 'local' && scope === 'public') {
        existing.scope = 'public';
        existing.host = rawHost || '*';
      }
      byPid.set(currentPid, list);
    }
  }

  for (const [, list] of byPid) {
    list.sort((a, b) => a.port - b.port);
  }
  return byPid;
}

async function readProcessTable(): Promise<Map<number, PsRow>> {
  const [metaRes, argsRes] = await Promise.all([
    execFileAsync('/bin/ps', ['-Ao', 'pid=,ppid=,uid=,%cpu=,rss=,etime='], {
      maxBuffer: 8 * 1024 * 1024,
      timeout: 6000,
    }),
    execFileAsync('/bin/ps', ['-Ao', 'pid=,args='], {
      maxBuffer: 16 * 1024 * 1024,
      timeout: 6000,
    }),
  ]);

  const argsByPid = new Map<number, string>();
  for (const line of argsRes.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^(\d+)\s+([\s\S]+)$/);
    if (!m) continue;
    argsByPid.set(Number(m[1]), m[2].trim());
  }

  const rows = new Map<number, PsRow>();
  for (const line of metaRes.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 6) continue;
    const pid = Number(parts[0]);
    const ppid = Number(parts[1]);
    const uid = Number(parts[2]);
    const cpuPercent = Number(parts[3]) || 0;
    const rssKb = Number(parts[4]) || 0;
    const elapsed = parts[5] || '';
    if (!Number.isFinite(pid)) continue;
    const command = argsByPid.get(pid) || '';
    const firstToken = command.split(/\s+/)[0] || '';
    rows.set(pid, {
      pid,
      ppid,
      uid,
      cpuPercent: Math.round(cpuPercent * 10) / 10,
      memoryMb: Math.round(rssKb / 1024),
      elapsed,
      comm: firstToken,
      command,
    });
  }

  return rows;
}

async function readListeningMap(): Promise<Map<number, LocalServicePort[]>> {
  try {
    const { stdout } = await execFileAsync(
      '/usr/sbin/lsof',
      ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pn'],
      { maxBuffer: 4 * 1024 * 1024, timeout: 6000 }
    );
    return parseListeningPorts(stdout);
  } catch (err) {
    // lsof exits 1 when no sockets match; stdout may still be empty or partial
    const stdout = (err as { stdout?: string })?.stdout || '';
    return parseListeningPorts(stdout);
  }
}

async function readCwdsForPids(pids: number[]): Promise<Map<number, string>> {
  const result = new Map<number, string>();
  if (pids.length === 0) return result;
  const unique = Array.from(new Set(pids)).slice(0, 120);
  try {
    const { stdout } = await execFileAsync(
      '/usr/sbin/lsof',
      ['-a', '-d', 'cwd', '-Fn', '-p', unique.join(',')],
      { maxBuffer: 4 * 1024 * 1024, timeout: 6000 }
    );
    let currentPid: number | null = null;
    for (const line of stdout.split(/\r?\n/)) {
      if (!line) continue;
      if (line[0] === 'p') {
        const parsed = Number(line.slice(1));
        currentPid = Number.isFinite(parsed) ? parsed : null;
      } else if (line[0] === 'n' && currentPid !== null) {
        result.set(currentPid, line.slice(1));
      }
    }
  } catch (err) {
    const stdout = (err as { stdout?: string })?.stdout || '';
    let currentPid: number | null = null;
    for (const line of stdout.split(/\r?\n/)) {
      if (!line) continue;
      if (line[0] === 'p') {
        const parsed = Number(line.slice(1));
        currentPid = Number.isFinite(parsed) ? parsed : null;
      } else if (line[0] === 'n' && currentPid !== null) {
        result.set(currentPid, line.slice(1));
      }
    }
  }
  return result;
}

async function readMacMemoryUsage(): Promise<{ totalGb: number; usedGb: number; percent: number }> {
  const totalBytes = os.totalmem();
  const totalGb = Math.round((totalBytes / 1024 ** 3) * 10) / 10;
  try {
    const { stdout } = await execFileAsync('/usr/bin/vm_stat', [], { timeout: 3000 });
    const pageSizeMatch = stdout.match(/page size of (\d+) bytes/i);
    const pageSize = pageSizeMatch ? Number(pageSizeMatch[1]) : 16384;
    const readPages = (label: string) => {
      const m = stdout.match(new RegExp(`${label}:\\s+(\\d+)\\.`, 'i'));
      return m ? Number(m[1]) : 0;
    };
    const active = readPages('Pages active');
    const wired = readPages('Pages wired down');
    const compressed = readPages('Pages occupied by compressor');
    const usedBytes = (active + wired + compressed) * pageSize;
    const clamped = Math.min(totalBytes, Math.max(0, usedBytes));
    const usedGb = Math.round((clamped / 1024 ** 3) * 10) / 10;
    const percent = totalBytes > 0 ? Math.round((clamped / totalBytes) * 100) : 0;
    return { totalGb, usedGb, percent };
  } catch {
    const freeBytes = os.freemem();
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    return {
      totalGb,
      usedGb: Math.round((usedBytes / 1024 ** 3) * 10) / 10,
      percent: totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0,
    };
  }
}

async function readLocalDockerContainers(): Promise<{
  available: boolean;
  containers: LocalDockerContainer[];
}> {
  const candidates = ['/usr/local/bin/docker', '/opt/homebrew/bin/docker', 'docker'];
  for (const bin of candidates) {
    try {
      const { stdout } = await execFileAsync(
        bin,
        ['ps', '--format', '{{.ID}}|{{.Names}}|{{.Image}}|{{.Status}}|{{.Ports}}'],
        { timeout: 1800, maxBuffer: 1024 * 1024 }
      );
      const containers: LocalDockerContainer[] = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const [id = '', name = '', image = '', status = '', ports = ''] = line.split('|');
          return { id, name, image, status, ports };
        })
        .filter((c) => Boolean(c.id));
      return { available: true, containers };
    } catch {
      // try next or docker daemon not running
    }
  }
  return { available: false, containers: [] };
}

function buildSafetyContext(psMap: Map<number, PsRow>): SafetyContext {
  const selfProtectedPids = new Set<number>();
  let cursor: number | undefined = process.pid;
  let guard = 0;
  while (cursor && cursor > 1 && guard < 16) {
    selfProtectedPids.add(cursor);
    const row = psMap.get(cursor);
    cursor = row?.ppid;
    guard++;
  }
  return {
    selfUid: typeof process.getuid === 'function' ? process.getuid() : 501,
    selfPid: process.pid,
    selfProtectedPids,
    selfProjectRoot: resolveProjectRoot(),
  };
}

function pickPreviewUrl(ports: LocalServicePort[]): string | undefined {
  if (ports.length === 0) return undefined;
  const preferred = ports.find((p) => p.port >= 1024 && p.port < 49000) ?? ports[0];
  return `http://127.0.0.1:${preferred.port}`;
}

export async function scanLocalServices(forceRefresh = false): Promise<LocalServicesSnapshot> {
  const now = Date.now();
  if (!forceRefresh && cachedSnapshot && cachedSnapshot.expiresAt > now) {
    return cachedSnapshot.data;
  }

  const [psMap, listenMap, memInfo, dockerInfo] = await Promise.all([
    readProcessTable(),
    readListeningMap(),
    readMacMemoryUsage(),
    readLocalDockerContainers(),
  ]);

  const ctx = buildSafetyContext(psMap);

  // Determine which PIDs need cwd lookup (all listening PIDs + current user heavy processes)
  const candidatePids: number[] = [];
  for (const [pid, row] of psMap) {
    const hasPorts = listenMap.has(pid);
    const isHeavyUserProc =
      row.uid === ctx.selfUid && (row.memoryMb >= 250 || row.cpuPercent >= 25);
    if (hasPorts || isHeavyUserProc) {
      candidatePids.push(pid);
    }
  }

  const cwdMap = await readCwdsForPids(candidatePids);
  const services: LocalServiceItem[] = [];

  for (const pid of candidatePids) {
    const row = psMap.get(pid);
    if (!row) continue;
    const ports = listenMap.get(pid) ?? [];
    const cwd = cwdMap.get(pid) ?? '';

    const classified = classifyLocalProcess(
      {
        pid: row.pid,
        ppid: row.ppid,
        uid: row.uid,
        comm: row.comm,
        command: row.command,
        cwd,
        memoryMb: row.memoryMb,
        cpuPercent: row.cpuPercent,
        ports,
      },
      ctx
    );

    if (!classified.includeInSnapshot) continue;

    services.push({
      pid: row.pid,
      ppid: row.ppid,
      uid: row.uid,
      name: row.comm.split('/').pop() || row.comm || 'process',
      framework: classified.framework,
      projectName: classified.projectName,
      cwd,
      command: row.command,
      ports,
      memoryMb: row.memoryMb,
      cpuPercent: row.cpuPercent,
      elapsed: row.elapsed,
      safety: classified.safety,
      safetyReason: classified.safetyReason,
      category: classified.category,
      previewUrl: classified.safety === 'safe_dev' ? pickPreviewUrl(ports) : undefined,
    });
  }

  const safetyRank: Record<LocalServiceItem['safety'], number> = {
    safe_dev: 0,
    caution: 1,
    protected: 2,
  };
  services.sort((a, b) => {
    if (safetyRank[a.safety] !== safetyRank[b.safety]) {
      return safetyRank[a.safety] - safetyRank[b.safety];
    }
    if (b.memoryMb !== a.memoryMb) return b.memoryMb - a.memoryMb;
    return a.pid - b.pid;
  });

  const devServices = services.filter((s) => s.safety === 'safe_dev');
  const cautionServices = services.filter((s) => s.safety === 'caution');
  const protectedServices = services.filter((s) => s.safety === 'protected');

  const rawLoads = os.loadavg();
  const host: LocalHostSummary = {
    cpuCores: os.cpus().length || 1,
    loadAvg: [
      rawLoads[0].toFixed(2),
      rawLoads[1].toFixed(2),
      rawLoads[2].toFixed(2),
    ],
    memTotalGb: memInfo.totalGb,
    memUsedGb: memInfo.usedGb,
    memPercent: memInfo.percent,
    devServiceCount: devServices.length,
    devMemoryMb: devServices.reduce((sum, s) => sum + s.memoryMb, 0),
    cautionCount: cautionServices.length,
    cautionMemoryMb: cautionServices.reduce((sum, s) => sum + s.memoryMb, 0),
    protectedCount: protectedServices.length,
    dockerAvailable: dockerInfo.available,
    dockerRunningCount: dockerInfo.containers.length,
    checkedAt: new Date().toISOString(),
  };

  const data: LocalServicesSnapshot = {
    host,
    services,
    dockerContainers: dockerInfo.containers,
  };
  cachedSnapshot = { expiresAt: now + SNAPSHOT_TTL_MS, data };
  return data;
}

async function isPidStillRunning(pid: number): Promise<boolean> {
  try {
    process.kill(pid, 0);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== 'EPERM') return false;
  }
  try {
    const { stdout } = await execFileAsync('/bin/ps', ['-o', 'stat=', '-p', String(pid)], {
      timeout: 1500,
    });
    const stat = stdout.trim();
    if (!stat || stat.startsWith('Z')) return false;
    return true;
  } catch {
    return false;
  }
}

async function waitForExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await isPidStillRunning(pid))) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return !(await isPidStillRunning(pid));
}

const WRAPPER_PARENT_RE = /\b(pnpm|npm|yarn|npx|tsx|nodemon|concurrently)\b/i;

export async function stopLocalServices(
  targets: StopLocalServiceTarget[]
): Promise<{ statusCode: number; results: StopLocalServiceResult[] }> {
  cachedSnapshot = null;

  const [psMap, listenMap] = await Promise.all([readProcessTable(), readListeningMap()]);
  const ctx = buildSafetyContext(psMap);

  const pidsToInspect: number[] = [];
  for (const t of targets) {
    if (Number.isInteger(t.pid) && t.pid > 0) {
      pidsToInspect.push(t.pid);
      const row = psMap.get(t.pid);
      if (row && row.ppid > 1) pidsToInspect.push(row.ppid);
    }
  }
  const cwdMap = await readCwdsForPids(pidsToInspect);

  const results: StopLocalServiceResult[] = [];
  let highestErrorStatus = 200;

  for (const target of targets) {
    const pid = Number(target.pid);
    if (!Number.isInteger(pid) || pid <= 0) {
      results.push({ pid, ok: false, message: '无效的 PID' });
      highestErrorStatus = Math.max(highestErrorStatus, 400);
      continue;
    }

    const row = psMap.get(pid);
    if (!row) {
      results.push({ pid, ok: true, freedMemoryMb: 0, message: '进程已退出' });
      continue;
    }

    // Fingerprint check against PID reuse
    const expected = (target.expectedCommand || '').trim();
    if (expected && !row.command.startsWith(expected.slice(0, 60)) && row.command !== expected) {
      results.push({
        pid,
        ok: false,
        message: '该 PID 的命令已变化（可能被系统复用），为防止误杀已取消操作，请刷新后重试',
      });
      highestErrorStatus = Math.max(highestErrorStatus, 409);
      continue;
    }

    const cwd = cwdMap.get(pid) ?? '';
    const ports = listenMap.get(pid) ?? [];
    const classified = classifyLocalProcess(
      {
        pid: row.pid,
        ppid: row.ppid,
        uid: row.uid,
        comm: row.comm,
        command: row.command,
        cwd,
        memoryMb: row.memoryMb,
        cpuPercent: row.cpuPercent,
        ports,
      },
      ctx
    );

    if (classified.safety === 'protected') {
      results.push({
        pid,
        ok: false,
        message: `安全拦截：禁止停止受保护进程（${classified.safetyReason}）`,
      });
      highestErrorStatus = Math.max(highestErrorStatus, 403);
      continue;
    }

    const signal: 'SIGTERM' | 'SIGKILL' = target.force ? 'SIGKILL' : 'SIGTERM';
    const stoppedPids: number[] = [];
    let freedMemoryMb = row.memoryMb;

    try {
      process.kill(pid, signal);
      stoppedPids.push(pid);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ESRCH') {
        results.push({ pid, ok: true, freedMemoryMb, signal, message: '进程已停止' });
        continue;
      }
      results.push({ pid, ok: false, message: `发送 ${signal} 失败：${(err as Error).message}` });
      highestErrorStatus = Math.max(highestErrorStatus, 500);
      continue;
    }

    // If stopping a safe_dev child spawned by a same-project npm/pnpm/nodemon wrapper, also gently stop the wrapper
    if (classified.safety === 'safe_dev' && row.ppid > 100 && !ctx.selfProtectedPids.has(row.ppid)) {
      const parentRow = psMap.get(row.ppid);
      const parentCwd = cwdMap.get(row.ppid) ?? '';
      if (
        parentRow &&
        parentRow.uid === ctx.selfUid &&
        WRAPPER_PARENT_RE.test(parentRow.command) &&
        cwd &&
        parentCwd === cwd
      ) {
        const parentClass = classifyLocalProcess(
          {
            pid: parentRow.pid,
            ppid: parentRow.ppid,
            uid: parentRow.uid,
            comm: parentRow.comm,
            command: parentRow.command,
            cwd: parentCwd,
            memoryMb: parentRow.memoryMb,
            cpuPercent: parentRow.cpuPercent,
            ports: listenMap.get(parentRow.pid) ?? [],
          },
          ctx
        );
        if (parentClass.safety !== 'protected') {
          try {
            process.kill(parentRow.pid, signal);
            stoppedPids.push(parentRow.pid);
            freedMemoryMb += parentRow.memoryMb;
          } catch {
            // ignore if parent already exited
          }
        }
      }
    }

    const exited = await waitForExit(pid, target.force ? 1000 : 2500);
    if (exited) {
      results.push({
        pid,
        ok: true,
        stillAlive: false,
        freedMemoryMb,
        stoppedPids,
        signal,
        message:
          signal === 'SIGKILL'
            ? `已强制结束（预计释放约 ${freedMemoryMb} MB）`
            : `已优雅停止（预计释放约 ${freedMemoryMb} MB）`,
      });
    } else {
      results.push({
        pid,
        ok: false,
        stillAlive: true,
        stoppedPids,
        signal,
        message: '进程在 2.5 秒内未响应 SIGTERM 退出，可二次确认后使用「强制结束」',
      });
    }
  }

  cachedSnapshot = null;
  // For single-target calls that hit 403/409, surface the status code cleanly
  const statusCode = targets.length === 1 && highestErrorStatus >= 400 ? highestErrorStatus : 200;
  return { statusCode, results };
}

export async function stopLocalDockerContainer(
  containerId: string
): Promise<{ ok: boolean; message: string }> {
  const cleanId = containerId.trim();
  if (!/^[a-f0-9]{12,64}$/i.test(cleanId)) {
    throw new Error('非法的 Docker 容器 ID');
  }
  cachedSnapshot = null;
  const candidates = ['/usr/local/bin/docker', '/opt/homebrew/bin/docker', 'docker'];
  let lastErr: Error | null = null;
  for (const bin of candidates) {
    try {
      await execFileAsync(bin, ['stop', cleanId], { timeout: 15_000 });
      return { ok: true, message: `容器 ${cleanId.slice(0, 12)} 已优雅停止` };
    } catch (err) {
      lastErr = err as Error;
    }
  }
  throw lastErr || new Error('无法连接本机 Docker Daemon');
}
