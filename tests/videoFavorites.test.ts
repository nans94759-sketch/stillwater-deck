import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  mergeFavoriteItems,
  parseDouyinFavoritesResponse,
  quoteUnsafeJsonInts,
} from '../server/videoFavorites';

describe('Video Favorites Helpers (Offline)', () => {
  it('quoteUnsafeJsonInts quotes >=16-digit integers without touching strings or small ints', () => {
    const sample =
      '{"Cursor":1795968917976295,"Count":20,"Id":7704337812572867046,"Note":"text 1234567890123456789 inside string","Ratio":1.23456789012345678}';
    const quoted = quoteUnsafeJsonInts(sample);
    const parsed = JSON.parse(quoted) as Record<string, unknown>;
    expect(parsed.Cursor).toBe('1795968917976295');
    expect(parsed.Id).toBe('7704337812572867046');
    expect(parsed.Count).toBe(20);
    expect(parsed.Note).toBe('text 1234567890123456789 inside string');
    expect(typeof parsed.Ratio).toBe('number');
  });

  it('parseDouyinFavoritesResponse extracts exact itemId, author, hashtags, stats, and cursor', () => {
    const mockStdout = `
QR banner ignored
{"ok":true,"data":{"err_no":0,"err_msg":"success","data":{"Cursor":1795968917976295,"HasMore":true,"Items":[{"ItemInfo":{"BaseInfo":{"Id":7704337812572867046,"CreateTime":1793805932,"Desc":"使用 Claude Code 构建本地工作台 #AI工具 #开源项目","Caption":"使用 Claude Code 构建本地工作台 #AI工具 #开源项目","ItemTitle":""},"ShareInfo":{"Url":"https://www.iesdouyin.com/share/video/7704337812572867046/"},"VideoInfo":{"Cover":{"UrlList":["https://example.com/cover.jpg"]}},"StatisticsInfo":{"CommentCountI64":12,"DiggCountI64":340,"ShareCountI64":25,"CollectCount":88}},"RelatedUserInfo":{"7704337812572867046.1":{"BaseInfo":{"Nickname":"测试作者","UniqueId":"test_author"}}}}],"FilterReason":{"7713111298075225339":"status_self_see"}}}}
`;

    const res = parseDouyinFavoritesResponse(mockStdout, '2026-12-07T01:00:00.000Z');
    expect(res.ok).toBe(true);
    expect(res.hasMore).toBe(true);
    expect(res.cursor).toBe('1795968917976295');
    expect(res.filteredCount).toBe(1);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      id: 'dy:7704337812572867046',
      platform: 'douyin',
      itemId: '7704337812572867046',
      title: '使用 Claude Code 构建本地工作台',
      authorName: '测试作者',
      authorId: 'test_author',
      shareUrl: 'https://www.iesdouyin.com/share/video/7704337812572867046/',
      hashtags: ['AI工具', '开源项目'],
      stats: { digg: 340, comment: 12, collect: 88, share: 25 },
      category: '',
      pinned: false,
    });
  });

  it('mergeFavoriteItems deduplicates by id and preserves user curation fields', () => {
    const existing = [
      {
        id: 'dy:7704337812572867046',
        platform: 'douyin' as const,
        itemId: '7704337812572867046',
        title: '旧标题',
        desc: '旧描述',
        authorName: '作者A',
        authorId: 'a',
        shareUrl: 'https://example.com/1',
        coverUrl: '',
        publishedAt: '2026-11-04',
        collectedOrderTs: 1793805932,
        stats: { digg: 10, comment: 1, collect: 2, share: 0 },
        hashtags: [],
        category: 'AI 与工具',
        tags: ['精华'],
        note: '我的个人笔记',
        pinned: true,
        syncedAt: '2026-12-06T00:00:00.000Z',
      },
    ];

    const incoming = [
      {
        ...existing[0],
        title: '新标题',
        stats: { digg: 99, comment: 5, collect: 20, share: 3 },
        category: '',
        tags: [],
        note: '',
        pinned: false,
        syncedAt: '2026-12-07T01:00:00.000Z',
      },
      {
        ...existing[0],
        id: 'dy:7715674801985064232',
        itemId: '7715674801985064232',
        title: '全新收藏',
        collectedOrderTs: 1796500000,
        category: '',
        tags: [],
        note: '',
        pinned: false,
      },
    ];

    const { merged, addedCount, updatedCount } = mergeFavoriteItems(existing, incoming);
    expect(addedCount).toBe(1);
    expect(updatedCount).toBe(1);
    expect(merged).toHaveLength(2);
    const updatedItem = merged.find((i) => i.id === 'dy:7704337812572867046')!;
    expect(updatedItem.title).toBe('新标题');
    expect(updatedItem.stats.digg).toBe(99);
    expect(updatedItem.category).toBe('AI 与工具');
    expect(updatedItem.tags).toEqual(['精华']);
    expect(updatedItem.note).toBe('我的个人笔记');
    expect(updatedItem.pinned).toBe(true);
  });
});

describe('Isolated Store: Video Favorites Curation & AI Organize', () => {
  const prevRoot = process.env.STILLWATER_DATA_ROOT;
  let tmpDir = '';

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stillwater-vfav-'));
    process.env.STILLWATER_DATA_ROOT = tmpDir;
    vi.resetModules();
  });

  afterAll(async () => {
    if (prevRoot === undefined) {
      delete process.env.STILLWATER_DATA_ROOT;
    } else {
      process.env.STILLWATER_DATA_ROOT = prevRoot;
    }
    vi.resetModules();
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('updateVideoFavoriteItem guards secrets and AI organize preserves non-empty manual notes', async () => {
    const {
      mutateVideoFavoritesFile,
      readVideoFavoritesFile,
      updateVideoFavoriteItem,
    } = await import('../server/videoFavorites');
    const { applyOrganizeProposals } = await import('../server/aiOrganize');

    await mutateVideoFavoritesFile((fileState) => {
      fileState.items.push(
        {
          id: 'dy:1001',
          platform: 'douyin',
          itemId: '1001',
          title: '开源知识库 WeKnora 评测',
          desc: '腾讯开源智能体知识库评测 #Agent',
          authorName: '技术UP',
          authorId: 'up1',
          shareUrl: 'https://www.douyin.com/video/1001',
          coverUrl: '',
          publishedAt: '2026-12-02',
          collectedOrderTs: 1796000000,
          stats: { digg: 50, comment: 2, collect: 10, share: 1 },
          hashtags: ['Agent'],
          category: '',
          tags: [],
          note: '',
          pinned: true,
          syncedAt: '2026-12-07T01:00:00.000Z',
        },
        {
          id: 'dy:1002',
          platform: 'douyin',
          itemId: '1002',
          title: '已有手写笔记的视频',
          desc: 'VibeCoding 组件库推荐',
          authorName: '设计UP',
          authorId: 'up2',
          shareUrl: 'https://www.douyin.com/video/1002',
          coverUrl: '',
          publishedAt: '2026-12-01',
          collectedOrderTs: 1795900000,
          stats: { digg: 20, comment: 1, collect: 5, share: 0 },
          hashtags: [],
          category: '',
          tags: [],
          note: '用户保留的手写笔记',
          pinned: false,
          syncedAt: '2026-12-07T01:00:00.000Z',
        }
      );
    });

    await expect(
      updateVideoFavoriteItem('dy:1001', {
        note: 'secret sk-proj-abcdefghijklmnopqrstuvwxyz123456',
      })
    ).rejects.toThrow(/安全拦截/);

    const applied = await applyOrganizeProposals('video_favorites', [
      {
        id: 'dy:1001',
        label: '开源知识库 WeKnora 评测',
        nextCategory: 'AI 与工具',
        nextTags: ['知识库', 'Agent'],
        nextSummary: '适合作为本地智能体 RAG 参考',
      },
      {
        id: 'dy:1002',
        label: '已有手写笔记的视频',
        nextCategory: '设计与产品',
        nextTags: ['UI组件'],
        nextSummary: 'AI 生成摘要不应覆盖手写笔记',
      },
    ]);
    expect(applied.updatedCount).toBe(2);

    const after = await readVideoFavoritesFile();
    const first = after.items.find((i) => i.id === 'dy:1001')!;
    const second = after.items.find((i) => i.id === 'dy:1002')!;
    expect(first.category).toBe('AI 与工具');
    expect(first.tags).toEqual(['知识库', 'Agent']);
    expect(first.note).toBe('适合作为本地智能体 RAG 参考');
    expect(first.pinned).toBe(true);
    expect(second.category).toBe('设计与产品');
    expect(second.note).toBe('用户保留的手写笔记');
  });
});
