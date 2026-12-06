import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppWindow,
  BookOpen,
  CheckSquare,
  Compass,
  CornerDownLeft,
  Folder,
  GitBranch,
  KeyRound,
  Search,
  Server,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import type {
  AccountRecord,
  AiProjectsSnapshot,
  ApiVaultSnapshot,
  DailyDigestSnapshot,
  GithubAccountsSnapshot,
  LocalServicesSnapshot,
  MethodWorkflowItem,
  ModuleId,
  PersonalMemorySnapshot,
  PinnedPath,
  ProjectProgress,
  RelayMonitorPayload,
  ScannedApp,
  ScannedBookmark,
  ScannedSkill,
  ServerConfig,
  SocialAccount,
  SocialLoginApp,
  TaskItem,
  WeeklySummarySnapshot,
} from '../../shared/types';
import { TASK_PRIORITY_META, TASK_STATUS_META } from '../lib/taskMeta';

interface PaletteAction {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  kind: 'module' | 'app' | 'file' | 'skill' | 'bookmark' | 'server' | 'github' | 'task' | 'workflow' | 'account' | 'plan' | 'project';
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  onNavigate,
  onLaunchApp,
  onOpenPath,
  onOpenUrl,
  onOpenSkill,
  apps,
  skills,
  bookmarks,
  servers,
  localServices,
  githubAccounts,
  aiProjects,
  dailyDigest,
  weeklySummary,
  personalMemory,
  relayMonitor,
  pinnedPaths,
  tasks,
  workflows,
  accounts,
  socialAccounts,
  apiVault,
  projects,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (module: ModuleId) => void;
  onLaunchApp: (app: ScannedApp) => void;
  onOpenPath: (path: string, reveal?: boolean) => void;
  onOpenUrl: (
    url: string,
    options?: { browserApp?: SocialLoginApp; browserProfile?: string }
  ) => void;
  onOpenSkill: (skill: ScannedSkill) => void;
  apps: ScannedApp[];
  skills: ScannedSkill[];
  bookmarks: ScannedBookmark[];
  servers: ServerConfig[];
  localServices: LocalServicesSnapshot | null;
  githubAccounts: GithubAccountsSnapshot | null;
  aiProjects: AiProjectsSnapshot | null;
  dailyDigest: DailyDigestSnapshot | null;
  weeklySummary?: WeeklySummarySnapshot | null;
  personalMemory: PersonalMemorySnapshot | null;
  relayMonitor: RelayMonitorPayload | null;
  pinnedPaths: PinnedPath[];
  tasks: TaskItem[];
  workflows: MethodWorkflowItem[];
  accounts: AccountRecord[];
  socialAccounts: SocialAccount[];
  apiVault: ApiVaultSnapshot | null;
  projects: ProjectProgress[];
}) {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const allItems = useMemo<PaletteAction[]>(() => {
    const items: PaletteAction[] = [
      { id: 'nav-overview', group: '快速跳转', title: '总览看板', subtitle: '今日待办、天气、置顶快捷入口与项目进度', kind: 'module', run: () => onNavigate('overview') },
      { id: 'nav-tasks', group: '快速跳转', title: '任务与项目 · 任务看板', subtitle: '四象限待办清单与三列状态看板', kind: 'module', run: () => onNavigate('tasks') },
      { id: 'nav-progress', group: '快速跳转', title: '任务与项目 · 项目进度', subtitle: '项目里程碑、关联任务与进展日志', kind: 'module', run: () => onNavigate('progress') },
      { id: 'nav-ai-projects', group: '快速跳转', title: '任务与项目 · AI 项目雷达', subtitle: '聚合 Antigravity / Codex / Claude 对话、项目进度与 AI 总结', kind: 'module', run: () => onNavigate('ai_projects') },
      { id: 'nav-daily-digest', group: '快速跳转', title: '知识与记录 · 每日日报', subtitle: '阅读 Antigravity 定时生成的每日晨报与行动点', kind: 'module', run: () => onNavigate('daily_digest') },
      { id: 'nav-weekly-summary', group: '快速跳转', title: '知识与记录 · 每周总结', subtitle: '止水台定时生成的每周工作复盘与改进建议', kind: 'module', run: () => onNavigate('weekly_summary') },
      { id: 'nav-memos', group: '快速跳转', title: '知识与记录 · 随手备忘录', subtitle: '随时记录灵感片段、临时笔记并一键转任务', kind: 'module', run: () => onNavigate('memos') },
      { id: 'nav-video-favorites', group: '快速跳转', title: '知识与记录 · 视频收藏', subtitle: '通过抖音官方 CLI 安全同步与整理收藏视频', kind: 'module', run: () => onNavigate('video_favorites') },
      { id: 'nav-personal-memory', group: '快速跳转', title: '知识与记录 · 个人信息与记忆', subtitle: '个人档案 MD、长期原则记忆与本机 AI 记忆聚合', kind: 'module', run: () => onNavigate('personal_memory') },
      { id: 'nav-workflows', group: '快速跳转', title: '知识与记录 · 方法论与工作流', subtitle: '可执行 SOP 清单与思维模型', kind: 'module', run: () => onNavigate('workflows') },
      { id: 'nav-accounting', group: '快速跳转', title: '电脑与资产 · 个人记账', subtitle: '聚合支付宝 / 微信 / 招行 / 农行账单，跨端自动去重与分类统计', kind: 'module', run: () => onNavigate('accounting') },
      { id: 'nav-servers', group: '快速跳转', title: '运维与监控 · 云主机监控', subtitle: '京东云 / 阿里云 SSH 实时资源与容器监控', kind: 'module', run: () => onNavigate('servers') },
      { id: 'nav-local-services', group: '快速跳转', title: '运维与监控 · 本地服务', subtitle: '监控本机项目拉起的后台端口与开发进程，安全优雅停止', kind: 'module', run: () => onNavigate('local_services') },
      { id: 'nav-websites', group: '快速跳转', title: '运维与监控 · 网站监控', subtitle: '按需手动巡检线上页面、SSL、Vercel 流量与 Clarity 摘要', kind: 'module', run: () => onNavigate('websites') },
      { id: 'nav-bookmarks', group: '快速跳转', title: '资源与工具 · 网址导航', subtitle: 'Ego Lite 书签聚合与常用网站直达', kind: 'module', run: () => onNavigate('bookmarks') },
      { id: 'nav-software', group: '快速跳转', title: '资源与工具 · 软件管理', subtitle: '本机已安装应用与一键启动', kind: 'module', run: () => onNavigate('software') },
      { id: 'nav-files', group: '快速跳转', title: '资源与工具 · 文件工作区', subtitle: '常用文件夹置顶与本地目录浏览器', kind: 'module', run: () => onNavigate('files') },
      { id: 'nav-skills', group: '快速跳转', title: '资源与工具 · 技能中心', subtitle: '多源本地 AI Skills 检索与说明', kind: 'module', run: () => onNavigate('skills') },
      { id: 'nav-mcp-hub', group: '快速跳转', title: '资源与工具 · MCP 接口中心', subtitle: '跨客户端 MCP 统一增删、启停、同步与 UI 数据库模板', kind: 'module', run: () => onNavigate('mcp_hub') },
      { id: 'nav-accounts', group: '快速跳转', title: '账号中心 · 账号台账与接口', subtitle: '非敏感账号索引、本地接口凭证库与密码管理器唤起', kind: 'module', run: () => onNavigate('accounts') },
      { id: 'nav-api-relays', group: '快速跳转', title: '账号中心 · API 中转站', subtitle: '监控各 API 中转站余额、可用模型、折合单价与用量分布', kind: 'module', run: () => onNavigate('api_relays') },
      { id: 'nav-github', group: '快速跳转', title: '账号中心 · GitHub 账号', subtitle: '多 GitHub 账号一键切换（同步 gh/git 凭证）与各账号仓库状态监控', kind: 'module', run: () => onNavigate('github') },
      { id: 'nav-social-accounts', group: '快速跳转', title: '社媒运营 · 社媒运营中枢', subtitle: '社媒进度监控、内容排期日程、阶段计划与多平台账号矩阵', kind: 'module', run: () => onNavigate('social_accounts') },
      { id: 'nav-weather', group: '快速跳转', title: '天气与环境', subtitle: '实时天气、逐小时趋势与 7 日预报', kind: 'module', run: () => onNavigate('weather') },
    ];

    for (const srv of servers) {
      items.push({
        id: `srv-${srv.id}`,
        group: '云主机',
        title: srv.name,
        subtitle: `${srv.provider} · ${srv.host} · ${srv.region || srv.specs}`,
        kind: 'server',
        run: () => onNavigate('servers'),
      });
    }

    for (const svc of localServices?.services ?? []) {
      if (svc.safety === 'protected') continue;
      items.push({
        id: `lsvc-${svc.pid}`,
        group: '本地服务',
        title: `${svc.projectName}${svc.ports[0] ? ` :${svc.ports[0].port}` : ''}`,
        subtitle: `${svc.framework} · 内存 ${svc.memoryMb} MB · PID ${svc.pid}`,
        kind: 'server',
        run: () => onNavigate('local_services'),
      });
    }

    for (const acc of githubAccounts?.accounts ?? []) {
      items.push({
        id: `gh-acc-${acc.login}`,
        group: 'GitHub 账号',
        title: `@${acc.login}${acc.meta.label ? ` · ${acc.meta.label}` : ''}`,
        subtitle: `${acc.gitEffective ? '当前生效 · ' : ''}${acc.repoCount} 个仓库（私有 ${acc.privateRepoCount} / 本地已克隆 ${acc.localClonedCount}）`,
        kind: 'github',
        run: () => onNavigate('github'),
      });
    }

    for (const repo of (githubAccounts?.repos ?? []).slice(0, 80)) {
      items.push({
        id: `gh-repo-${repo.accountLogin}-${repo.id}`,
        group: 'GitHub 仓库',
        title: repo.fullName,
        subtitle: `@${repo.accountLogin} · ${repo.private ? '私有' : '公开'}${repo.language ? ` · ${repo.language}` : ''}${repo.localMatches.length > 0 ? ` · 本地: ${repo.localMatches[0].folderName}` : ' · 仅远端'}`,
        kind: 'github',
        run: () => onOpenUrl(repo.htmlUrl),
      });
    }

    for (const app of apps) {
      items.push({
        id: `app-${app.id}`,
        group: '启动软件',
        title: app.name,
        subtitle: `${app.meta.category} · ${app.meta.note || app.description || app.path}`,
        kind: 'app',
        run: () => onLaunchApp(app),
      });
    }

    for (const pin of pinnedPaths) {
      items.push({
        id: `pin-${pin.id}`,
        group: '快捷文件',
        title: pin.name,
        subtitle: pin.path,
        kind: 'file',
        run: () => onOpenPath(pin.path, false),
      });
    }

    for (const bm of bookmarks) {
      items.push({
        id: `bm-${bm.id}`,
        group: '网址导航',
        title: bm.name,
        subtitle: `${bm.summary} · ${bm.topCategory} / ${bm.subCategory} · ${bm.domain}`,
        kind: 'bookmark',
        run: () => {
          if (bm.scheme === 'file') {
            try {
              onOpenPath(decodeURIComponent(new URL(bm.url).pathname), false);
            } catch {
              // ignore
            }
          } else {
            window.open(bm.url, '_blank', 'noopener,noreferrer');
          }
        },
      });
    }

    for (const skill of skills) {
      items.push({
        id: `skill-${skill.id}`,
        group: '本地技能',
        title: skill.name,
        subtitle: `[${skill.source}] ${skill.description}`,
        kind: 'skill',
        run: () => onOpenSkill(skill),
      });
    }

    for (const task of tasks) {
      items.push({
        id: `task-${task.id}`,
        group: '任务看板',
        title: task.title,
        subtitle: `${TASK_PRIORITY_META[task.priority].label} · ${TASK_STATUS_META[task.status].label} · ${task.tag}`,
        kind: 'task',
        run: () => onNavigate('tasks'),
      });
    }

    for (const wf of workflows) {
      items.push({
        id: `wf-${wf.id}`,
        group: '方法论与工作流',
        title: wf.title,
        subtitle: `${wf.category} · ${wf.summary}`,
        kind: 'workflow',
        run: () => onNavigate('workflows'),
      });
    }

    for (const acc of accounts) {
      items.push({
        id: `acc-${acc.id}`,
        group: '账号台账',
        title: acc.platform,
        subtitle: `${acc.category} · ${acc.identifier}`,
        kind: 'account',
        run: () => onNavigate('accounts'),
      });
    }

    for (const soc of socialAccounts) {
      const targetUrl = soc.studioUrl || soc.profileUrl;
      items.push({
        id: `soc-${soc.id}`,
        group: '社媒矩阵',
        title: `${soc.platformLabel} · ${soc.nickname}`,
        subtitle: `${soc.project}${soc.handle ? ` · ${soc.handle}` : ''}${soc.loginProfile ? ` · ${soc.loginProfile}` : ''}`,
        kind: 'account',
        run: () => {
          if (targetUrl && soc.loginApp !== 'mobile') {
            onOpenUrl(targetUrl, {
              browserApp: soc.loginApp,
              browserProfile: soc.loginProfile || undefined,
            });
          } else {
            onNavigate('social_accounts');
          }
        },
      });
    }

    const ownerText = { personal: '个人', company: '公司', shared: '通用' } as const;
    for (const item of apiVault?.items ?? []) {
      items.push({
        id: `vault-${item.id}`,
        group: '本地接口库',
        title: item.name,
        subtitle: `${ownerText[item.owner]} · ${item.category} · ${item.fileCount} 个文件${item.credentialBadges.length ? ` · ${item.credentialBadges.join(' / ')}` : ''}`,
        kind: 'account',
        run: () => onOpenPath(item.path, item.kind === 'file'),
      });
    }

    for (const proj of projects) {
      items.push({
        id: `proj-${proj.id}`,
        group: '项目进度',
        title: proj.name,
        subtitle: `${proj.category} · ${proj.summary}`,
        kind: 'project',
        run: () => onNavigate('progress'),
      });
    }

    for (const aiProj of aiProjects?.projects ?? []) {
      if (aiProj.isScratch) continue;
      items.push({
        id: `aiproj-${aiProj.id}`,
        group: 'AI 项目雷达',
        title: aiProj.name,
        subtitle: `${aiProj.stageLabel} · ${aiProj.totalConversations} 次对话 · ${aiProj.latestSummary || aiProj.path}`,
        kind: 'project',
        run: () => onNavigate('ai_projects'),
      });
    }

    for (const issue of dailyDigest?.issues ?? []) {
      items.push({
        id: `digest-${issue.id}`,
        group: '每日日报',
        title: `${issue.date} ${issue.weekday}`,
        subtitle: issue.preview,
        kind: 'workflow',
        run: () => onNavigate('daily_digest'),
      });
    }

    for (const report of weeklySummary?.reports ?? []) {
      items.push({
        id: `weekly-${report.id}`,
        group: '每周总结',
        title: `${report.date} ${report.weekday}`,
        subtitle: report.preview,
        kind: 'workflow',
        run: () => onNavigate('weekly_summary'),
      });
    }

    for (const doc of personalMemory?.docs ?? []) {
      items.push({
        id: `pmem-${doc.id}`,
        group: '个人记忆',
        title: doc.title,
        subtitle: `${doc.sourceLabel} · ${doc.category} · ${doc.preview}`,
        kind: 'workflow',
        run: () => onNavigate('personal_memory'),
      });
    }

    for (const p of relayMonitor?.providers ?? []) {
      items.push({
        id: `relay-${p.config.id}`,
        group: '中转站监控',
        title: p.config.name,
        subtitle: `${p.snapshot?.rawBalanceDisplay ?? '未探测'} · ${p.snapshot?.modelCount ?? 0} 个模型 · ${p.config.baseUrl}`,
        kind: 'server',
        run: () => onNavigate('api_relays'),
      });
    }

    return items;
  }, [apps, skills, bookmarks, servers, localServices, githubAccounts, aiProjects, dailyDigest, weeklySummary, personalMemory, relayMonitor, pinnedPaths, tasks, workflows, accounts, socialAccounts, apiVault, projects, onNavigate, onLaunchApp, onOpenPath, onOpenUrl, onOpenSkill]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 14);
    return allItems
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [allItems, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!open) return null;

  const renderIcon = (kind: PaletteAction['kind']) => {
    const cls = 'h-4 w-4 text-[var(--text-muted)] shrink-0';
    switch (kind) {
      case 'app':
        return <AppWindow className={cls} />;
      case 'file':
        return <Folder className={cls} />;
      case 'skill':
        return <Sparkles className={cls} />;
      case 'bookmark':
        return <Compass className={cls} />;
      case 'server':
        return <Server className={cls} />;
      case 'github':
        return <GitBranch className={cls} />;
      case 'task':
        return <CheckSquare className={cls} />;
      case 'workflow':
        return <BookOpen className={cls} />;
      case 'account':
        return <KeyRound className={cls} />;
      case 'plan':
        return <Target className={cls} />;
      case 'project':
        return <TrendingUp className={cls} />;
      default:
        return <Search className={cls} />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 pt-[12vh] px-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="全局命令搜索"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-[12px] border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-default)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Enter' && filtered[selectedIdx]) {
                e.preventDefault();
                filtered[selectedIdx].run();
                onClose();
              }
            }}
            placeholder="搜索软件、文件、本地 Skills、任务、账号、工作流或跳转模块..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <kbd className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-[56vh] overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-[var(--text-muted)]">
              没有匹配的结果
            </div>
          ) : (
            filtered.map((item, index) => {
              const active = index === selectedIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(index)}
                  onClick={() => {
                    item.run();
                    onClose();
                  }}
                  className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer ${
                    active ? 'bg-[var(--bg-subtle)]' : ''
                  }`}
                >
                  {renderIcon(item.kind)}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {item.title}
                      </span>
                      <span className="shrink-0 rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                        {item.group}
                      </span>
                    </div>
                    <p className="truncate text-xs text-[var(--text-muted)]">{item.subtitle}</p>
                  </div>
                  {active && <CornerDownLeft className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
