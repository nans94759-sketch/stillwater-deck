import { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ListTree,
  Loader2,
  Search,
} from 'lucide-react';
import type { ExpertAgenticStep } from '../../shared/types';

function StepIcon({ step }: { step: ExpertAgenticStep }) {
  if (step.status === 'running') {
    return <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--accent)]" />;
  }
  if (step.tool === 'read_article_section') {
    return <BookOpen className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />;
  }
  if (step.tool === 'list_expert_articles') {
    return <ListTree className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />;
  }
  return <Search className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />;
}

export function upsertAgenticStep(
  prev: ExpertAgenticStep[],
  incoming: ExpertAgenticStep
): ExpertAgenticStep[] {
  const idx = prev.findIndex((s) => s.id === incoming.id);
  if (idx >= 0) {
    const next = [...prev];
    next[idx] = incoming;
    return next;
  }
  return [...prev, incoming];
}

export function AgenticStepsTrace({
  steps,
  streaming = false,
}: {
  steps?: ExpertAgenticStep[];
  streaming?: boolean;
}) {
  const [open, setOpen] = useState(streaming);
  if (!steps || steps.length === 0) return null;

  if (streaming) {
    return (
      <div className="rounded-lg border border-[var(--accent-border)]/70 bg-[var(--accent-soft)]/35 px-2.5 py-2 space-y-1.5">
        <div className="text-[10px] font-medium text-[var(--accent)] flex items-center gap-1.5">
          <span>Agentic 自主补搜轨迹</span>
          <span className="tabular-nums opacity-75">({steps.length} 步)</span>
        </div>
        <div className="space-y-1">
          {steps.map((s) => (
            <div
              key={s.id}
              className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]"
            >
              <StepIcon step={s} />
              <span className="truncate">{s.label}</span>
              {s.status === 'done' && (
                <span className="ml-auto shrink-0 text-[10px] text-[var(--text-muted)] tabular-nums">
                  {typeof s.addedPassages === 'number' ? `+${s.addedPassages}` : ''}
                  {typeof s.latencyMs === 'number' ? ` · ${s.latencyMs}ms` : ''}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 px-2.5 py-1 text-left text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
        <span>AI 自主补搜了 {steps.length} 次知识库</span>
      </button>
      {open && (
        <div className="border-t border-[var(--border-subtle)] px-2.5 py-1.5 space-y-1">
          {steps.map((s) => (
            <div
              key={s.id}
              className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]"
            >
              <StepIcon step={s} />
              <span className="truncate text-[var(--text-secondary)]">{s.label}</span>
              <span className="ml-auto shrink-0 tabular-nums">
                {typeof s.addedPassages === 'number' ? `+${s.addedPassages}` : ''}
                {typeof s.latencyMs === 'number' ? ` · ${s.latencyMs}ms` : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
