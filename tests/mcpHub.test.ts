import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deleteMcpServerFromClients,
  parseCodexTomlMcpServers,
  scanMcpHub,
  setCodexTomlServerEnabled,
  syncMcpServerAcrossClients,
  toggleMcpServerOnClient,
  upsertMcpServerToClients,
  type McpClientDef,
} from '../server/mcpHub';

const tempDirs: string[] = [];

async function makeTempEnv() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'stillwater-mcp-hub-'));
  tempDirs.push(root);
  const dataDir = path.join(root, 'data');
  const clients: McpClientDef[] = [
    {
      id: 'antigravity',
      label: 'Antigravity',
      configPath: path.join(root, 'antigravity_mcp.json'),
      format: 'json',
    },
    {
      id: 'claude_code',
      label: 'Claude Code',
      configPath: path.join(root, 'claude.json'),
      format: 'json',
    },
    {
      id: 'codex',
      label: 'Codex',
      configPath: path.join(root, 'codex_config.toml'),
      format: 'toml',
    },
    {
      id: 'cursor',
      label: 'Cursor',
      configPath: path.join(root, 'cursor_mcp.json'),
      format: 'json',
    },
  ];
  return { root, dataDir, clients };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe('MCP Hub cross-client engine', () => {
  it('scans JSON + Codex TOML configs, masks all secrets, and preserves unrelated keys', async () => {
    const { dataDir, clients } = await makeTempEnv();

    await fs.writeFile(
      clients[0].configPath,
      JSON.stringify(
        {
          mcpServers: {
            Framelink: {
              command: 'npx',
              args: ['-y', 'figma-developer-mcp', '--figma-api-key=figd_TEST_SUPER_SECRET_9999', '--stdio'],
            },
            firecrawl: {
              command: 'node',
              args: ['/opt/firecrawl/index.js'],
              env: { FIRECRAWL_API_KEY: 'fc-secret-token-value-123456' },
            },
            bitbrowser: {
              url: 'http://127.0.0.1:54345/mcp',
              headers: { Authorization: 'Bearer super-secret-jwt-9999' },
            },
          },
        },
        null,
        2
      )
    );

    await fs.writeFile(
      clients[1].configPath,
      JSON.stringify(
        {
          userID: 'u-preserve-me',
          projects: { '/tmp/demo': { allowed: true } },
          mcpServers: {
            'cua-driver': { command: '/usr/local/bin/cua-driver', args: ['mcp'] },
          },
        },
        null,
        2
      )
    );

    const initialToml = [
      '# User Codex config',
      'model = "gpt-5"',
      '',
      '[features]',
      'shell = true',
      '',
      '[mcp_servers.computer-use]',
      'command = "./SkyComputerUseClient"',
      'args = ["mcp"]',
      'enabled = false',
      '',
      '[mcp_servers.node_repl]',
      'command = "/bin/node_repl"',
      'args = []',
      'startup_timeout_sec = 120',
      '',
      '[mcp_servers.node_repl.env]',
      `NODE_REPL_TRUSTED_SERVICES = '{"browser":"/tmp/b.mjs"}'`,
      'INTERNAL_API_KEY = "sk-codex-secret-88888888"',
      '',
    ].join('\n');
    await fs.writeFile(clients[2].configPath, initialToml);

    const snap = await scanMcpHub({ clients, dataDir });
    const serialized = JSON.stringify(snap);

    // Zero plaintext secret leakage anywhere in scan payload
    expect(serialized).not.toContain('figd_TEST_SUPER_SECRET_9999');
    expect(serialized).not.toContain('fc-secret-token-value-123456');
    expect(serialized).not.toContain('super-secret-jwt-9999');
    expect(serialized).not.toContain('sk-codex-secret-88888888');

    expect(snap.totals.uniqueServers).toBe(6);
    const framelink = snap.servers.find((s) => s.name === 'Framelink')!;
    expect(framelink.hasSecrets).toBe(true);
    expect(framelink.argsPreview[2]).toContain('--figma-api-key=');
    expect(framelink.argsPreview[2]).toContain('••••');

    const compUse = snap.servers.find((s) => s.name === 'computer-use')!;
    expect(compUse.disabledClients).toEqual(['codex']);
    expect(compUse.enabledClients).toEqual([]);

    const parsedToml = parseCodexTomlMcpServers(initialToml);
    expect(parsedToml.node_repl.env?.NODE_REPL_TRUSTED_SERVICES).toBe('{"browser":"/tmp/b.mjs"}');
  });

  it('losslessly pauses/resumes JSON & Codex TOML servers with backups and zero secret loss', async () => {
    const { dataDir, clients } = await makeTempEnv();

    await fs.writeFile(
      clients[1].configPath,
      JSON.stringify(
        {
          userID: 'keep-intact',
          numStartups: 42,
          mcpServers: {
            firecrawl: {
              command: 'node',
              args: ['/opt/firecrawl.js'],
              env: { FIRECRAWL_API_KEY: 'fc-real-key-preserved-777' },
            },
          },
        },
        null,
        2
      )
    );

    const tomlBefore = [
      'model = "gpt-5"',
      '',
      '[mcp_servers.cua-driver]',
      'command = "/usr/local/bin/cua-driver"',
      'args = ["mcp"]',
      '',
    ].join('\n');
    await fs.writeFile(clients[2].configPath, tomlBefore);

    // 1. Pause firecrawl on claude_code -> removed from live mcpServers, stashed losslessly, unrelated keys preserved
    await toggleMcpServerOnClient('claude_code', 'firecrawl', false, { clients, dataDir });
    const pausedClaudeDoc = JSON.parse(await fs.readFile(clients[1].configPath, 'utf8'));
    expect(pausedClaudeDoc.userID).toBe('keep-intact');
    expect(pausedClaudeDoc.numStartups).toBe(42);
    expect(pausedClaudeDoc.mcpServers.firecrawl).toBeUndefined();

    const snapPaused = await scanMcpHub({ clients, dataDir });
    expect(snapPaused.servers.find((s) => s.name === 'firecrawl')?.disabledClients).toEqual(['claude_code']);

    // Backup file created
    const backups = await fs.readdir(path.join(dataDir, 'mcp-backups'));
    expect(backups.some((f) => f.startsWith('claude_code_'))).toBe(true);

    // 2. Resume firecrawl on claude_code -> exact original raw key restored!
    await toggleMcpServerOnClient('claude_code', 'firecrawl', true, { clients, dataDir });
    const resumedClaudeDoc = JSON.parse(await fs.readFile(clients[1].configPath, 'utf8'));
    expect(resumedClaudeDoc.mcpServers.firecrawl.env.FIRECRAWL_API_KEY).toBe('fc-real-key-preserved-777');

    // 3. Codex TOML pause/resume toggles enabled = false / true surgically without touching model = "gpt-5"
    await toggleMcpServerOnClient('codex', 'cua-driver', false, { clients, dataDir });
    const pausedToml = await fs.readFile(clients[2].configPath, 'utf8');
    expect(pausedToml).toContain('model = "gpt-5"');
    expect(pausedToml).toContain('enabled = false');

    await toggleMcpServerOnClient('codex', 'cua-driver', true, { clients, dataDir });
    const resumedToml = await fs.readFile(clients[2].configPath, 'utf8');
    expect(resumedToml).toContain('enabled = true');
    expect(setCodexTomlServerEnabled(resumedToml, 'missing-srv', false).found).toBe(false);
  });

  it('syncs server-side across JSON and Codex TOML, preserves secrets on edit, and deletes cleanly', async () => {
    const { dataDir, clients } = await makeTempEnv();

    // Upsert new MCP with secret to Antigravity
    await upsertMcpServerToClients(
      {
        name: '21st-dev-magic',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@21st-dev/magic@latest'],
        env: { API_KEY: 'sk-magic-live-secret-9999' },
      },
      ['antigravity'],
      { clients, dataDir }
    );

    // Sync from Antigravity -> Codex (TOML) and Cursor (JSON)
    await syncMcpServerAcrossClients('21st-dev-magic', 'antigravity', ['codex', 'cursor'], {
      clients,
      dataDir,
    });

    const codexRaw = await fs.readFile(clients[2].configPath, 'utf8');
    expect(codexRaw).toContain('[mcp_servers.21st-dev-magic]');
    expect(codexRaw).toContain('[mcp_servers.21st-dev-magic.env]');
    expect(codexRaw).toContain('API_KEY = "sk-magic-live-secret-9999"');

    const cursorDoc = JSON.parse(await fs.readFile(clients[3].configPath, 'utf8'));
    expect(cursorDoc.mcpServers['21st-dev-magic'].env.API_KEY).toBe('sk-magic-live-secret-9999');

    // Edit with masked placeholder preserves original raw secret!
    await upsertMcpServerToClients(
      {
        name: '21st-dev-magic',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@21st-dev/magic@latest', '--verbose'],
        env: { API_KEY: 'sk-m••••9999' },
      },
      ['antigravity'],
      { clients, dataDir, preserveExistingSecrets: true }
    );
    const editedAntigravity = JSON.parse(await fs.readFile(clients[0].configPath, 'utf8'));
    expect(editedAntigravity.mcpServers['21st-dev-magic'].args).toContain('--verbose');
    expect(editedAntigravity.mcpServers['21st-dev-magic'].env.API_KEY).toBe('sk-magic-live-secret-9999');

    // Delete from codex + cursor; antigravity remains untouched
    await deleteMcpServerFromClients('21st-dev-magic', ['codex', 'cursor'], { clients, dataDir });
    const codexAfterDel = await fs.readFile(clients[2].configPath, 'utf8');
    expect(codexAfterDel).not.toContain('21st-dev-magic');
    expect(fsSync.existsSync(clients[0].configPath)).toBe(true);

    const finalSnap = await scanMcpHub({ clients, dataDir });
    expect(finalSnap.servers.find((s) => s.name === '21st-dev-magic')?.installedClients).toEqual([
      'antigravity',
    ]);
  });
});
