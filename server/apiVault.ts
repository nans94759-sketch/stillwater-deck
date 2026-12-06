import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { resolveProjectRoot } from './store.js';
import { expandUserPath } from './agentAdapters.js';
import type {
  ApiVaultCategory,
  ApiVaultItem,
  ApiVaultOwner,
  ApiVaultSnapshot,
} from '../shared/types.js';

export const DEFAULT_API_VAULT_ROOT =
  process.env.STILLWATER_API_VAULT_DIR?.trim() ||
  path.join(resolveProjectRoot(), 'data', 'api-vault');

export function classifyApiVaultItem(
  name: string,
  fileNames: string[]
): {
  owner: ApiVaultOwner;
  category: ApiVaultCategory;
  credentialBadges: string[];
  docFileName?: string;
} {
  const lower = name.toLowerCase();

  let owner: ApiVaultOwner = 'shared';
  if (/自己|个人|deepseek|网站监控|openrouter/i.test(name)) {
    owner = 'personal';
  } else if (/公司|团队|企业|有道智云/i.test(name)) {
    owner = 'company';
  }

  let category: ApiVaultCategory = 'AI 大模型';
  if (/云主机|服务器|京东云|obs|对象存储/i.test(lower)) {
    category = '云主机与存储';
  } else if (/github|代码仓库|网站监控|脚手架|clarity|bing|gsc/i.test(lower)) {
    category = '代码与监控';
  } else if (/生图|视频|语音|tts|音色|讯飞|有道|image|audio|video/i.test(lower)) {
    category = '生图与音视频';
  } else {
    category = 'AI 大模型';
  }

  const badges = new Set<string>();
  let docFileName: string | undefined;

  for (const fn of fileNames) {
    const fl = fn.toLowerCase();
    if (fl.startsWith('.env') && !fl.includes('example')) {
      badges.add('.env 凭证');
    } else if (fl.endsWith('.pem') || fl.endsWith('.key')) {
      badges.add('PEM 私钥');
    } else if (fl.endsWith('.json') && /service|account|cred|key|auth/i.test(fl)) {
      badges.add('JSON 凭证');
    } else if (fl.endsWith('.csv') && /key|api|access/i.test(fl)) {
      badges.add('CSV 密钥');
    } else if (/recovery|backup|恢复码/i.test(fl)) {
      badges.add('恢复码');
    } else if (/(api\s*key|apikey|密钥|账号密码|ak[:_-]?sk|key\.txt|api\.txt)/i.test(fl)) {
      badges.add('密钥文件');
    } else if (fl.endsWith('.pdf') || fl.endsWith('.md') || /文档|说明|readme/i.test(fl)) {
      badges.add('含文档');
    } else if (fl.endsWith('.zip') || fl.endsWith('.tar.gz')) {
      badges.add('含归档包');
    }

    if (
      !docFileName &&
      !/密钥|密码|api\s*key|apikey|recovery|backup|ak:sk/i.test(fl) &&
      (fl.endsWith('.md') || fl.endsWith('.pdf') || /说明|文档|readme/i.test(fl))
    ) {
      docFileName = fn;
    }
  }

  return {
    owner,
    category,
    credentialBadges: Array.from(badges).slice(0, 4),
    docFileName,
  };
}

/**
 * Pure metadata-only scanner for the local 接口 folder.
 * Strictly reads directory/file names and mtimes ONLY — never reads file contents
 * so zero plaintext API keys, passwords, or private keys ever enter memory or API payloads.
 */
export async function scanApiVault(rawRootPath = DEFAULT_API_VAULT_ROOT): Promise<ApiVaultSnapshot> {
  const rootPath = expandUserPath(rawRootPath?.trim() || DEFAULT_API_VAULT_ROOT);
  const scannedAt = new Date().toISOString();
  if (!fsSync.existsSync(rootPath)) {
    return {
      rootPath,
      sourceFound: false,
      scannedAt,
      totalItems: 0,
      items: [],
    };
  }

  const dirents = await fs.readdir(rootPath, { withFileTypes: true });
  const visible = dirents.filter((d) => !d.name.startsWith('.'));

  const items = await Promise.all(
    visible.map(async (entry): Promise<ApiVaultItem> => {
      const fullPath = path.join(rootPath, entry.name);
      const stat = await fs.stat(fullPath).catch(() => null);
      let fileNames: string[] = [];

      if (entry.isDirectory()) {
        try {
          const children = await fs.readdir(fullPath);
          fileNames = children
            .filter((n) => n !== '.DS_Store' && (!n.startsWith('.') || n.startsWith('.env')))
            .sort((a, b) => a.localeCompare(b, 'zh-CN'));
        } catch {
          fileNames = [];
        }
      } else {
        fileNames = [entry.name];
      }

      const { owner, category, credentialBadges, docFileName } = classifyApiVaultItem(
        entry.name,
        fileNames
      );

      const id = `vault-${crypto.createHash('sha1').update(fullPath).digest('hex').slice(0, 10)}`;
      return {
        id,
        name: entry.name,
        path: fullPath,
        kind: entry.isDirectory() ? 'dir' : 'file',
        owner,
        category,
        fileCount: fileNames.length,
        files: fileNames.slice(0, 10),
        credentialBadges,
        docFilePath:
          docFileName && entry.isDirectory() ? path.join(fullPath, docFileName) : undefined,
        updatedAt: stat ? stat.mtime.toISOString() : scannedAt,
      };
    })
  );

  items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return {
    rootPath,
    sourceFound: true,
    scannedAt,
    totalItems: items.length,
    items,
  };
}
