import type {
  OverviewLayoutConfig,
  OverviewWidgetId,
  OverviewWidgetLayoutItem,
} from './types.js';

export interface OverviewWidgetMeta {
  id: OverviewWidgetId;
  defaultTitle: string;
  defaultSpan: 'full' | 'half';
  defaultVisible: boolean;
}

export const OVERVIEW_WIDGET_CATALOG: OverviewWidgetMeta[] = [
  { id: 'ai_brief', defaultTitle: '今日 AI 参谋简报', defaultSpan: 'full', defaultVisible: true },
  { id: 'servers', defaultTitle: '云主机实时状态', defaultSpan: 'full', defaultVisible: true },
  { id: 'local_services', defaultTitle: '本机项目服务', defaultSpan: 'full', defaultVisible: true },
  { id: 'github', defaultTitle: 'GitHub 账号与项目', defaultSpan: 'full', defaultVisible: true },
  { id: 'bookmarks', defaultTitle: '网址导航 · 书签', defaultSpan: 'full', defaultVisible: true },
  { id: 'pinned_apps', defaultTitle: '置顶软件一键启动', defaultSpan: 'half', defaultVisible: true },
  { id: 'pinned_files', defaultTitle: '常用文件与工作区', defaultSpan: 'half', defaultVisible: true },
  { id: 'recent_tasks', defaultTitle: '近期优先任务', defaultSpan: 'half', defaultVisible: true },
  { id: 'active_projects', defaultTitle: '活跃项目进度', defaultSpan: 'half', defaultVisible: true },
  { id: 'custom_note', defaultTitle: '个人看板便签', defaultSpan: 'half', defaultVisible: false },
];

const VALID_IDS = new Set<OverviewWidgetId>(OVERVIEW_WIDGET_CATALOG.map((w) => w.id));

export function createDefaultOverviewLayout(): OverviewLayoutConfig {
  return {
    widgets: OVERVIEW_WIDGET_CATALOG.map((w) => ({
      id: w.id,
      visible: w.defaultVisible,
      span: w.defaultSpan,
    })),
    customNoteTitle: '今日聚焦便签',
    customNoteContent: '',
  };
}

export function normalizeOverviewLayout(
  saved?: Partial<OverviewLayoutConfig> | null
): OverviewLayoutConfig {
  const defaults = createDefaultOverviewLayout();
  if (!saved || !Array.isArray(saved.widgets)) {
    return {
      ...defaults,
      customNoteTitle:
        typeof saved?.customNoteTitle === 'string' && saved.customNoteTitle.trim()
          ? saved.customNoteTitle.trim()
          : defaults.customNoteTitle,
      customNoteContent:
        typeof saved?.customNoteContent === 'string'
          ? saved.customNoteContent
          : defaults.customNoteContent,
    };
  }

  const seen = new Set<OverviewWidgetId>();
  const normalized: OverviewWidgetLayoutItem[] = [];

  for (const raw of saved.widgets) {
    if (!raw || typeof raw !== 'object') continue;
    const id = raw.id as OverviewWidgetId;
    if (!VALID_IDS.has(id) || seen.has(id)) continue;
    seen.add(id);
    const catalogItem = OVERVIEW_WIDGET_CATALOG.find((c) => c.id === id)!;
    const customTitle =
      typeof raw.customTitle === 'string' ? raw.customTitle.trim().slice(0, 40) : undefined;
    normalized.push({
      id,
      visible: typeof raw.visible === 'boolean' ? raw.visible : catalogItem.defaultVisible,
      span: raw.span === 'full' || raw.span === 'half' ? raw.span : catalogItem.defaultSpan,
      ...(customTitle ? { customTitle } : {}),
    });
  }

  for (const catalogItem of OVERVIEW_WIDGET_CATALOG) {
    if (!seen.has(catalogItem.id)) {
      normalized.push({
        id: catalogItem.id,
        visible: catalogItem.defaultVisible,
        span: catalogItem.defaultSpan,
      });
    }
  }

  return {
    widgets: normalized,
    customNoteTitle:
      typeof saved.customNoteTitle === 'string' && saved.customNoteTitle.trim()
        ? saved.customNoteTitle.trim().slice(0, 40)
        : defaults.customNoteTitle,
    customNoteContent:
      typeof saved.customNoteContent === 'string' ? saved.customNoteContent.slice(0, 4000) : '',
  };
}

export function reorderOverviewWidgets(
  widgets: OverviewWidgetLayoutItem[],
  fromId: OverviewWidgetId,
  toId: OverviewWidgetId
): OverviewWidgetLayoutItem[] {
  if (fromId === toId) return widgets;
  const fromIdx = widgets.findIndex((w) => w.id === fromId);
  const toIdx = widgets.findIndex((w) => w.id === toId);
  if (fromIdx === -1 || toIdx === -1) return widgets;
  const next = [...widgets];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function moveOverviewWidgetByStep(
  widgets: OverviewWidgetLayoutItem[],
  id: OverviewWidgetId,
  direction: -1 | 1,
  onlyAmongVisible = false
): OverviewWidgetLayoutItem[] {
  const idx = widgets.findIndex((w) => w.id === id);
  if (idx === -1) return widgets;
  let targetIdx = idx + direction;
  if (onlyAmongVisible) {
    while (targetIdx >= 0 && targetIdx < widgets.length && !widgets[targetIdx].visible) {
      targetIdx += direction;
    }
  }
  if (targetIdx < 0 || targetIdx >= widgets.length) return widgets;
  return reorderOverviewWidgets(widgets, id, widgets[targetIdx].id);
}
