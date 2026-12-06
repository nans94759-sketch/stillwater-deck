import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { SocialAccount, SocialPlan, SocialScheduleItem } from '../shared/types';
import {
  buildMonthCalendarCells,
  checkSocialOpsSecrets,
  computeSocialOpsSummary,
  computeSocialPlanProgress,
  createEmptySocialMetrics,
} from '../shared/socialOps';
import { SocialOpsValidationError, createSocialOpsRepo } from '../server/socialOps';

function makeAccount(overrides: Partial<SocialAccount> = {}): SocialAccount {
  return {
    id: 'acc-1',
    platform: 'xiaohongshu',
    platformLabel: '小红书',
    region: 'cn',
    project: '示例项目',
    role: 'main',
    nickname: '示例官方账号',
    handle: '@demo_official',
    profileUrl: '',
    studioUrl: 'https://creator.xiaohongshu.com/',
    status: 'active',
    loginApp: 'chrome',
    loginProfile: 'Profile 1',
    bindPhone: '',
    bindEmail: '',
    realNameHolder: '',
    vaultApp: 'passwords',
    vaultHint: '',
    cadenceDays: 3,
    lastPostedAt: '2026-12-01',
    followers: 1200,
    followerHistory: [
      { date: '2026-11-25', count: 1000 },
      { date: '2026-12-01', count: 1200 },
    ],
    tags: [],
    note: '',
    pinned: false,
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makePlan(overrides: Partial<SocialPlan> = {}): SocialPlan {
  return {
    id: 'splan-1',
    title: '12 月冷启动增长计划',
    project: '示例项目',
    horizon: 'monthly',
    status: 'active',
    periodLabel: '2026-12',
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    targetCadencePerWeek: 4,
    keyResults: [
      { id: 'kr-1', title: '发布干货图文', current: 4, target: 8, unit: '篇' },
      { id: 'kr-2', title: '沉淀高意向线索', current: 10, target: 10, unit: '条' },
    ],
    notes: '',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeScheduleItem(overrides: Partial<SocialScheduleItem> = {}): SocialScheduleItem {
  return {
    id: 'ssched-1',
    title: '效率工具实战拆解',
    project: '示例项目',
    platform: 'xiaohongshu',
    platformLabel: '小红书',
    accountId: 'acc-1',
    status: 'ready',
    format: 'image_text',
    pillar: 'edu_vertical',
    scheduledDate: '2026-12-03',
    scheduledTime: '19:30',
    publishedAt: '',
    hook: '别再死背大纲词表了',
    notes: '',
    postUrl: '',
    metrics: createEmptySocialMetrics(),
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('socialOps pure domain helpers', () => {
  it('computes plan progress with clamping, zero targets, and empty KRs', () => {
    expect(computeSocialPlanProgress(makePlan())).toBe(75);

    expect(
      computeSocialPlanProgress(
        makePlan({
          keyResults: [
            { id: 'k1', title: 'Overachieved', current: 25, target: 10, unit: '篇' },
            { id: 'k2', title: 'Zero target', current: 5, target: 0, unit: '篇' },
          ],
        })
      )
    ).toBe(50);

    expect(
      computeSocialPlanProgress(makePlan({ status: 'active', keyResults: [] }))
    ).toBe(0);
    expect(
      computeSocialPlanProgress(makePlan({ status: 'completed', keyResults: [] }))
    ).toBe(100);
  });

  it('computes social ops summary across accounts, plans, schedule funnel, timing, and metrics', () => {
    const todayIso = '2026-12-03'; // Thursday in week 2026-11-30 .. 2026-12-06
    const accounts: SocialAccount[] = [
      makeAccount({ id: 'a1', lastPostedAt: '2026-12-02', followers: 1200 }),
      makeAccount({
        id: 'a2',
        nickname: '逾期测试号',
        cadenceDays: 3,
        lastPostedAt: '2026-11-25',
        followers: 500,
        followerHistory: [
          { date: '2026-11-20', count: 550 },
          { date: '2026-11-25', count: 500 },
        ],
      }),
      makeAccount({
        id: 'a3',
        nickname: '异常号',
        status: 'restricted',
        cadenceDays: 7,
        lastPostedAt: '2026-12-01',
        followers: null,
        followerHistory: [],
      }),
    ];

    const plans: SocialPlan[] = [
      makePlan({ id: 'p1', status: 'active' }), // 75%
      makePlan({
        id: 'p2',
        status: 'active',
        keyResults: [{ id: 'k', title: '直播', current: 1, target: 4, unit: '场' }],
      }), // 25%
      makePlan({ id: 'p3', status: 'completed', keyResults: [] }), // 100%
    ];

    const schedule: SocialScheduleItem[] = [
      makeScheduleItem({ id: 's-overdue', status: 'drafting', scheduledDate: '2026-12-01' }),
      makeScheduleItem({ id: 's-today', status: 'ready', scheduledDate: '2026-12-03' }),
      makeScheduleItem({ id: 's-next', status: 'idea', scheduledDate: '2026-12-08' }),
      makeScheduleItem({ id: 's-far', status: 'idea', scheduledDate: '2026-12-20' }),
      makeScheduleItem({
        id: 's-pub-week',
        status: 'published',
        scheduledDate: '2026-12-02',
        publishedAt: '2026-12-02',
        metrics: { views: 3200, likes: 180, comments: 24, saves: 95, leads: 6 },
      }),
      makeScheduleItem({
        id: 's-pub-old',
        status: 'published',
        scheduledDate: '2026-11-20',
        publishedAt: '2026-11-20',
        metrics: { views: 1000, likes: 40, comments: 5, saves: 15, leads: 2 },
      }),
      makeScheduleItem({ id: 's-arch', status: 'archived', scheduledDate: '2026-12-01' }),
    ];

    const summary = computeSocialOpsSummary(accounts, plans, schedule, todayIso);

    expect(summary.totalAccounts).toBe(3);
    expect(summary.activeAccounts).toBe(2);
    expect(summary.overdueAccounts).toBe(1);
    expect(summary.issueAccounts).toBe(1);
    expect(summary.totalFollowers).toBe(1700);
    expect(summary.followerDelta).toBe(150); // +200 + (-50)

    expect(summary.activePlansCount).toBe(2);
    expect(summary.completedPlansCount).toBe(1);
    expect(summary.avgPlanProgress).toBe(50); // avg(75, 25)

    expect(summary.funnel).toEqual({
      idea: 2,
      drafting: 1,
      ready: 1,
      published: 2,
      archived: 1,
    });
    expect(summary.pendingScheduleCount).toBe(4);
    expect(summary.todayDueCount).toBe(1);
    expect(summary.overdueScheduleCount).toBe(1);
    expect(summary.overdueSchedule.map((s) => s.id)).toEqual(['s-overdue']);
    expect(summary.upcomingSchedule.map((s) => s.id)).toEqual(['s-today', 's-next']);
    expect(summary.weekScheduledCount).toBe(3); // s-overdue, s-today, s-pub-week (excludes archived)
    expect(summary.weekPublishedCount).toBe(1); // s-pub-week

    expect(summary.totalViews).toBe(4200);
    expect(summary.totalLikes).toBe(220);
    expect(summary.totalComments).toBe(29);
    expect(summary.totalSaves).toBe(110);
    expect(summary.totalLeads).toBe(8);
  });

  it('builds Monday-first month calendar grids for normal, leap, and 6-week months', () => {
    // 2024-02 is a leap month starting on Thursday (offset 3, 29 days => 32 <= 35 cells)
    const leapFeb = buildMonthCalendarCells(2024, 2, '2024-02-29');
    expect(leapFeb).toHaveLength(35);
    expect(leapFeb[0]).toEqual({ iso: '2024-01-29', day: 29, inCurrentMonth: false, isToday: false });
    expect(leapFeb[3]).toEqual({ iso: '2024-02-01', day: 1, inCurrentMonth: true, isToday: false });
    expect(leapFeb.find((c) => c.iso === '2024-02-29')).toEqual({
      iso: '2024-02-29',
      day: 29,
      inCurrentMonth: true,
      isToday: true,
    });

    // 2026-02 is a normal 28-day month starting on Sunday (offset 6, 28 days => 34 <= 35 cells)
    const feb2026 = buildMonthCalendarCells(2026, 2, '2026-02-14');
    expect(feb2026).toHaveLength(35);
    expect(feb2026[0].iso).toBe('2026-01-26');
    expect(feb2026[6]).toEqual({ iso: '2026-02-01', day: 1, inCurrentMonth: true, isToday: false });
    expect(feb2026.filter((c) => c.inCurrentMonth)).toHaveLength(28);

    // 2026-11 starts on Sunday (offset 6, 30 days => 36 > 35 => 42 cells)
    const nov2026 = buildMonthCalendarCells(2026, 11, '2026-11-15');
    expect(nov2026).toHaveLength(42);
    expect(nov2026.filter((c) => c.inCurrentMonth)).toHaveLength(30);
    expect(nov2026.filter((c) => c.isToday).map((c) => c.iso)).toEqual(['2026-11-15']);
  });

  it('blocks API keys, tokens, and passwords while allowing normal Chinese copy', () => {
    expect(checkSocialOpsSecrets(['正常选题', 'sk-1234567890abcdef123456'])).toBeTruthy();
    expect(checkSocialOpsSecrets(['ghp_1234567890abcdefghijkl'])).toBeTruthy();
    expect(checkSocialOpsSecrets(['密码：MySecretPass999'])).toBeTruthy();
    expect(
      checkSocialOpsSecrets([
        '小红书 30 天冷启动复盘：如何保持周更 4 篇不断更',
        '封面钩子：别再用错误方法背 HSK 词汇了',
        null,
        undefined,
      ])
    ).toBeNull();
  });
});

describe('createSocialOpsRepo disk persistence CRUD', () => {
  it('persists plans and schedule items across reloads and rejects secret payloads', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stillwater-social-ops-'));
    const storeFile = path.join(tmpDir, 'social-ops.json');

    try {
      const repo = createSocialOpsRepo(storeFile);

      // Initial read on missing file returns clean empty store
      const initial = await repo.read();
      expect(initial).toEqual({ version: 1, plans: [], schedule: [], updatedAt: '' });

      // Create plan
      const createdPlan = await repo.createPlan({
        title: '12 月小红书起号冲刺',
        project: '示例项目',
        horizon: 'sprint',
        periodLabel: '2026-12',
        startDate: '2026-12-01',
        endDate: '2026-12-30',
        targetCadencePerWeek: 4,
        keyResults: [{ id: 'k1', title: '发布图文', current: 1, target: 12, unit: '篇' }],
      });
      expect(createdPlan.id).toMatch(/^splan-/);
      expect(createdPlan.status).toBe('active');

      // Update plan
      const updatedPlan = await repo.updatePlan(createdPlan.id, {
        status: 'completed',
        keyResults: [{ id: 'k1', title: '发布图文', current: 12, target: 12, unit: '篇' }],
      });
      expect(updatedPlan?.status).toBe('completed');
      expect(updatedPlan?.keyResults[0].current).toBe(12);

      // Create schedule item with platform alias normalization
      const createdSched = await repo.createScheduleItem({
        title: 'AI 搭建本地个人总控面板实战',
        platform: 'xhs',
        project: '个人IP',
        status: 'drafting',
        format: 'image_text',
        pillar: 'ai_build',
        scheduledDate: '2026-12-04',
        scheduledTime: '20:00',
        hook: '一套跑在本机的数字工作台',
      });
      expect(createdSched.id).toMatch(/^ssched-/);
      expect(createdSched.platform).toBe('xiaohongshu');
      expect(createdSched.platformLabel).toBe('小红书');

      // Update schedule item to published auto-fills publishedAt and persists metrics
      const publishedSched = await repo.updateScheduleItem(createdSched.id, {
        status: 'published',
        metrics: { views: 2500, likes: 140, comments: 18, saves: 90, leads: 5 },
      });
      expect(publishedSched?.status).toBe('published');
      expect(publishedSched?.publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(publishedSched?.metrics.views).toBe(2500);

      // Reject secret payloads & empty titles without corrupting saved state
      await expect(
        repo.createPlan({ title: '   ' })
      ).rejects.toThrow(SocialOpsValidationError);
      await expect(
        repo.createScheduleItem({
          title: '泄密测试',
          notes: 'token sk-1234567890abcdef123456',
        })
      ).rejects.toThrow(SocialOpsValidationError);

      // Fresh repo instance reads back exact persisted data from disk
      const freshRepo = createSocialOpsRepo(storeFile);
      const reloaded = await freshRepo.read();
      expect(reloaded.plans).toHaveLength(1);
      expect(reloaded.plans[0].status).toBe('completed');
      expect(reloaded.schedule).toHaveLength(1);
      expect(reloaded.schedule[0].metrics.leads).toBe(5);

      // Delete both items and confirm removal
      expect(await freshRepo.deletePlan(createdPlan.id)).toBe(true);
      expect(await freshRepo.deletePlan('non-existent')).toBe(false);
      expect(await freshRepo.deleteScheduleItem(createdSched.id)).toBe(true);
      expect(await freshRepo.deleteScheduleItem('non-existent')).toBe(false);

      const afterDelete = await freshRepo.read();
      expect(afterDelete.plans).toHaveLength(0);
      expect(afterDelete.schedule).toHaveLength(0);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
