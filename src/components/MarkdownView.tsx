import type { ReactNode } from 'react';

function renderInline(text: string, depth = 0): ReactNode[] {
  if (depth > 4) return [text];
  const nodes: ReactNode[] = [];
  // Matches markdown links [label](url), inline code `code`, bold+italic ***text***, bold **text**, italic *text*
  const tokenRe =
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|`([^`]+)`|\*\*\*\s*([^\n]+?)\s*\*\*\*|\*\*\s*([^\n]+?)\s*\*\*|\*([^*\n]+)\*/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    if (match[1] && match[2]) {
      nodes.push(
        <a
          key={`lnk-${keyIdx++}`}
          href={match[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[var(--accent)] underline decoration-[var(--accent)]/40 underline-offset-2 hover:decoration-[var(--accent)] break-all"
        >
          {match[1]}
        </a>
      );
    } else if (match[3]) {
      nodes.push(
        <code
          key={`code-${keyIdx++}`}
          className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--text-primary)]"
        >
          {match[3]}
        </code>
      );
    } else if (match[4]) {
      nodes.push(
        <strong key={`bi-${keyIdx++}`} className="font-semibold italic text-[var(--text-primary)]">
          {renderInline(match[4], depth + 1)}
        </strong>
      );
    } else if (match[5]) {
      nodes.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold text-[var(--text-primary)]">
          {renderInline(match[5], depth + 1)}
        </strong>
      );
    } else if (match[6]) {
      nodes.push(
        <em key={`i-${keyIdx++}`} className="italic text-[var(--text-secondary)]">
          {match[6]}
        </em>
      );
    }
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

export function InlineMarkdown({ text }: { text: string }) {
  return <>{renderInline(text)}</>;
}

function isTableSeparatorLine(trimmed: string): boolean {
  if (!trimmed.includes('|')) return false;
  return /^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?$/.test(trimmed);
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let cur = '';
  for (let idx = 0; idx < trimmed.length; idx += 1) {
    if (trimmed[idx] === '\\' && trimmed[idx + 1] === '|') {
      cur += '|';
      idx += 1;
      continue;
    }
    if (trimmed[idx] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += trimmed[idx];
    }
  }
  cells.push(cur.trim());
  return cells;
}

function parseTableAlignments(sepLine: string): Array<'left' | 'center' | 'right'> {
  return splitTableRow(sepLine).map((cell) => {
    const c = cell.trim();
    const left = c.startsWith(':');
    const right = c.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

export function MarkdownView({
  content,
  proseSize = 'sm',
}: {
  content: string;
  proseSize?: 'sm' | 'md' | 'lg';
}) {
  const bodySizeClass =
    proseSize === 'lg'
      ? 'text-[17px] leading-8'
      : proseSize === 'md'
        ? 'text-[15.5px] leading-7'
        : 'text-[13.5px] leading-6';
  const h1SizeClass =
    proseSize === 'lg'
      ? 'mt-4 mb-3.5 text-2xl font-bold'
      : proseSize === 'md'
        ? 'mt-3 mb-3 text-xl font-bold'
        : 'mt-2 mb-3 text-lg font-semibold';
  const h2SizeClass =
    proseSize === 'lg'
      ? 'mt-7 mb-3 text-xl font-semibold leading-8'
      : proseSize === 'md'
        ? 'mt-6 mb-2.5 text-[17px] font-semibold leading-7'
        : 'mt-5 mb-2.5 text-[15px] font-semibold leading-6';
  const h3SizeClass =
    proseSize === 'lg'
      ? 'mt-5 mb-2 text-[17px] font-semibold'
      : proseSize === 'md'
        ? 'mt-4 mb-2 text-[15.5px] font-semibold'
        : 'mt-4 mb-2 text-sm font-semibold';
  const lines = content.replace(/\r/g, '').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;
  let headingIdx = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Standalone Markdown image ![alt](url)
    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/);
    if (imgMatch) {
      const isLocalAsset = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(imgMatch[2]);
      blocks.push(
        <figure key={`img-${blockKey++}`} className="my-3.5 space-y-1.5">
          <a href={imgMatch[2]} target="_blank" rel="noopener noreferrer" className="block">
            <img
              src={imgMatch[2]}
              alt={imgMatch[1] || '配图'}
              loading={isLocalAsset ? 'eager' : 'lazy'}
              decoding="async"
              className="max-h-[540px] w-auto max-w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] object-contain"
            />
          </a>
          {imgMatch[1] && imgMatch[1] !== '配图' && (
            <figcaption className="text-[11px] text-[var(--text-muted)]">{imgMatch[1]}</figcaption>
          )}
        </figure>
      );
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <div
          key={`cb-${blockKey++}`}
          className="my-3 overflow-x-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]"
        >
          {lang && (
            <div className="border-b border-[var(--border-default)] px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              {lang}
            </div>
          )}
          <pre className="p-3 font-mono text-[12px] leading-5 text-[var(--text-secondary)] whitespace-pre-wrap break-words">
            {codeLines.join('\n')}
          </pre>
        </div>
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push(
        <hr key={`hr-${blockKey++}`} className="my-4 border-[var(--border-default)]" />
      );
      i += 1;
      continue;
    }

    // Headings (H1-H6; also gracefully skip bare "#" prefix mid-stream)
    const hMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const text = hMatch[2].trim();
      const currentHIdx = headingIdx++;
      const cls =
        level === 1
          ? `${h1SizeClass} text-[var(--text-primary)] scroll-mt-6`
          : level === 2
            ? `${h2SizeClass} text-[var(--text-primary)] border-b border-[var(--border-default)] pb-1.5 scroll-mt-6`
            : level === 3
              ? `${h3SizeClass} text-[var(--text-primary)] scroll-mt-6`
              : 'mt-3 mb-1.5 text-[13.5px] font-semibold text-[var(--text-secondary)] scroll-mt-6';
      blocks.push(
        <div key={`h-${blockKey++}`} id={`md-h-${currentHIdx}`} className={cls}>
          {renderInline(text)}
        </div>
      );
      i += 1;
      continue;
    }
    if (/^#{1,6}\s*$/.test(trimmed)) {
      i += 1;
      continue;
    }

    // GFM Markdown table (header row + |---|---| separator + body rows)
    if (
      i + 1 < lines.length &&
      trimmed.includes('|') &&
      isTableSeparatorLine(lines[i + 1].trim())
    ) {
      const headers = splitTableRow(trimmed);
      const alignments = parseTableAlignments(lines[i + 1].trim());
      i += 2;
      const bodyRows: string[][] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        lines[i].trim().includes('|') &&
        !lines[i].trim().startsWith('#') &&
        !lines[i].trim().startsWith('```') &&
        !lines[i].trim().startsWith('>')
      ) {
        const rowCells = splitTableRow(lines[i].trim());
        // Pad or trim to header column count for clean alignment
        const normalized = headers.map((_, colIdx) => rowCells[colIdx] ?? '');
        bodyRows.push(normalized);
        i += 1;
      }
      blocks.push(
        <div
          key={`tbl-${blockKey++}`}
          className="my-3 overflow-x-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]"
        >
          <table className="w-full border-collapse text-[12px] leading-5">
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/75">
                {headers.map((h, colIdx) => {
                  const align = alignments[colIdx] || 'left';
                  const alignCls =
                    align === 'center'
                      ? 'text-center'
                      : align === 'right'
                        ? 'text-right'
                        : 'text-left';
                  return (
                    <th
                      key={colIdx}
                      className={`px-3 py-2 font-semibold text-[var(--text-primary)] whitespace-nowrap ${alignCls}`}
                    >
                      {renderInline(h)}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {bodyRows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className="hover:bg-[var(--bg-subtle)]/35 transition-colors align-top"
                >
                  {row.map((cell, colIdx) => {
                    const align = alignments[colIdx] || 'left';
                    const alignCls =
                      align === 'center'
                        ? 'text-center'
                        : align === 'right'
                          ? 'text-right'
                          : 'text-left';
                    return (
                      <td
                        key={colIdx}
                        className={`px-3 py-2 text-[var(--text-secondary)] break-words ${alignCls}`}
                      >
                        {renderInline(cell)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`q-${blockKey++}`}
          className={`my-3 border-l-2 border-[var(--accent)] bg-[var(--bg-subtle)]/50 px-4 py-2.5 ${bodySizeClass} text-[var(--text-secondary)] rounded-r-md`}
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx}>{renderInline(ql)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // List item (unordered or ordered, preserving indentation visually)
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const items: Array<{ indent: number; marker: string; text: string }> = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        const m = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
        if (m) {
          items.push({
            indent: Math.min(3, Math.floor(m[1].length / 2)),
            marker: m[2],
            text: m[3],
          });
        }
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${blockKey++}`} className={`my-2.5 space-y-1.5 ${bodySizeClass} text-[var(--text-secondary)]`}>
          {items.map((item, idx) => (
            <li
              key={idx}
              style={{ paddingLeft: `${item.indent * 16}px` }}
              className="flex items-start gap-2"
            >
              <span className="mt-0.5 shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                {item.marker === '-' || item.marker === '*' ? '•' : item.marker}
              </span>
              <span className="min-w-0 flex-1 break-words">{renderInline(item.text)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Regular paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^#{1,6}(?:\s|$)/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('>') &&
      !(
        i + 1 < lines.length &&
        lines[i].trim().includes('|') &&
        isTableSeparatorLine(lines[i + 1].trim())
      ) &&
      !/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,})$/.test(lines[i].trim()) &&
      !/^\s*([-*]|\d+\.)\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    // Hard loop-progress invariant: never allow i to stall on any partial/malformed streaming token
    if (paraLines.length === 0) {
      paraLines.push(trimmed);
      i += 1;
    }
    blocks.push(
      <p
        key={`p-${blockKey++}`}
        className={`my-2.5 ${bodySizeClass} text-[var(--text-secondary)] break-words`}
      >
        {renderInline(paraLines.join(' '))}
      </p>
    );
  }

  return <div className="space-y-0.5">{blocks}</div>;
}
