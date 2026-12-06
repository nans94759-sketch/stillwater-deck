import type { ModuleId, UsageEventInput } from '../../shared/types';

const FLUSH_DELAY_MS = 3500;
const MIN_DURATION_MS = 1000;

let queue: UsageEventInput[] = [];
let flushTimer: number | null = null;

function sendBatch(events: UsageEventInput[], preferBeacon = false): Promise<void> {
  if (events.length === 0) return Promise.resolve();
  const payload = JSON.stringify({ events });

  if (preferBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      const blob = new Blob([payload], { type: 'application/json' });
      if (navigator.sendBeacon('/api/telemetry/events', blob)) {
        return Promise.resolve();
      }
    } catch {
      // Fall back to fetch keepalive
    }
  }

  return fetch('/api/telemetry/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    keepalive: preferBeacon,
  })
    .then(() => undefined)
    .catch(() => undefined);
}

export function flushTelemetryQueue(preferBeacon = false): Promise<void> {
  if (flushTimer !== null) {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (queue.length === 0) return Promise.resolve();
  const batch = queue;
  queue = [];
  return sendBatch(batch, preferBeacon);
}

function enqueue(event: UsageEventInput): void {
  queue.push({ ...event, ts: event.ts || new Date().toISOString() });
  if (queue.length >= 12) {
    flushTelemetryQueue(false);
    return;
  }
  if (flushTimer === null) {
    flushTimer = window.setTimeout(() => {
      flushTelemetryQueue(false);
    }, FLUSH_DELAY_MS);
  }
}

export function trackModuleView(moduleId: ModuleId | string, label?: string): void {
  enqueue({
    type: 'module_view',
    moduleId,
    label,
  });
}

export function trackModuleDuration(moduleId: ModuleId | string, durationMs: number): void {
  if (!Number.isFinite(durationMs) || durationMs < MIN_DURATION_MS) return;
  enqueue({
    type: 'module_duration',
    moduleId,
    durationMs: Math.round(durationMs),
  });
}

export function trackFeatureAction(
  actionId: string,
  label: string,
  moduleId?: ModuleId | string
): void {
  enqueue({
    type: 'feature_action',
    actionId,
    label,
    moduleId,
  });
}
