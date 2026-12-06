import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanAgentConversationTitle,
  decodeEncodedProjectDirName,
  inferUniversalProjectCategory,
  probeAgentSource,
} from '../server/agentAdapters';
import {
  assertSafePublicHttpUrl,
  fetchFeedArticles,
  getDefaultDailyDigestConfig,
  isPrivateOrReservedIp,
  parseFeedOrHtmlItems,
} from '../server/digestSources';
import {
  AI_PROVIDER_PRESETS,
  getAiProviderPublicConfig,
  maskSecretValue,
  saveAiProviderConfig,
} from '../server/aiClient';
import { detectBrowserBookmarkSources, resolveEffectiveSkillRoots } from '../server/system';
import {
  createInitialStore,
  normalizeLoadedStore,
  resolveProjectRoot,
} from '../server/store';
import { ALL_ENABLED_SCAN_PERMISSIONS, DEFAULT_SCAN_PERMISSIONS } from '../shared/types';
import { DEFAULT_SOCIAL_PROJECTS } from '../shared/socialCatalog';
import { SOCIAL_CONTENT_PILLAR_META } from '../shared/socialOps';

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

describe('Portable Agent Adapters', () => {
  it('parses Cursor transcripts, Claude/WorkBuddy JSONL, generic JSONL, and Markdown directories', async () => {
    const root = await makeTempDir('sw-agents-');

    // 1. Cursor fixture
    const cursorDir = path.join(root, 'cursor-projects', 'Users-alice-my-cursor-app', 'agent-transcripts', 'sess-1');
    await fs.mkdir(cursorDir, { recursive: true });
    await fs.writeFile(
      path.join(cursorDir, 'sess-1.jsonl'),
      [
        JSON.stringify({
          role: 'user',
          message: { content: [{ type: 'text', text: '<user_query>\nBuild authentication module\n</user_query>' }] },
        }),
        JSON.stringify({
          role: 'assistant',
          message: { content: [{ type: 'text', text: 'Working on auth' }] },
        }),
      ].join('\n'),
      'utf-8'
    );

    const cursorProbe = await probeAgentSource({
      id: 'cursor',
      label: 'Cursor',
      driver: 'cursor_transcripts_jsonl',
      rootPath: path.join(root, 'cursor-projects'),
    });
    expect(cursorProbe.ok).toBe(true);
    expect(cursorProbe.exists).toBe(true);
    expect(cursorProbe.count).toBe(1);
    expect(cursorProbe.samples[0]?.title).toContain('Build authentication module');

    // 2. Claude / WorkBuddy fixture with explicit cwd
    const claudeDir = path.join(root, 'claude-projects', 'Users-bob-api-service');
    await fs.mkdir(claudeDir, { recursive: true });
    await fs.writeFile(
      path.join(claudeDir, 'abc.jsonl'),
      JSON.stringify({
        cwd: '/Users/bob/api-service',
        type: 'user',
        message: { content: 'Optimize PostgreSQL query performance' },
      }) + '\n',
      'utf-8'
    );
    const claudeProbe = await probeAgentSource({
      id: 'workbuddy',
      label: 'WorkBuddy',
      driver: 'claude_projects_jsonl',
      rootPath: path.join(root, 'claude-projects'),
    });
    expect(claudeProbe.count).toBe(1);
    expect(claudeProbe.samples[0]?.projectPath).toBe('/Users/bob/api-service');
    expect(claudeProbe.samples[0]?.title).toBe('Optimize PostgreSQL query performance');

    // 3. Generic JSONL dir (OpenClaw-like nested dirs skipping skills/)
    const openclawDir = path.join(root, 'openclaw');
    await fs.mkdir(path.join(openclawDir, 'sessions'), { recursive: true });
    await fs.mkdir(path.join(openclawDir, 'skills'), { recursive: true });
    await fs.writeFile(
      path.join(openclawDir, 'sessions', 's1.jsonl'),
      JSON.stringify({ cwd: '/Users/bob/openclaw-bot', role: 'user', content: 'Deploy Telegram webhook' }) + '\n',
      'utf-8'
    );
    const ocProbe = await probeAgentSource({
      id: 'openclaw',
      label: 'OpenClaw',
      driver: 'generic_jsonl_dir',
      rootPath: openclawDir,
    });
    expect(ocProbe.count).toBe(1);
    expect(ocProbe.samples[0]?.title).toBe('Deploy Telegram webhook');

    // 4. Generic Markdown dir
    const mdDir = path.join(root, 'agent-notes');
    await fs.mkdir(mdDir, { recursive: true });
    await fs.writeFile(
      path.join(mdDir, 'note-1.md'),
      '# Refactor Billing Engine\nproject: /Users/bob/billing\n\nSwitched Stripe webhooks to idempotent queue.\n',
      'utf-8'
    );
    const mdProbe = await probeAgentSource({
      id: 'custom-md',
      label: 'Notes',
      driver: 'generic_markdown_dir',
      rootPath: mdDir,
    });
    expect(mdProbe.count).toBe(1);
    expect(mdProbe.samples[0]?.title).toBe('Refactor Billing Engine');
    expect(mdProbe.samples[0]?.projectPath).toBe('/Users/bob/billing');
  });

  it('decodes hyphenated encoded directories accurately using existing disk segments', async () => {
    const tmp = await makeTempDir('sw-decode-');
    const nested = path.join(tmp, 'my-hyphen-app');
    await fs.mkdir(nested, { recursive: true });
    const encoded = nested.replace(/^\//, '').replace(/\//g, '-');
    expect(decodeEncodedProjectDirName(encoded)).toBe(nested);
  });

  it('cleans user_query tags and infers universal & custom categories', () => {
    expect(cleanAgentConversationTitle('<user_query>\nFix dark mode contrast\n</user_query>')).toBe(
      'Fix dark mode contrast'
    );
    expect(inferUniversalProjectCategory('stripe-cli', '/tmp/stripe-cli', 'API client')).toBe('工程开发');
    expect(
      inferUniversalProjectCategory('design-doc', '/tmp/design-doc', 'blog', ['自定义类别'])
    ).toBe('内容与文档');
    expect(
      inferUniversalProjectCategory('custom-topic', '/tmp/custom-topic', 'notes', ['custom-topic'])
    ).toBe('custom-topic');
  });
});

describe('Standalone Daily Digest Engine & SSRF Guards', () => {
  it('defaults daily schedule to disabled so fresh installs never run background LLM calls unexpectedly', () => {
    const def = getDefaultDailyDigestConfig();
    expect(def.schedule.enabled).toBe(false);
    expect(def.feeds.length).toBeGreaterThan(0);
  });

  it('parses RSS 2.0, Atom, and HTML fallback cleanly', () => {
    const rss = `<?xml version="1.0"?><rss version="2.0"><channel><item><title><![CDATA[AI Release Note]]></title><link>https://example.com/1</link><description>Summary here</description></item></channel></rss>`;
    const rssItems = parseFeedOrHtmlItems(rss, 'rss', 'https://example.com/rss');
    expect(rssItems).toHaveLength(1);
    expect(rssItems[0].title).toBe('AI Release Note');
    expect(rssItems[0].link).toBe('https://example.com/1');

    const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom Story</title><link rel="alternate" href="https://example.com/atom-1"/><summary>Brief</summary></entry></feed>`;
    const atomItems = parseFeedOrHtmlItems(atom, 'rss', 'https://example.com/atom');
    expect(atomItems).toHaveLength(1);
    expect(atomItems[0].title).toBe('Atom Story');
    expect(atomItems[0].link).toBe('https://example.com/atom-1');

    const html = `<html><head><title>Engineering Blog</title><meta name="description" content="Latest architecture notes"></head><body><p>Body</p></body></html>`;
    const webItems = parseFeedOrHtmlItems(html, 'webpage', 'https://example.com/blog');
    expect(webItems).toHaveLength(1);
    expect(webItems[0].title).toBe('Engineering Blog');
    expect(webItems[0].summary).toContain('Latest architecture notes');
  });

  it('blocks private/loopback/metadata IPs and unsafe HTTP redirects (SSRF defense)', async () => {
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('10.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);

    await expect(assertSafePublicHttpUrl('http://localhost:4318/api/bootstrap')).rejects.toThrow();
    await expect(assertSafePublicHttpUrl('http://127.0.0.1:4318')).rejects.toThrow();
    await expect(assertSafePublicHttpUrl('http://169.254.169.254/latest/meta-data/')).rejects.toThrow();
    await expect(assertSafePublicHttpUrl('file:///etc/passwd')).rejects.toThrow();

    // Redirect SSRF test: initial host resolves to public IP, 302 redirects to 127.0.0.1
    const mockLookup = async () => [{ address: '93.184.216.34' }];
    const mockFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1:4318/api/bootstrap' },
      });

    await expect(
      fetchFeedArticles(
        { url: 'https://public.example.com/feed.xml', type: 'rss' },
        { lookupFn: mockLookup, fetchImpl: mockFetch }
      )
    ).rejects.toThrow(/安全拦截|禁止访问/);
  });
});

describe('Portable AI Provider Config & Secret Masking', () => {
  it('masks secrets and saves 0600 secrets file supporting keyless Ollama (restoring prior config)', async () => {
    expect(maskSecretValue('')).toBe('');
    expect(maskSecretValue('short')).toBe('••••');
    expect(maskSecretValue('sk-1234567890abcdef')).toBe('sk-••••cdef');
    expect(AI_PROVIDER_PRESETS.some((p) => p.id === 'ollama' && !p.requiresApiKey)).toBe(true);

    const secretsPath = path.join(resolveProjectRoot(), 'data', 'ai-provider-secrets.json');
    const hadPrev = fsSync.existsSync(secretsPath);
    const prevContent = hadPrev ? await fs.readFile(secretsPath) : null;

    try {
      const saved = await saveAiProviderConfig({
        preset: 'ollama',
        baseUrl: 'http://127.0.0.1:11434/v1',
        chatModel: 'qwen2.5:7b',
        reasoningModel: 'deepseek-r1:7b',
        apiKey: '',
      });
      expect(saved.preset).toBe('ollama');
      expect(saved.requiresApiKey).toBe(false);
      expect(saved.hasApiKey).toBe(false);

      const stat = await fs.stat(secretsPath);
      expect(stat.mode & 0o777).toBe(0o600);

      const pub = await getAiProviderPublicConfig();
      expect(pub.baseUrl).toBe('http://127.0.0.1:11434/v1');
      expect((pub as unknown as { apiKey?: string }).apiKey).toBeUndefined();
    } finally {
      if (hadPrev && prevContent) {
        await fs.writeFile(secretsPath, prevContent, { mode: 0o600 });
      } else {
        await fs.rm(secretsPath, { force: true });
      }
    }
  });
});

describe('Multi-Browser Bookmarks & Custom Skill Dirs', () => {
  it('detects standard Chromium browser bookmark paths and resolves custom skill directories', async () => {
    const browsers = detectBrowserBookmarkSources('/Users/demo');
    expect(browsers.map((b) => b.id)).toEqual(
      expect.arrayContaining(['chrome', 'arc', 'edge', 'brave', 'egolite'])
    );

    const tmpSkill = await makeTempDir('sw-skills-');
    const roots = resolveEffectiveSkillRoots([
      { id: 'team-skills', label: 'Team Skills', dir: tmpSkill, enabled: true },
      { id: 'disabled-skills', label: 'Off', dir: '/tmp/nonexistent-dir', enabled: false },
    ]);
    expect(roots.some((r) => r.source === 'team-skills' && r.dir === tmpSkill)).toBe(true);
    expect(roots.some((r) => r.source === 'disabled-skills')).toBe(false);
  });
});

describe('Zero Personal Residue in Standalone Defaults', () => {
  it('keeps default social projects, pillars, and standalone store free of hardcoded user paths or personal placeholders', () => {
    const forbidden = /file:\/\/\/Users\/|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|ghp_[A-Za-z0-9]{20,}/i;
    expect(Array.isArray(DEFAULT_SOCIAL_PROJECTS)).toBe(true);
    for (const proj of DEFAULT_SOCIAL_PROJECTS) {
      expect(proj).not.toMatch(forbidden);
    }
    for (const meta of Object.values(SOCIAL_CONTENT_PILLAR_META)) {
      expect(meta.label).not.toMatch(forbidden);
      expect(meta.shortLabel).not.toMatch(forbidden);
    }

    const prevStandalone = process.env.STILLWATER_STANDALONE;
    process.env.STILLWATER_STANDALONE = '1';
    try {
      const store = createInitialStore();
      expect(JSON.stringify(store)).not.toMatch(forbidden);
      expect(store.settings.defaultFileRoot).toBe(os.homedir());
      expect(store.settings.onboardingCompleted).toBe(false);
      expect(store.settings.scanPermissions).toEqual(DEFAULT_SCAN_PERMISSIONS);
    } finally {
      if (prevStandalone === undefined) {
        delete process.env.STILLWATER_STANDALONE;
      } else {
        process.env.STILLWATER_STANDALONE = prevStandalone;
      }
    }

    // Fresh store defaults to non-silent (all false) scan permissions regardless of mode
    const freshStore = createInitialStore();
    expect(freshStore.settings.onboardingCompleted).toBe(false);
    expect(freshStore.settings.scanPermissions).toEqual(DEFAULT_SCAN_PERMISSIONS);

    // Legacy store migration: stores saved before `scanPermissions` existed keep full scanning
    const legacyMigrated = normalizeLoadedStore({
      version: 1,
      settings: {
        theme: 'light',
        deckName: '止水台',
        deckSubtitle: 'Stillwater Deck',
        motto: 'test',
        defaultFileRoot: '/tmp',
        activeCityId: 'beijing',
        savedCities: [],
      },
    });
    expect(legacyMigrated.settings.scanPermissions).toEqual(ALL_ENABLED_SCAN_PERMISSIONS);
    expect(legacyMigrated.settings.onboardingCompleted).toBe(true);

    // Explicit partial scanPermissions keeps unmentioned flags disabled
    const explicitPartial = normalizeLoadedStore({
      version: 1,
      settings: {
        theme: 'light',
        deckName: '止水台',
        deckSubtitle: 'Stillwater Deck',
        motto: 'test',
        defaultFileRoot: '/tmp',
        activeCityId: 'beijing',
        savedCities: [],
        onboardingCompleted: true,
        scanPermissions: { ...DEFAULT_SCAN_PERMISSIONS, apps: true },
      },
    });
    expect(explicitPartial.settings.scanPermissions).toEqual({
      ...DEFAULT_SCAN_PERMISSIONS,
      apps: true,
    });
  });

  it('contains zero hardcoded local developer paths or real private keys across server/, shared/, and src/', async () => {
    const projectRoot = resolveProjectRoot();
    const dirsToScan = ['server', 'shared', 'src'];
    const forbiddenSourcePattern =
      /\/Users\/[a-zA-Z0-9._-]+\/|file:\/\/\/Users\/|C:\\Users\\|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|sk-(?:proj-)?[A-Za-z0-9]{24,}/i;

    async function walkTsFiles(dir: string): Promise<string[]> {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          files.push(...(await walkTsFiles(full)));
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          files.push(full);
        }
      }
      return files;
    }

    const violations: string[] = [];
    for (const sub of dirsToScan) {
      const dirPath = path.join(projectRoot, sub);
      if (!fsSync.existsSync(dirPath)) continue;
      const files = await walkTsFiles(dirPath);
      for (const file of files) {
        const content = await fs.readFile(file, 'utf-8');
        const m = content.match(forbiddenSourcePattern);
        if (m) {
          violations.push(`${path.relative(projectRoot, file)}: matched "${m[0]}"`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
