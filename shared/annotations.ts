import type { ExpertHighlightColor } from './types.js';

export function normalizeHighlightColor(raw: unknown): ExpertHighlightColor {
  if (raw === 'yellow' || raw === 'green' || raw === 'blue' || raw === 'pink') {
    return raw;
  }
  return 'yellow';
}

/**
 * Locate a highlight quote span inside flattened article text.
 * Uses contextPrefix/contextSuffix scoring when a quote appears multiple times,
 * and falls back to whitespace-collapsed matching if line breaks differ.
 */
export function findQuoteMatchSpan(
  fullText: string,
  rawQuote: string,
  contextPrefix = '',
  contextSuffix = ''
): { start: number; end: number } | null {
  const quote = rawQuote.trim();
  if (!quote || !fullText) return null;

  const exactMatches: number[] = [];
  let cursor = 0;
  while (cursor <= fullText.length) {
    const idx = fullText.indexOf(quote, cursor);
    if (idx === -1) break;
    exactMatches.push(idx);
    cursor = idx + Math.max(1, quote.length);
  }

  if (exactMatches.length === 1) {
    return { start: exactMatches[0], end: exactMatches[0] + quote.length };
  }

  if (exactMatches.length > 1) {
    const normPref = contextPrefix.replace(/\s+/g, ' ').trim();
    const normSuff = contextSuffix.replace(/\s+/g, ' ').trim();
    let bestIdx = exactMatches[0];
    let bestScore = -1;
    for (const idx of exactMatches) {
      let score = 0;
      if (normPref) {
        const before = fullText
          .slice(Math.max(0, idx - normPref.length - 16), idx)
          .replace(/\s+/g, ' ')
          .trim();
        if (before.endsWith(normPref)) score += normPref.length * 2;
        else if (before.includes(normPref.slice(-10))) score += 6;
      }
      if (normSuff) {
        const after = fullText
          .slice(idx + quote.length, idx + quote.length + normSuff.length + 16)
          .replace(/\s+/g, ' ')
          .trim();
        if (after.startsWith(normSuff)) score += normSuff.length * 2;
        else if (after.includes(normSuff.slice(0, 10))) score += 6;
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    }
    return { start: bestIdx, end: bestIdx + quote.length };
  }

  // Fallback: whitespace-insensitive matching mapped back to original indices
  const normChars: string[] = [];
  const origIdxMap: number[] = [];
  let prevSpace = false;
  for (let i = 0; i < fullText.length; i += 1) {
    const ch = fullText[i];
    if (/\s/.test(ch)) {
      if (!prevSpace && normChars.length > 0) {
        normChars.push(' ');
        origIdxMap.push(i);
        prevSpace = true;
      }
    } else {
      normChars.push(ch);
      origIdxMap.push(i);
      prevSpace = false;
    }
  }
  const normFull = normChars.join('');
  const normQuote = quote.replace(/\s+/g, ' ').trim();
  const nIdx = normFull.indexOf(normQuote);
  if (nIdx === -1) return null;
  const start = origIdxMap[nIdx];
  const endPos = nIdx + normQuote.length - 1;
  const end = (origIdxMap[endPos] ?? start) + 1;
  return { start, end };
}
