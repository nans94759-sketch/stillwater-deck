#!/usr/bin/env node
/**
 * Stillwater Deck (止水台) — Read-Only Local MCP Server (stdio JSON-RPC 2.0)
 *
 * Works standalone (even when Stillwater Deck HTTP server is stopped).
 * Respects per-module scopes configured in data/external-ai-config.json
 * (and optional STILLWATER_SCOPES env intersection), strictly read-only,
 * with defense-in-depth secret redaction on every response.
 */
import readline from 'node:readline';
import {
  ExternalAiAccessError,
  batchOrganizeViaExternalAi,
  getMcpEffectiveScopes,
  readStillwaterAiProjects,
  readStillwaterBookmarks,
  readStillwaterDigestDoc,
  readStillwaterDigestsList,
  readStillwaterMemoriesList,
  readStillwaterMemoryDoc,
  readStillwaterOverview,
  readStillwaterProjects,
  readStillwaterRelays,
  readStillwaterSkillsAndOps,
  readStillwaterSocial,
  readStillwaterTasks,
  searchStillwaterReadOnly,
  upsertBookmarkViaExternalAi,
  upsertMemoViaExternalAi,
  upsertMemoryViaExternalAi,
  upsertTaskViaExternalAi,
} from './externalAi.js';
import type {
  AiOrganizeDomain,
  AiOrganizeProposalItem,
  ExternalAiScope,
  TaskPriority,
  TaskStatus,
} from '../shared/types.js';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface McpToolDef {
  name: string;
  description: string;
  requiredScope?: ExternalAiScope;
  inputSchema: Record<string, unknown>;
}

const ALL_MCP_TOOLS: McpToolDef[] = [
  {
    name: 'stillwater_overview',
    description:
      'Read an executive read-only overview of Stillwater Deck (止水台) across all currently authorized modules: active tasks, project progress, latest daily digests, pinned personal principles, API relay balance totals, and environment.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_search',
    description:
      'Search across all authorized Stillwater Deck modules (memories, tasks, projects, workflows, daily digests, relays, bookmarks, skills, AI projects, social matrix). Automatically redacted.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search keywords (Chinese or English)' },
        scopes: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional subset of scopes to narrow search',
        },
        limit: { type: 'integer', minimum: 1, maximum: 30, default: 12 },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_list_tasks',
    description: 'List Kanban tasks with optional filtering by status, priority, tag, or keyword.',
    requiredScope: 'tasks_projects',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['all', 'todo', 'in_progress', 'done', 'backlog'] },
        priority: { type: 'string', enum: ['all', 'p0', 'p1', 'p2', 'p3'] },
        tag: { type: 'string' },
        query: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_list_projects',
    description: 'List projects with milestones, plus optional plans and methodology workflows.',
    requiredScope: 'tasks_projects',
    inputSchema: {
      type: 'object',
      properties: {
        includePlans: { type: 'boolean', default: true },
        includeWorkflows: { type: 'boolean', default: true },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_list_memories',
    description: 'List personal memory & profile markdown documents (titles, categories, tags, previews).',
    requiredScope: 'personal_memory',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string' },
        query: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_read_memory',
    description: 'Read the full redacted Markdown content of a single personal memory document by id, slug, or title.',
    requiredScope: 'personal_memory',
    inputSchema: {
      type: 'object',
      properties: {
        idOrSlug: { type: 'string', description: 'Document id, slug, or exact title from stillwater_list_memories' },
      },
      required: ['idOrSlug'],
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_list_digests',
    description: 'List recent local daily digest issues (date, title, action previews).',
    requiredScope: 'daily_digest',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 60, default: 15 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_read_digest',
    description: 'Read the full redacted Markdown content of a daily digest by id, YYYY-MM-DD date, or "latest".',
    requiredScope: 'daily_digest',
    inputSchema: {
      type: 'object',
      properties: {
        idOrDate: { type: 'string', description: 'Digest id, YYYY-MM-DD date, or "latest"' },
      },
      required: ['idOrDate'],
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_get_relays',
    description:
      'Read sanitized API relay balances, online status, and cross-site model pricing (supports multi-keyword filter like "h3 768p" or "deepseek"). Never exposes API keys.',
    requiredScope: 'relays',
    inputSchema: {
      type: 'object',
      properties: {
        modelQuery: { type: 'string', description: 'Space-separated keywords, e.g. "h3 768p" or "claude"' },
        pricingType: { type: 'string', enum: ['all', 'token', 'per_call'] },
        limit: { type: 'integer', minimum: 1, maximum: 150, default: 40 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_list_ai_projects',
    description: 'List local projects discovered by the AI Project Radar (stage, focus, recent conversations).',
    requiredScope: 'ai_projects',
    inputSchema: {
      type: 'object',
      properties: {
        stage: { type: 'string', enum: ['all', 'active', 'paused', 'archived'] },
        query: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_list_bookmarks',
    description: 'Search curated Ego Lite and custom bookmarks by category or keyword.',
    requiredScope: 'bookmarks',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string' },
        query: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_list_skills_ops',
    description: 'List local AI skills catalog plus read-only website health, server metadata, and local weather.',
    requiredScope: 'skills_assets',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_list_social',
    description: 'List redacted social media matrix accounts (posting health, followers; phone/email masked, zero passwords).',
    requiredScope: 'social_accounts',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string' },
        platform: { type: 'string' },
        status: { type: 'string', enum: ['all', 'active', 'warming', 'paused', 'restricted'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_upsert_task',
    description: 'Create or update a Kanban task (requires opt-in write_organize scope; rejects secrets).',
    requiredScope: 'write_organize',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        status: { type: 'string', enum: ['todo', 'in_progress', 'done', 'backlog'] },
        priority: { type: 'string', enum: ['p0', 'p1', 'p2', 'p3'] },
        tag: { type: 'string' },
        dueDate: { type: 'string' },
        notes: { type: 'string' },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_upsert_memo',
    description: 'Create or update a memo note (requires opt-in write_organize scope; rejects secrets).',
    requiredScope: 'write_organize',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        content: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        pinned: { type: 'boolean' },
      },
      required: ['content'],
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_upsert_bookmark',
    description: 'Add or categorize a bookmark URL in Stillwater Bookmarks (requires write_organize).',
    requiredScope: 'write_organize',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        url: { type: 'string' },
        topCategory: { type: 'string' },
        subCategory: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['name', 'url'],
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_upsert_memory',
    description: 'Save a new Markdown document in Stillwater Personal Memory vault (requires write_organize).',
    requiredScope: 'write_organize',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        category: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        content: { type: 'string' },
      },
      required: ['title', 'content'],
      additionalProperties: false,
    },
  },
  {
    name: 'stillwater_batch_organize',
    description:
      'Batch update categories, tags, and summaries for bookmarks, apps, skills, mcp servers, or ai_projects (requires write_organize).',
    requiredScope: 'write_organize',
    inputSchema: {
      type: 'object',
      properties: {
        domain: {
          type: 'string',
          enum: ['bookmarks', 'apps', 'skills', 'mcp', 'ai_projects'],
        },
        proposals: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              nextCategory: { type: 'string' },
              nextSubCategory: { type: 'string' },
              nextTags: { type: 'array', items: { type: 'string' } },
              nextSummary: { type: 'string' },
            },
            required: ['id'],
          },
        },
      },
      required: ['domain', 'proposals'],
      additionalProperties: false,
    },
  },
];

function sendJsonRpc(payload: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...payload })}\n`);
}

export async function handleMcpRequest(
  req: JsonRpcRequest,
  envScopesOverride?: string
): Promise<Record<string, unknown> | null> {
  const { id, method, params } = req;

  // Notifications have no id and expect no response
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return null;
  }

  if (method === 'initialize') {
    const clientVersion =
      typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2024-11-05';
    return {
      id: id ?? null,
      result: {
        protocolVersion: clientVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
        },
        serverInfo: {
          name: 'stillwater-deck',
          version: '1.0.0',
        },
      },
    };
  }

  if (method === 'ping') {
    return { id: id ?? null, result: {} };
  }

  const allowedScopes = await getMcpEffectiveScopes(envScopesOverride);

  if (method === 'tools/list') {
    const tools = ALL_MCP_TOOLS.filter(
      (t) => !t.requiredScope || allowedScopes.has(t.requiredScope)
    ).map(({ requiredScope: _r, ...def }) => def);
    return { id: id ?? null, result: { tools } };
  }

  if (method === 'resources/list') {
    const resources: Array<{ uri: string; name: string; description: string; mimeType: string }> = [
      {
        uri: 'stillwater://overview',
        name: 'Stillwater Overview',
        description: 'Executive read-only summary across authorized modules',
        mimeType: 'application/json',
      },
    ];
    if (allowedScopes.has('tasks_projects')) {
      resources.push({
        uri: 'stillwater://tasks',
        name: 'Tasks',
        description: 'Current tasks and status counts',
        mimeType: 'application/json',
      });
      resources.push({
        uri: 'stillwater://projects',
        name: 'Projects & Workflows',
        description: 'Project milestones, plans, and workflows',
        mimeType: 'application/json',
      });
    }
    if (allowedScopes.has('relays')) {
      resources.push({
        uri: 'stillwater://relays',
        name: 'API Relays & Pricing',
        description: 'Sanitized relay balances and model pricing',
        mimeType: 'application/json',
      });
    }
    return { id: id ?? null, result: { resources } };
  }

  if (method === 'resources/read') {
    const uri = typeof params?.uri === 'string' ? params.uri : '';
    try {
      let data: unknown;
      if (uri === 'stillwater://overview') {
        data = await readStillwaterOverview(allowedScopes);
      } else if (uri === 'stillwater://tasks') {
        data = await readStillwaterTasks(allowedScopes);
      } else if (uri === 'stillwater://projects') {
        data = await readStillwaterProjects(allowedScopes);
      } else if (uri === 'stillwater://relays') {
        data = await readStillwaterRelays(allowedScopes);
      } else {
        return {
          id: id ?? null,
          error: { code: -32602, message: `Unknown resource URI: ${uri}` },
        };
      }
      return {
        id: id ?? null,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(data, null, 2),
            },
          ],
        },
      };
    } catch (err) {
      return {
        id: id ?? null,
        error: {
          code: -32000,
          message: err instanceof Error ? err.message : 'Failed to read resource',
        },
      };
    }
  }

  if (method === 'tools/call') {
    const name = typeof params?.name === 'string' ? params.name : '';
    const args = (params?.arguments && typeof params.arguments === 'object'
      ? params.arguments
      : {}) as Record<string, unknown>;

    try {
      let data: unknown;
      switch (name) {
        case 'stillwater_overview':
          data = await readStillwaterOverview(allowedScopes);
          break;
        case 'stillwater_search':
          data = await searchStillwaterReadOnly(allowedScopes, {
            query: String(args.query || ''),
            scopes: Array.isArray(args.scopes) ? (args.scopes as ExternalAiScope[]) : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
          });
          break;
        case 'stillwater_list_tasks':
          data = await readStillwaterTasks(allowedScopes, {
            status: typeof args.status === 'string' ? args.status : undefined,
            priority: typeof args.priority === 'string' ? args.priority : undefined,
            tag: typeof args.tag === 'string' ? args.tag : undefined,
            query: typeof args.query === 'string' ? args.query : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
          });
          break;
        case 'stillwater_list_projects':
          data = await readStillwaterProjects(allowedScopes, {
            includePlans: typeof args.includePlans === 'boolean' ? args.includePlans : true,
            includeWorkflows: typeof args.includeWorkflows === 'boolean' ? args.includeWorkflows : true,
          });
          break;
        case 'stillwater_list_memories':
          data = await readStillwaterMemoriesList(allowedScopes, {
            category: typeof args.category === 'string' ? args.category : undefined,
            query: typeof args.query === 'string' ? args.query : undefined,
          });
          break;
        case 'stillwater_read_memory':
          data = await readStillwaterMemoryDoc(allowedScopes, String(args.idOrSlug || ''));
          break;
        case 'stillwater_list_digests':
          data = await readStillwaterDigestsList(allowedScopes, {
            limit: typeof args.limit === 'number' ? args.limit : undefined,
          });
          break;
        case 'stillwater_read_digest':
          data = await readStillwaterDigestDoc(allowedScopes, String(args.idOrDate || 'latest'));
          break;
        case 'stillwater_get_relays':
          data = await readStillwaterRelays(allowedScopes, {
            modelQuery: typeof args.modelQuery === 'string' ? args.modelQuery : undefined,
            pricingType: typeof args.pricingType === 'string' ? args.pricingType : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
          });
          break;
        case 'stillwater_list_ai_projects':
          data = await readStillwaterAiProjects(allowedScopes, {
            stage: typeof args.stage === 'string' ? args.stage : undefined,
            query: typeof args.query === 'string' ? args.query : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
          });
          break;
        case 'stillwater_list_bookmarks':
          data = await readStillwaterBookmarks(allowedScopes, {
            category: typeof args.category === 'string' ? args.category : undefined,
            query: typeof args.query === 'string' ? args.query : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
          });
          break;
        case 'stillwater_list_skills_ops':
          data = await readStillwaterSkillsAndOps(allowedScopes, {
            query: typeof args.query === 'string' ? args.query : undefined,
          });
          break;
        case 'stillwater_list_social':
          data = await readStillwaterSocial(allowedScopes, {
            project: typeof args.project === 'string' ? args.project : undefined,
            platform: typeof args.platform === 'string' ? args.platform : undefined,
            status: typeof args.status === 'string' ? args.status : undefined,
          });
          break;
        case 'stillwater_upsert_task':
          data = await upsertTaskViaExternalAi(allowedScopes, {
            id: typeof args.id === 'string' ? args.id : undefined,
            title: typeof args.title === 'string' ? args.title : '',
            status: typeof args.status === 'string' ? (args.status as TaskStatus) : undefined,
            priority: typeof args.priority === 'string' ? (args.priority as TaskPriority) : undefined,
            tag: typeof args.tag === 'string' ? args.tag : undefined,
            dueDate: typeof args.dueDate === 'string' ? args.dueDate : undefined,
            notes: typeof args.notes === 'string' ? args.notes : undefined,
          });
          break;
        case 'stillwater_upsert_memo':
          data = await upsertMemoViaExternalAi(allowedScopes, {
            id: typeof args.id === 'string' ? args.id : undefined,
            title: typeof args.title === 'string' ? args.title : undefined,
            content: typeof args.content === 'string' ? args.content : '',
            tags: Array.isArray(args.tags) ? args.tags.map((t) => String(t)) : undefined,
            pinned: typeof args.pinned === 'boolean' ? args.pinned : undefined,
          });
          break;
        case 'stillwater_upsert_bookmark':
          data = await upsertBookmarkViaExternalAi(allowedScopes, {
            name: typeof args.name === 'string' ? args.name : '',
            url: typeof args.url === 'string' ? args.url : '',
            topCategory: typeof args.topCategory === 'string' ? args.topCategory : undefined,
            subCategory: typeof args.subCategory === 'string' ? args.subCategory : undefined,
            note: typeof args.note === 'string' ? args.note : undefined,
          });
          break;
        case 'stillwater_upsert_memory':
          data = await upsertMemoryViaExternalAi(allowedScopes, {
            title: typeof args.title === 'string' ? args.title : '',
            category: typeof args.category === 'string' ? args.category : undefined,
            tags: Array.isArray(args.tags) ? args.tags.map((t) => String(t)) : undefined,
            content: typeof args.content === 'string' ? args.content : '',
          });
          break;
        case 'stillwater_batch_organize':
          data = await batchOrganizeViaExternalAi(allowedScopes, {
            domain: String(args.domain || '') as AiOrganizeDomain,
            proposals: Array.isArray(args.proposals)
              ? (args.proposals as AiOrganizeProposalItem[])
              : [],
          });
          break;
        default:
          return {
            id: id ?? null,
            error: { code: -32601, message: `Unknown tool: ${name}` },
          };
      }

      return {
        id: id ?? null,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify(data, null, 2),
            },
          ],
          isError: false,
        },
      };
    } catch (err) {
      const msg =
        err instanceof ExternalAiAccessError
          ? `[${err.code}] ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Tool execution failed';
      return {
        id: id ?? null,
        result: {
          content: [{ type: 'text', text: msg }],
          isError: true,
        },
      };
    }
  }

  return {
    id: id ?? null,
    error: { code: -32601, message: `Method not found: ${String(method || '')}` },
  };
}

function startStdioLoop(): void {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: JsonRpcRequest;
    try {
      parsed = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      sendJsonRpc({ id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    try {
      const response = await handleMcpRequest(parsed);
      if (response) sendJsonRpc(response);
    } catch (err) {
      process.stderr.write(`[stillwater-mcp] internal error: ${err instanceof Error ? err.message : String(err)}\n`);
      if (parsed.id !== undefined) {
        sendJsonRpc({
          id: parsed.id,
          error: { code: -32603, message: 'Internal error' },
        });
      }
    }
  });
}

// Start stdio loop only when executed directly (not when imported by unit tests)
const isDirectEntry =
  process.argv[1] &&
  (process.argv[1].endsWith('/mcp.js') ||
    process.argv[1].endsWith('/mcp.cjs') ||
    process.argv[1].endsWith('/mcp.ts'));
if (isDirectEntry) {
  startStdioLoop();
}
