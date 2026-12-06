import path from 'node:path';
import type {
  LocalServiceCategory,
  LocalServicePort,
  LocalServiceSafety,
} from './types.js';

export interface RawProcessCandidate {
  pid: number;
  ppid: number;
  uid: number;
  comm: string;
  command: string;
  cwd: string;
  memoryMb: number;
  cpuPercent: number;
  ports: LocalServicePort[];
}

export interface SafetyContext {
  selfUid: number;
  selfPid?: number;
  selfProtectedPids: Set<number>;
  selfProjectRoot: string;
}

export interface ProcessClassification {
  safety: LocalServiceSafety;
  safetyReason: string;
  category: LocalServiceCategory;
  framework: string;
  projectName: string;
  includeInSnapshot: boolean;
}

const CORE_SYSTEM_NAME_RE =
  /^(launchd|kernel_task|WindowServer|ControlCenter|rapportd|Finder|Dock|loginwindow|mDNSResponder|sshd|coreaudiod|bluetoothd|sharingd|AirPlayXPCHelper|SystemUIServer|Spotlight|mds|mds_stores|cfprefsd|UserEventAgent|NotificationCenter|distnoted|trustd|securityd|cloudd|bird|nsurlsessiond|syslogd|logd|fseventsd)$/i;

const SYSTEM_PATH_RE = /^(\/System\/|\/usr\/sbin\/|\/sbin\/|\/Library\/Apple\/|\/usr\/libexec\/)/;

const PROXY_VPN_RE =
  /\b(xray|v2ray|v2rayn|clash|clash-verge|mihomo|sing-box|tailscale|tailscaled|bluetile|shadowsocks|ss-local|trojan|hysteria|wireguard|wg-quick|surge)\b/i;

const PROTECTED_DESKTOP_RE =
  /(antigravity\.app|antigravity helper|language_server|sidecar_sdk|figma_agent|wpsclouds|wechat|wxwork|企业微信|feishu|lark|ego lite|ego helper|google chrome|safari|slack|discord|telegram|code helper|cursor helper|xcode|android studio|pycharm|intellij|webstorm|clash verge)/i;

const MCP_RE =
  /(mcp[_-]|[_-]mcp\b|\/mcp\/|mcp\.js|xcodebuildmcp|firecrawl-mcp|figma-developer-mcp|blender-mcp|mcp_excalidraw|modelcontextprotocol)/i;

const LOCAL_AI_DB_RE =
  /\b(ollama|llama-server|vllm|postgres|postgresql|mysqld|mariadbd|redis-server|mongod|memcached|minio|meilisearch|qdrant|milvus|clickhouse|surreal)\b/i;

const DEV_RUNTIME_RE =
  /\b(node|nodejs|bun|deno|vite|next|next-server|nuxt|astro|svelte|remix|webpack|parcel|esbuild|tsx|ts-node|nodemon|turbo|pnpm|npm|yarn|python|python3|python3\.\d+|uvicorn|gunicorn|fastapi|flask|django|streamlit|gradio|jupyter|php|ruby|rails|puma|go|air|cargo|hugo|jekyll|live-server|http-server|caddy|nginx|cloudflared|ngrok|frpc)\b/i;

export function detectFramework(comm: string, command: string): string {
  const hay = `${comm} ${command}`.toLowerCase();
  if (MCP_RE.test(hay)) return 'MCP 服务';
  if (/\bollama\b/.test(hay)) return 'Ollama 本地模型';
  if (/\bpostgres/.test(hay)) return 'PostgreSQL';
  if (/\bredis-server\b/.test(hay)) return 'Redis';
  if (/\b(mysqld|mariadbd)\b/.test(hay)) return 'MySQL';
  if (/\bmongod\b/.test(hay)) return 'MongoDB';
  if (/\bvite\b/.test(hay)) return 'Vite';
  if (/\bnext(-server|\s+dev|\s+start)?\b/.test(hay) || /next\/dist/.test(hay)) return 'Next.js';
  if (/\bnuxt\b/.test(hay)) return 'Nuxt';
  if (/\bastro\b/.test(hay)) return 'Astro';
  if (/\bwebpack\b/.test(hay)) return 'Webpack';
  if (/\buvicorn\b/.test(hay)) return 'FastAPI / Uvicorn';
  if (/\bgunicorn\b/.test(hay)) return 'Gunicorn';
  if (/\bstreamlit\b/.test(hay)) return 'Streamlit';
  if (/\bgradio\b/.test(hay)) return 'Gradio';
  if (/\bflask\b/.test(hay)) return 'Flask';
  if (/\bdjango\b|manage\.py\s+runserver/.test(hay)) return 'Django';
  if (/http\.server/.test(hay)) return 'Python HTTP';
  if (/\btsx\b|\bts-node\b/.test(hay)) return 'TypeScript / Node';
  if (/\bbun\b/.test(hay)) return 'Bun';
  if (/\bdeno\b/.test(hay)) return 'Deno';
  if (/\bcloudflared\b|\bngrok\b/.test(hay)) return '内网穿透隧道';
  if (/\bnginx\b|\bcaddy\b/.test(hay)) return 'Web 服务器';
  if (/\bnode\b/.test(hay)) return 'Node.js';
  if (/\bpython/.test(hay)) return 'Python';
  if (/\bgo\b|\bair\b/.test(hay)) return 'Go';
  if (/\bcargo\b/.test(hay)) return 'Rust';
  if (/\bphp\b/.test(hay)) return 'PHP';
  if (/\bruby\b|\brails\b|\bpuma\b/.test(hay)) return 'Ruby';
  if (PROXY_VPN_RE.test(hay)) return '网络代理';
  if (/\.app\/contents\//i.test(command)) return '桌面应用';
  return path.basename(comm || '进程');
}

export function deriveProjectName(cwd: string, command: string, comm: string): string {
  const dirFlag = command.match(/(?:--directory|-d)\s+["']?([^\s"']+)["']?/);
  if (dirFlag?.[1]) {
    const seg = dirFlag[1].replace(/\/+$/, '').split('/').filter(Boolean);
    if (seg.length > 0) {
      const last = seg[seg.length - 1];
      if ((last === 'site' || last === 'dist' || last === 'public' || last === 'build') && seg.length >= 2) {
        return seg[seg.length - 2];
      }
      return last;
    }
  }

  if (cwd && cwd !== '/' && !/^\/Users\/[^/]+$/.test(cwd)) {
    const base = path.basename(cwd);
    if (base && base !== 'tmp' && base !== 'var') {
      return base;
    }
  }

  // Try extracting meaningful path segment from command
  const userPathMatch = command.match(/\/Users\/[^/\s]+\/([^\s'"]+)/);
  if (userPathMatch?.[1]) {
    const parts = userPathMatch[1].split('/').filter(Boolean);
    const mcpSeg = parts.find((p) => /mcp/i.test(p) && !/\.(js|mjs|cjs|py)$/i.test(p));
    if (mcpSeg) return mcpSeg;
    const meaningful = parts.filter(
      (p) =>
        ![
          'Downloads',
          'Documents',
          'Desktop',
          'Library',
          'antigravity',
          'scratch',
          'dist',
          'src',
          'bin',
          'node_modules',
          '.venv',
        ].includes(p) &&
        !p.startsWith('.') &&
        !/\.(js|mjs|cjs|ts|py)$/i.test(p)
    );
    if (meaningful.length > 0) {
      return meaningful[meaningful.length - 1];
    }
  }

  return path.basename(comm || '本地服务');
}

export function classifyLocalProcess(
  proc: RawProcessCandidate,
  ctx: SafetyContext
): ProcessClassification {
  const baseName = path.basename(proc.comm || '');
  const fullText = `${proc.comm} ${proc.command}`;
  const framework = detectFramework(proc.comm, proc.command);
  const projectName = deriveProjectName(proc.cwd, proc.command, proc.comm);
  const hasPorts = proc.ports.length > 0;
  const isHeavyDevScript =
    !hasPorts &&
    DEV_RUNTIME_RE.test(fullText) &&
    (proc.memoryMb >= 300 || proc.cpuPercent >= 30);

  // --- Tier 1: PROTECTED (hard-blocked from stop) ---
  if (proc.pid <= 100) {
    return {
      safety: 'protected',
      safetyReason: '系统底层保留 PID，严禁停止',
      category: 'system_app',
      framework,
      projectName: baseName,
      includeInSnapshot: hasPorts,
    };
  }

  if (proc.uid !== ctx.selfUid) {
    return {
      safety: 'protected',
      safetyReason: '非当前用户进程（系统/守护权限）',
      category: 'system_app',
      framework,
      projectName: baseName,
      includeInSnapshot: hasPorts,
    };
  }

  if (ctx.selfProtectedPids.has(proc.pid)) {
    const isExactSelf =
      ctx.selfPid !== undefined
        ? proc.pid === ctx.selfPid
        : /(dist-server\/server\/index\.js|server\/index\.ts)/.test(proc.command);
    return {
      safety: 'protected',
      safetyReason: isExactSelf
        ? '止水台自身服务进程（防自停保护）'
        : '止水台运行所需的父级宿主进程（防连带中断保护）',
      category: 'system_app',
      framework: isExactSelf
        ? '止水台'
        : /antigravity|language_server/i.test(fullText)
          ? 'Antigravity IDE'
          : framework,
      projectName: isExactSelf ? '止水台 · Stillwater Deck' : baseName,
      includeInSnapshot: hasPorts,
    };
  }

  const normalizedRoot = ctx.selfProjectRoot.replace(/\/+$/, '');
  if (
    normalizedRoot &&
    (proc.cwd === normalizedRoot ||
      proc.cwd.startsWith(`${normalizedRoot}/`) ||
      proc.command.includes(normalizedRoot)) &&
    /(dist-server\/server\/index\.js|server\/index\.ts|:4318)/.test(proc.command + proc.ports.map((p) => `:${p.port}`).join(''))
  ) {
    return {
      safety: 'protected',
      safetyReason: '止水台自身运行目录，防止误关总控台',
      category: 'system_app',
      framework: '止水台',
      projectName: '止水台 · Stillwater Deck',
      includeInSnapshot: hasPorts,
    };
  }

  if (SYSTEM_PATH_RE.test(proc.comm) || SYSTEM_PATH_RE.test(proc.command) || CORE_SYSTEM_NAME_RE.test(baseName)) {
    return {
      safety: 'protected',
      safetyReason: 'macOS 系统核心组件',
      category: 'system_app',
      framework: 'macOS 系统',
      projectName: baseName,
      includeInSnapshot: hasPorts,
    };
  }

  if (PROXY_VPN_RE.test(fullText)) {
    return {
      safety: 'protected',
      safetyReason: '网络代理 / VPN 进程（防误杀断网）',
      category: 'system_app',
      framework: '网络代理',
      projectName: baseName,
      includeInSnapshot: hasPorts,
    };
  }

  // Note: allow `ollama` engine on :11434 to be classified as caution (below),
  // while keeping Ollama.app GUI menu bar & other .app bundles protected.
  const isOllamaEngine =
    /\bollama\b/i.test(baseName) &&
    !/\/Ollama\.app\/Contents\/MacOS\/Ollama\b/i.test(proc.command) &&
    (proc.ports.some((p) => p.port === 11434) || /\bollama\s+(serve|runner)\b/i.test(proc.command));

  if (
    !isOllamaEngine &&
    (PROTECTED_DESKTOP_RE.test(fullText) || /\.app\/Contents\//i.test(proc.command) || /\.app\/Contents\//i.test(proc.comm))
  ) {
    return {
      safety: 'protected',
      safetyReason: '桌面 GUI 应用或 IDE 核心服务',
      category: 'system_app',
      framework: /antigravity|language_server/i.test(fullText) ? 'Antigravity IDE' : '桌面应用',
      projectName: baseName,
      includeInSnapshot: hasPorts,
    };
  }

  // --- Tier 2: CAUTION (secondary confirmation required) ---
  if (MCP_RE.test(fullText)) {
    return {
      safety: 'caution',
      safetyReason: 'AI / MCP 工具子服务，停止可能影响当前会话工具调用',
      category: 'mcp_agent',
      framework: 'MCP 服务',
      projectName,
      includeInSnapshot: hasPorts || proc.memoryMb >= 150,
    };
  }

  if (isOllamaEngine || LOCAL_AI_DB_RE.test(fullText)) {
    return {
      safety: 'caution',
      safetyReason: '本地模型或数据库引擎，停止可能中断依赖它的服务',
      category: 'local_ai_db',
      framework,
      projectName: isOllamaEngine ? 'Ollama 本地大模型' : projectName,
      includeInSnapshot: hasPorts || proc.memoryMb >= 200,
    };
  }

  if (isHeavyDevScript) {
    return {
      safety: 'caution',
      safetyReason: '无监听端口的高占用开发进程，请确认非编译或数据处理任务',
      category: 'heavy_script',
      framework,
      projectName,
      includeInSnapshot: true,
    };
  }

  // --- Tier 3: SAFE_DEV (project local dev servers) ---
  if (hasPorts && DEV_RUNTIME_RE.test(fullText)) {
    return {
      safety: 'safe_dev',
      safetyReason: '项目本地开发服务，可安全优雅停止 (SIGTERM)',
      category: 'dev_server',
      framework,
      projectName,
      includeInSnapshot: true,
    };
  }

  // Any remaining unknown user process listening on a port defaults to caution (never auto-safe)
  if (hasPorts) {
    return {
      safety: 'caution',
      safetyReason: '未识别的本机监听进程，请核对命令行后再决定是否停止',
      category: 'local_ai_db',
      framework,
      projectName,
      includeInSnapshot: true,
    };
  }

  return {
    safety: 'protected',
    safetyReason: '普通后台进程',
    category: 'system_app',
    framework,
    projectName: baseName,
    includeInSnapshot: false,
  };
}
