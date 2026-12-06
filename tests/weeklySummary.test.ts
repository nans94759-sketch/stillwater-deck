import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_WEEKLY_REPORTS_DIR,
  DEFAULT_WEEKLY_SCHEDULE,
  cancelWeeklySummaryJob,
  collectWeeklyEvidence,
  dismissWeeklySummaryMissed,
  evaluateWeeklyScheduleSlot,
  getWeeklySummarySnapshot,
  parseWeeklySummaryMarkdown,
  runWeeklySummaryGeneration,
  updateWeeklySummarySchedule,
} from '../server/weeklySummary';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe('Weekly Summary scheduler, collector, parser & idempotent runner', () => {
  it('evaluates live window, Policy A missed-window banner, and idempotency guards accurately', () => {
    // 1. Inside Friday 22:00..22:15 Asia/Shanghai window with no report -> shouldTriggerNow = true
    const fri2202 = new Date('2026-12-04T22:02:00+08:00');
    const liveEval = evaluateWeeklyScheduleSlot(DEFAULT_WEEKLY_SCHEDULE, fri2202, ['2026-11-27'], {});
    expect(liveEval.latestSlotKey).toBe('2026-12-04');
    expect(liveEval.shouldTriggerNow).toBe(true);
    expect(liveEval.missedSlot).toBeNull();
    expect(liveEval.nextRunAt?.startsWith('2026-12-11T22:00')).toBe(true);

    // 2. Idempotent: if report already exists for 2026-12-04, do NOT re-trigger
    const hasReportEval = evaluateWeeklyScheduleSlot(
      DEFAULT_WEEKLY_SCHEDULE,
      fri2202,
      ['2026-12-04', '2026-11-27'],
      {}
    );
    expect(hasReportEval.shouldTriggerNow).toBe(false);
    expect(hasReportEval.missedSlot).toBeNull();

    // 3. Idempotent: if lastAttemptedSlotKey matches, do NOT retry within same slot
    const attemptedEval = evaluateWeeklyScheduleSlot(
      DEFAULT_WEEKLY_SCHEDULE,
      fri2202,
      ['2026-11-27'],
      { lastAttemptedSlotKey: '2026-12-04' }
    );
    expect(attemptedEval.shouldTriggerNow).toBe(false);

    // 4. Policy A: Saturday 18:50 without 2026-12-04 report -> missedSlot banner, NEVER auto-trigger
    const sat1850 = new Date('2026-12-05T18:50:00+08:00');
    const missedEval = evaluateWeeklyScheduleSlot(DEFAULT_WEEKLY_SCHEDULE, sat1850, ['2026-11-27'], {});
    expect(missedEval.shouldTriggerNow).toBe(false);
    expect(missedEval.missedSlot).not.toBeNull();
    expect(missedEval.missedSlot?.slotKey).toBe('2026-12-04');
    expect(missedEval.nextRunAt?.startsWith('2026-12-11T22:00')).toBe(true);

    // 5. Saturday 18:50 WITH 2026-12-04 report -> no false missed banner
    const satWithReport = evaluateWeeklyScheduleSlot(
      DEFAULT_WEEKLY_SCHEDULE,
      sat1850,
      ['2026-12-04'],
      {}
    );
    expect(satWithReport.missedSlot).toBeNull();

    // 6. Dismissed missed slot suppresses banner
    const dismissedEval = evaluateWeeklyScheduleSlot(
      DEFAULT_WEEKLY_SCHEDULE,
      sat1850,
      ['2026-11-27'],
      { dismissedMissedSlotKey: '2026-12-04' }
    );
    expect(dismissedEval.missedSlot).toBeNull();

    // 7. Disabled schedule suppresses both trigger and missed banner
    const disabledEval = evaluateWeeklyScheduleSlot(
      { ...DEFAULT_WEEKLY_SCHEDULE, enabled: false },
      fri2202,
      [],
      {}
    );
    expect(disabledEval.shouldTriggerNow).toBe(false);
    expect(disabledEval.missedSlot).toBeNull();
    expect(disabledEval.nextRunAt).toBeNull();
  });

  it('parses sections and P0/P1/P2 action items from real 2026-12-04 weekly summary if present', async () => {
    const samplePath = path.join(DEFAULT_WEEKLY_REPORTS_DIR, '2026-12-04-weekly-summary.md');
    if (!fsSync.existsSync(samplePath)) return;
    const raw = await fs.readFile(samplePath, 'utf-8');
    const parsed = parseWeeklySummaryMarkdown(
      '2026-12-04-weekly-summary.md',
      samplePath,
      raw,
      new Date().toISOString()
    );
    expect(parsed.date).toBe('2026-12-04');
    expect(parsed.sections.length).toBe(4);
    expect(parsed.actionItems.length).toBeGreaterThanOrEqual(4);
    expect(parsed.actionItems.some((a) => a.priority === 'p0')).toBe(true);
    expect(parsed.actionItems.some((a) => a.priority === 'p1')).toBe(true);
  });

  it('collects 7-day brain transcripts, artifacts, scratch files and redacts secrets', async () => {
    const root = await makeTempDir('ws-collect-');
    const brainDir = path.join(root, 'brain');
    const scratchDir = path.join(root, 'scratch');
    const now = new Date('2026-12-05T18:00:00+08:00');

    // Recent conversation
    const convNew = path.join(brainDir, 'conv-new-1234');
    await fs.mkdir(path.join(convNew, '.system_generated', 'logs'), { recursive: true });
    await fs.writeFile(
      path.join(convNew, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        JSON.stringify({
          type: 'USER_INPUT',
          created_at: '2026-12-04T10:00:00+08:00',
          content: '<USER_REQUEST>\n实现周报模块，别泄露 sk-abc12345678901234567890\n</USER_REQUEST>\n<ADDITIONAL_METADATA>ignored</ADDITIONAL_METADATA>',
        }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-04T10:05:00+08:00',
          response: '已完成周报模块开发与全部单测。',
        }),
        // Old turn outside 7d window inside same conv
        JSON.stringify({
          type: 'USER_INPUT',
          created_at: '2026-11-10T10:00:00+08:00',
          content: '<USER_REQUEST>旧月份请求不应出现</USER_REQUEST>',
        }),
      ].join('\n'),
      'utf-8'
    );
    await fs.writeFile(path.join(convNew, 'walkthrough.md'), '# 验收\n6/6 通过', 'utf-8');

    // Ancient conversation (dir + file mtime backdated > 10 days)
    const convOld = path.join(brainDir, 'conv-old-9999');
    await fs.mkdir(path.join(convOld, '.system_generated', 'logs'), { recursive: true });
    const oldTranscript = path.join(convOld, '.system_generated', 'logs', 'transcript.jsonl');
    await fs.writeFile(
      oldTranscript,
      JSON.stringify({
        type: 'USER_INPUT',
        created_at: '2026-11-15T10:00:00+08:00',
        content: '<USER_REQUEST>十天前的老对话</USER_REQUEST>',
      }),
      'utf-8'
    );
    const oldDate = new Date('2026-11-15T10:00:00+08:00');
    await fs.utimes(oldTranscript, oldDate, oldDate);
    await fs.utimes(convOld, oldDate, oldDate);

    // Scratch recent file
    await fs.mkdir(path.join(scratchDir, 'demo-proj'), { recursive: true });
    await fs.writeFile(path.join(scratchDir, 'demo-proj', 'note.md'), 'hi', 'utf-8');

    const evidence = await collectWeeklyEvidence({
      brainDir,
      scratchDir,
      lookbackDays: 7,
      now,
    });

    expect(evidence.stats.activeConvs).toBe(1);
    expect(evidence.stats.mainConvs).toBe(1);
    expect(evidence.stats.userInputs).toBe(1);
    expect(evidence.stats.artifacts).toBe(1);
    expect(evidence.stats.scratchFiles).toBe(1);
    expect(evidence.evidenceMarkdown).toContain('实现周报模块');
    expect(evidence.evidenceMarkdown).toContain('[REDACTED_API_KEY]');
    expect(evidence.evidenceMarkdown).not.toContain('sk-abc12345678901234567890');
    expect(evidence.evidenceMarkdown).not.toContain('旧月份请求不应出现');
    expect(evidence.evidenceMarkdown).not.toContain('十天前的老对话');
  });

  it('runs mocked generation atomically, persists state, prevents overlap, and supports abort', async () => {
    const root = await makeTempDir('ws-run-');
    const brainDir = path.join(root, 'brain');
    const scratchDir = path.join(root, 'scratch');
    const reportsDir = path.join(root, 'weekly-reports');
    const statePath = path.join(root, 'weekly-summary-state.json');

    await fs.mkdir(brainDir, { recursive: true });
    await fs.mkdir(scratchDir, { recursive: true });

    const run = await runWeeklySummaryGeneration({
      trigger: 'manual',
      targetDate: '2026-12-05',
      slotKey: '2026-12-04',
      model: 'deepseek-reasoner',
      reportsDir,
      brainDir,
      scratchDir,
      statePath,
      now: new Date('2026-12-05T18:55:00+08:00'),
      llmRunner: async ({ onContentDelta }) => {
        const md = `# 周度工作总结、核心复盘与下周改进方案\n\n## 一、 本周核心工作总览\n测试总览\n\n## 二、 关键亮点与突破\n测试亮点\n\n## 三、 问题诊断与瓶颈分析\n测试诊断\n\n## 四、 具体改进方案与下周行动建议\n| 优先级 | 所属专项 | 下周核心动作 | 预期结果 |\n| :---: | :--- | :--- | :--- |\n| **P0** | **止水台** | 完成周报定时化验收 | 稳定运行 |`;
        onContentDelta(md);
        return {
          content: md,
          model: 'deepseek-reasoner',
          aborted: false,
          usage: {
            promptTokens: 1200,
            completionTokens: 400,
            totalTokens: 1600,
            estimatedCostRmb: 0.0112,
          },
        };
      },
    });

    expect(run.phase).toBe('completed');
    expect(run.reportPath).toBe(path.join(reportsDir, '2026-12-05-weekly-summary.md'));
    expect(fsSync.existsSync(run.reportPath!)).toBe(true);

    const snap = await getWeeklySummarySnapshot({
      reportsDir,
      statePath,
      now: new Date('2026-12-05T19:00:00+08:00'),
    });
    expect(snap.totalReports).toBe(1);
    expect(snap.reports[0].generatedByStillwater).toBe(true);
    expect(snap.reports[0].actionCount).toBe(1);
    expect(snap.missedSlot).toBeNull();

    // Update schedule & dismiss flow
    const updatedSnap = await updateWeeklySummarySchedule(
      { dayOfWeek: 6, hour: 21, minute: 30, model: 'deepseek-chat' },
      { reportsDir, statePath, now: new Date('2026-12-05T19:00:00+08:00') }
    );
    expect(updatedSnap.schedule.dayOfWeek).toBe(6);
    expect(updatedSnap.schedule.hour).toBe(21);
    expect(updatedSnap.schedule.minute).toBe(30);
    expect(updatedSnap.schedule.model).toBe('deepseek-chat');

    // Concurrent lock & cancellation test
    let releaseSlow!: () => void;
    const slowWait = new Promise<void>((r) => {
      releaseSlow = r;
    });
    const slowPromise = runWeeklySummaryGeneration({
      trigger: 'manual',
      targetDate: '2026-12-06',
      reportsDir,
      brainDir,
      scratchDir,
      statePath,
      llmRunner: async ({ signal }) => {
        await Promise.race([
          slowWait,
          new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true })),
        ]);
        return {
          content: '',
          model: 'deepseek-chat',
          aborted: signal.aborted,
          usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostRmb: 0 },
        };
      },
    });

    await new Promise((r) => setTimeout(r, 20));
    await expect(
      runWeeklySummaryGeneration({
        trigger: 'manual',
        targetDate: '2026-12-07',
        reportsDir,
        brainDir,
        scratchDir,
        statePath,
      })
    ).rejects.toThrow(/正在运行/);

    expect(cancelWeeklySummaryJob()).toBe(true);
    releaseSlow();
    const cancelledRes = await slowPromise;
    expect(cancelledRes.phase).toBe('cancelled');

    // Dismiss missed slot test
    await updateWeeklySummarySchedule(
      { dayOfWeek: 5, hour: 22, minute: 0 },
      { reportsDir, statePath }
    );
    const snapBeforeDismiss = await getWeeklySummarySnapshot({
      reportsDir,
      statePath,
      now: new Date('2026-12-12T10:00:00+08:00'),
    });
    expect(snapBeforeDismiss.missedSlot?.slotKey).toBe('2026-12-11');
    const snapAfterDismiss = await dismissWeeklySummaryMissed({
      reportsDir,
      statePath,
      now: new Date('2026-12-12T10:00:00+08:00'),
    });
    expect(snapAfterDismiss.missedSlot).toBeNull();
  });
});
