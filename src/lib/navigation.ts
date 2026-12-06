import {
  Activity,
  AppWindow,
  BookMarked,
  BookOpen,
  Brain,
  CalendarRange,
  CheckSquare,
  CloudSun,
  Coins,
  Compass,
  FileKey2,
  Film,
  FolderKanban,
  FolderOpen,
  Gauge,
  GitBranch,
  Globe,
  GraduationCap,
  KeyRound,
  Layers,
  LayoutDashboard,
  Newspaper,
  Plug,
  Radar,
  Server,
  Share2,
  Sparkles,
  StickyNote,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { ModuleId } from '../../shared/types';

export type NavSection = '效能推进' | '社媒运营' | '电脑与资产' | '环境';

export type NavFolderId =
  | 'work_projects'
  | 'knowledge_notes'
  | 'ops_monitor'
  | 'tools_assets'
  | 'account_hub';

export type NavIcon = typeof LayoutDashboard;

export interface NavLeafNode {
  kind: 'leaf';
  id: ModuleId;
  label: string;
  section: NavSection;
  icon: NavIcon;
}

export interface NavChildItem {
  id: ModuleId;
  label: string;
  icon: NavIcon;
}

export interface NavFolderNode {
  kind: 'folder';
  id: NavFolderId;
  label: string;
  section: NavSection;
  icon: NavIcon;
  children: NavChildItem[];
}

export type NavNode = NavLeafNode | NavFolderNode;

export const NAV_SECTIONS: NavSection[] = ['效能推进', '社媒运营', '电脑与资产', '环境'];

export const NAV_TREE: NavNode[] = [
  {
    kind: 'leaf',
    id: 'overview',
    label: '总览看板',
    section: '效能推进',
    icon: LayoutDashboard,
  },
  {
    kind: 'folder',
    id: 'work_projects',
    label: '任务与项目',
    section: '效能推进',
    icon: FolderKanban,
    children: [
      { id: 'tasks', label: '任务看板', icon: CheckSquare },
      { id: 'progress', label: '项目进度', icon: TrendingUp },
      { id: 'ai_projects', label: 'AI 项目雷达', icon: Radar },
    ],
  },
  {
    kind: 'folder',
    id: 'knowledge_notes',
    label: '知识与记录',
    section: '效能推进',
    icon: BookMarked,
    children: [
      { id: 'daily_digest', label: '每日日报', icon: Newspaper },
      { id: 'weekly_summary', label: '每周总结', icon: CalendarRange },
      { id: 'memos', label: '随手备忘录', icon: StickyNote },
      { id: 'video_favorites', label: '视频收藏', icon: Film },
      { id: 'personal_memory', label: '个人信息与记忆', icon: Brain },
      { id: 'experts', label: '专家智库', icon: GraduationCap },
      { id: 'workflows', label: '方法论与工作流', icon: BookOpen },
    ],
  },
  {
    kind: 'leaf',
    id: 'social_accounts',
    label: '社媒运营中枢',
    section: '社媒运营',
    icon: Share2,
  },
  {
    kind: 'leaf',
    id: 'accounting',
    label: '个人记账',
    section: '电脑与资产',
    icon: Wallet,
  },
  {
    kind: 'folder',
    id: 'ops_monitor',
    label: '运维与监控',
    section: '电脑与资产',
    icon: Gauge,
    children: [
      { id: 'servers', label: '云主机监控', icon: Server },
      { id: 'local_services', label: '本地服务', icon: Activity },
      { id: 'websites', label: '网站监控', icon: Globe },
    ],
  },
  {
    kind: 'folder',
    id: 'tools_assets',
    label: '资源与工具',
    section: '电脑与资产',
    icon: Layers,
    children: [
      { id: 'bookmarks', label: '网址导航', icon: Compass },
      { id: 'software', label: '软件管理', icon: AppWindow },
      { id: 'files', label: '文件工作区', icon: FolderOpen },
      { id: 'skills', label: '技能中心', icon: Sparkles },
      { id: 'mcp_hub', label: 'MCP 接口中心', icon: Plug },
    ],
  },
  {
    kind: 'folder',
    id: 'account_hub',
    label: '账号中心',
    section: '电脑与资产',
    icon: KeyRound,
    children: [
      { id: 'accounts', label: '账号台账与接口', icon: FileKey2 },
      { id: 'api_relays', label: 'API 中转站', icon: Coins },
      { id: 'github', label: 'GitHub 账号', icon: GitBranch },
    ],
  },
  {
    kind: 'leaf',
    id: 'weather',
    label: '天气与环境',
    section: '环境',
    icon: CloudSun,
  },
];

export const ALL_NAV_FOLDER_IDS: NavFolderId[] = NAV_TREE.filter(
  (node): node is NavFolderNode => node.kind === 'folder'
).map((node) => node.id);

export const DEFAULT_EXPANDED_NAV_FOLDERS: NavFolderId[] = ['work_projects', 'account_hub'];

export const NAV_EXPANDED_STORAGE_KEY = 'stillwater.nav.expandedFolders.v1';

export function findParentFolderId(moduleId: ModuleId): NavFolderId | null {
  for (const node of NAV_TREE) {
    if (node.kind === 'folder' && node.children.some((c) => c.id === moduleId)) {
      return node.id;
    }
  }
  return null;
}

export function findNavFolder(folderId: NavFolderId): NavFolderNode | null {
  for (const node of NAV_TREE) {
    if (node.kind === 'folder' && node.id === folderId) {
      return node;
    }
  }
  return null;
}

export function isFolderActive(folder: NavFolderNode, activeModule: ModuleId): boolean {
  return folder.children.some((c) => c.id === activeModule);
}

export function aggregateFolderBadge(
  folder: NavFolderNode,
  getBadge: (id: ModuleId) => number | null
): number | null {
  let sum = 0;
  let hasAny = false;
  for (const child of folder.children) {
    const val = getBadge(child.id);
    if (val !== null) {
      sum += val;
      hasAny = true;
    }
  }
  return hasAny ? sum : null;
}

export function normalizeExpandedFolders(raw: unknown): NavFolderId[] {
  if (!Array.isArray(raw)) return [...DEFAULT_EXPANDED_NAV_FOLDERS];
  const validSet = new Set<string>(ALL_NAV_FOLDER_IDS);
  const result: NavFolderId[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && validSet.has(item) && !result.includes(item as NavFolderId)) {
      result.push(item as NavFolderId);
    }
  }
  return result;
}

export function toggleNavFolder(current: NavFolderId[], folderId: NavFolderId): NavFolderId[] {
  return current.includes(folderId)
    ? current.filter((id) => id !== folderId)
    : [...current, folderId];
}

export function ensureFolderExpandedForModule(
  current: NavFolderId[],
  moduleId: ModuleId
): NavFolderId[] {
  const parentId = findParentFolderId(moduleId);
  if (!parentId || current.includes(parentId)) return current;
  return [...current, parentId];
}

export function listAllNavModuleIds(): ModuleId[] {
  const ids: ModuleId[] = [];
  for (const node of NAV_TREE) {
    if (node.kind === 'leaf') {
      ids.push(node.id);
    } else {
      for (const child of node.children) {
        ids.push(child.id);
      }
    }
  }
  return ids;
}
