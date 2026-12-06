import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { ModuleId } from '../../shared/types';
import { listAllNavModuleIds } from './navigation';

const RELOAD_TS_KEY = 'stillwater.chunkReloadAt';
const PENDING_MODULE_KEY = 'stillwater.pendingModule';
const DEFAULT_RELOAD_COOLDOWN_MS = 10_000;

let latestTargetModule: ModuleId = 'overview';

export function setCurrentTargetModule(moduleId: ModuleId): void {
  latestTargetModule = moduleId;
}

export function isChunkLoadError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? `${err.name}: ${err.message}`
      : typeof err === 'string'
        ? err
        : String(err ?? '');
  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Loading chunk [\w-]+ failed/i.test(msg) ||
    /Loading CSS chunk [\w-]+ failed/i.test(msg) ||
    /Unable to preload CSS/i.test(msg) ||
    /Expected a JavaScript(?:-or-Wasm)? module script/i.test(msg) ||
    /ChunkLoadError/i.test(msg)
  );
}

export function shouldAutoReloadForChunkError(
  lastReloadAt: number | null,
  nowMs: number,
  cooldownMs = DEFAULT_RELOAD_COOLDOWN_MS
): boolean {
  if (lastReloadAt === null || !Number.isFinite(lastReloadAt)) return true;
  return nowMs - lastReloadAt >= cooldownMs;
}

export function savePendingModuleForReload(moduleId: ModuleId = latestTargetModule): void {
  try {
    window.sessionStorage.setItem(PENDING_MODULE_KEY, moduleId);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function consumePendingModuleAfterReload(): ModuleId | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_MODULE_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(PENDING_MODULE_KEY);
    const valid = listAllNavModuleIds();
    return valid.includes(raw as ModuleId) ? (raw as ModuleId) : null;
  } catch {
    return null;
  }
}

export function tryAutoReloadOnceForChunkError(nowMs = Date.now()): boolean {
  try {
    const raw = window.sessionStorage.getItem(RELOAD_TS_KEY);
    const last = raw ? Number(raw) : null;
    if (!shouldAutoReloadForChunkError(last, nowMs)) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_TS_KEY, String(nowMs));
    savePendingModuleForReload(latestTargetModule);
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

/**
 * Drop-in replacement for React.lazy that automatically recovers once when a
 * stale browser tab requests an outdated Vite hashed chunk after a rebuild.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await importer();
    } catch (err) {
      if (isChunkLoadError(err) && tryAutoReloadOnceForChunkError()) {
        // Keep Suspense fallback visible until the browser finishes reloading
        return new Promise<{ default: T }>(() => {});
      }
      throw err;
    }
  });
}
