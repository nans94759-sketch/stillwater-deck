import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseBillOcrLines } from '../server/accounting';
import {
  DEFAULT_SKILL_CATEGORIES,
  MAX_ORGANIZE_ITEMS_PER_RUN,
  parseOrganizeBatchJson,
  selectOrganizeCandidates,
  type OrganizeCandidateInput,
} from '../server/aiOrganize';
import { parseSshConfigText } from '../server/servers';
import { parseNetscapeBookmarksHtml } from '../server/system';

describe('AI Organize & Auto-Discovery Helpers (Offline)', () => {
  it('selectOrganizeCandidates filters unclassified and caps at MAX_ORGANIZE_ITEMS_PER_RUN', () => {
    const items: OrganizeCandidateInput[] = Array.from({ length: 80 }, (_, idx) => ({
      id: `item-${idx}`,
      label: `Item ${idx}`,
      currentCategory: idx % 2 === 0 ? '其他' : '效率办公',
      contextText: `ctx-${idx}`,
      isUnclassified: idx % 2 === 0,
    }));

    const unclassified = selectOrganizeCandidates('apps', items, 'unclassified');
    expect(unclassified.length).toBe(40);
    expect(unclassified.every((i) => i.isUnclassified)).toBe(true);

    const allCapped = selectOrganizeCandidates('apps', items, 'all');
    expect(allCapped.length).toBe(MAX_ORGANIZE_ITEMS_PER_RUN);
  });

  it('parseOrganizeBatchJson accepts structured items and drops unknown ids', () => {
    const candidates: OrganizeCandidateInput[] = [
      {
        id: 'app-1',
        label: 'Cursor',
        currentCategory: '其他',
        contextText: 'AI code editor',
        isUnclassified: true,
      },
      {
        id: 'app-2',
        label: 'Figma',
        currentCategory: '其他',
        contextText: 'Design tool',
        isUnclassified: true,
      },
    ];

    const parsed = parseOrganizeBatchJson(
      {
        items: [
          {
            id: 'app-1',
            category: '开发工具',
            summary: 'AI 代码编辑器',
            tags: ['IDE', 'AI', 'IDE'],
            confidence: 0.94,
          },
          {
            id: 'hallucinated-id',
            category: '开发工具',
            summary: 'Should be dropped',
          },
          {
            id: 'app-2',
            category: '非法分类',
            summary: '界面协同设计工具',
          },
        ],
      },
      'apps',
      ['开发工具', '设计与创意', '实用工具'],
      candidates
    );

    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      id: 'app-1',
      nextCategory: '开发工具',
      nextSummary: 'AI 代码编辑器',
      nextTags: ['IDE', 'AI'],
    });
    // Disallowed category falls back to currentCategory while keeping valid summary
    expect(parsed[1].nextCategory).toBe('其他');
    expect(parsed[1].nextSummary).toBe('界面协同设计工具');
  });

  it('parseBillOcrLines extracts Alipay/WeChat receipt amount, merchant, direction, and date', () => {
    const expense = parseBillOcrLines([
      '微信支付',
      '星巴克咖啡',
      '支付成功',
      '实付金额：¥38.50',
      '2026-04-12 14:20:03',
    ]);
    expect(expense.source).toBe('wechat');
    expect(expense.direction).toBe('out');
    expect(expense.amount).toBe(38.5);
    expect(expense.date).toBe('2026-04-12');

    const income = parseBillOcrLines([
      '支付宝',
      '收款成功',
      '+¥120.00',
      '2026年5月3日',
    ]);
    expect(income.source).toBe('alipay');
    expect(income.direction).toBe('in');
    expect(income.amount).toBe(120);
    expect(income.date).toBe('2026-05-03');
  });

  it('parseSshConfigText parses concrete hosts and skips wildcard patterns', () => {
    const sshCfg = `
Host *
  ServerAliveInterval 60

Host prod-web
  HostName 203.0.113.10
  User deploy
  Port 2222
  IdentityFile ~/.ssh/prod_ed25519

Host staging
  HostName 203.0.113.20
`;
    const hosts = parseSshConfigText(sshCfg, '/Users/tester');
    expect(hosts).toEqual([
      {
        name: 'prod-web',
        host: '203.0.113.10',
        user: 'deploy',
        port: 2222,
        keyPath: '~/.ssh/prod_ed25519',
      },
      {
        name: 'staging',
        host: '203.0.113.20',
        user: 'root',
        port: 22,
        keyPath: '',
      },
    ]);
  });

  it('parseNetscapeBookmarksHtml parses folder hierarchy and skips non-http URLs', () => {
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3>书签栏</H3>
  <DL><p>
    <DT><H3>AI 与开发</H3>
    <DL><p>
      <DT><H3>模型文档</H3>
      <DL><p>
        <DT><A HREF="https://platform.deepseek.com/">DeepSeek API Docs</A>
        <DT><A HREF="javascript:alert(1)">Bad Bookmarklet</A>
        <DT><A HREF="https://platform.deepseek.com/">Duplicate Docs</A>
      </DL><p>
    </DL><p>
  </DL><p>
</DL><p>`;

    const items = parseNetscapeBookmarksHtml(html);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: 'DeepSeek API Docs',
      url: 'https://platform.deepseek.com/',
    });
    expect(items[0].topCategory).toBeTruthy();
  });

  it('DEFAULT_SKILL_CATEGORIES includes clean functional buckets', () => {
    expect(DEFAULT_SKILL_CATEGORIES.length).toBeGreaterThanOrEqual(5);
    expect(DEFAULT_SKILL_CATEGORIES).toContain('其他');
  });
});

describe('Isolated Store: AI Organize Mocked LLM & MCP Write Guard', () => {
  const prevRoot = process.env.STILLWATER_DATA_ROOT;
  let tmpDir = '';

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stillwater-ai-org-'));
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

  it('previewOrganizeJob with mocked LLM and applyOrganizeProposals preserves pinned/starred and blocks secrets', async () => {
    const { readStore, mutateStore } = await import('../server/store');
    const { previewOrganizeJob, applyOrganizeProposals } = await import('../server/aiOrganize');

    // Seed an isolated bookmark + skill metadata entry
    await mutateStore((s) => {
      s.customBookmarks.push({
        id: 'bm-test-1',
        name: 'Vitest Docs',
        url: 'https://vitest.dev',
        topCategory: '未分类书签',
        subCategory: '默认分组',
        note: '',
        createdAt: new Date().toISOString(),
      });
      s.bookmarkMeta['bm-test-1'] = { pinned: true, note: 'Keep pin' };
      s.skillMeta['demo-skill'] = { starred: true, note: '' };
    });

    let llmCalls = 0;
    let firstCandidateId = '';
    const preview = await previewOrganizeJob('bookmarks', 'unclassified', undefined, async ({ userPrompt }) => {
      llmCalls += 1;
      const batch = JSON.parse(userPrompt) as Array<{ id: string; name: string }>;
      expect(batch.length).toBeGreaterThan(0);
      if (!firstCandidateId) {
        firstCandidateId = batch[0].id;
      }
      return {
        data: {
          items: [
            {
              id: batch[0].id,
              topCategory: '开发与技术',
              subCategory: '测试框架',
              summary: '单元测试站点简介',
            },
          ],
        },
        usage: { promptTokens: 120, completionTokens: 45, totalTokens: 165, estimatedCostRmb: 0.0001 },
        model: 'deepseek-chat',
      };
    });

    expect(llmCalls).toBeGreaterThanOrEqual(1);
    expect(preview.proposals.length).toBeGreaterThanOrEqual(1);
    expect(preview.proposals[0]).toMatchObject({
      id: firstCandidateId,
      nextCategory: '开发与技术',
      nextSubCategory: '测试框架',
      nextSummary: '单元测试站点简介',
    });

    // Apply bookmark & skill proposals and verify pinned/starred stay intact
    const appliedBm = await applyOrganizeProposals('bookmarks', [
      {
        id: 'bm-test-1',
        label: 'Vitest Docs',
        prevCategory: '未分类书签',
        nextCategory: '开发与技术',
        nextSubCategory: '测试框架',
        nextSummary: 'Vite 单元测试框架官网',
      },
    ]);
    expect(appliedBm.updatedCount).toBe(1);

    const appliedSkill = await applyOrganizeProposals('skills', [
      {
        id: 'demo-skill',
        label: 'demo-skill',
        prevCategory: '其他',
        nextCategory: '开发工程',
        nextSummary: '示例开发技能',
      },
    ]);
    expect(appliedSkill.updatedCount).toBe(1);

    const updatedStore = await readStore();
    expect(updatedStore.bookmarkMeta['bm-test-1'].pinned).toBe(true);
    expect(updatedStore.bookmarkMeta['bm-test-1'].customTopCategory).toBe('开发与技术');
    expect(updatedStore.skillMeta['demo-skill'].starred).toBe(true);
    expect(updatedStore.skillMeta['demo-skill'].category).toBe('开发工程');
    expect(updatedStore.skillMeta['demo-skill'].summary).toBe('示例开发技能');

    // Secret string injection must throw before writing
    await expect(
      applyOrganizeProposals('bookmarks', [
        {
          id: 'bm-test-1',
          label: 'Vitest Docs',
          prevCategory: '开发与技术',
          nextCategory: '开发与技术',
          nextSummary: 'key sk-proj-abcdefghijklmnopqrstuvwxyz123456',
        },
      ])
    ).rejects.toThrow(/安全拦截/);
  });

  it('MCP write_organize scope is default-denied and enforces secret guard when enabled', async () => {
    const { updateExternalAiConfig } = await import('../server/externalAi');
    const { handleMcpRequest } = await import('../server/mcp');
    const { readStore } = await import('../server/store');

    // 1. Without write_organize scope -> write tool hidden & rejected
    const listReadOnly = (await handleMcpRequest(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      'bookmarks,tasks_projects'
    )) as { result: { tools: Array<{ name: string }> } };
    expect(listReadOnly.result.tools.some((t) => t.name === 'stillwater_upsert_task')).toBe(false);

    const deniedCall = (await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'stillwater_upsert_task',
          arguments: { title: 'Should fail' },
        },
      },
      'bookmarks,tasks_projects'
    )) as { error?: { message: string }; result?: { isError?: boolean } };
    expect(deniedCall.error || deniedCall.result?.isError).toBeTruthy();

    // 2. Enable write_organize in isolated store + env scopes -> tool executes cleanly
    await updateExternalAiConfig({
      mcpAllowedScopes: ['bookmarks', 'tasks_projects', 'write_organize'],
    });

    const okCall = (await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'stillwater_upsert_task',
          arguments: { title: 'Isolated MCP Task', priority: 'p1', notes: 'From test' },
        },
      },
      'bookmarks,tasks_projects,write_organize'
    )) as { result: { content: Array<{ text: string }>; isError?: boolean } };

    expect(okCall.result.isError).not.toBe(true);
    const storeAfter = await readStore();
    expect(storeAfter.tasks.some((t) => t.title === 'Isolated MCP Task')).toBe(true);

    // 3. Attempting to write suspected secret token through MCP is rejected
    const secretCall = (await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'stillwater_upsert_task',
          arguments: {
            title: 'Leak Check',
            notes: 'token ghp_1234567890abcdefghijklmnopqrstuvwxyzABCD',
          },
        },
      },
      'bookmarks,tasks_projects,write_organize'
    )) as { result?: { isError?: boolean; content: Array<{ text: string }> }; error?: { message: string } };
    expect(secretCall.error || secretCall.result?.isError).toBeTruthy();
  });
});
