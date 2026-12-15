import { useSyncExternalStore } from 'react';

/**
 * The newest quote card in the Studio chat that still waits for an answer, shared with the editor so a
 * waiting price can show on its clip in the timeline and storyboard. The chat card publishes it; the
 * editor reads it. Null when no quote waits.
 */
export type PendingQuoteLine = {
  /** The line's name as the agent wrote it, for example "Clip 2→3, take 1". */
  name: string;
  usd: number;
  /** The clip's first shot number (2 for "Clip 2→3"), or null when the name names no clip. */
  clip: number | null;
};

export type PendingQuote = { id: string; lines: PendingQuoteLine[]; totalUsd: number };

let current: PendingQuote | null = null;
const listeners = new Set<() => void>();

/** Reads the clip a quote line is for from its name: "Clip 2→3", "clip 2->3", "Clip 2 to 3". */
export function clipNumberFromName(name: string): number | null {
  const match = /\bclip\s+(\d+)\s*(?:→|->|to)\s*(\d+)/i.exec(name);
  if (!match) return null;
  const from = Number(match[1]);
  const to = Number(match[2]);
  return Number.isInteger(from) && to === from + 1 && from > 0 ? from : null;
}

function same(a: PendingQuote | null, b: PendingQuote | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id && a.totalUsd === b.totalUsd && a.lines.length === b.lines.length
    && a.lines.every((line, i) => line.name === b.lines[i]?.name && line.usd === b.lines[i]?.usd);
}

export function setPendingQuote(next: PendingQuote | null): void {
  if (same(current, next)) return;
  current = next;
  for (const listener of listeners) listener();
}

export function getPendingQuote(): PendingQuote | null {
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePendingQuote(): PendingQuote | null {
  return useSyncExternalStore(subscribe, getPendingQuote, getPendingQuote);
}

/** The waiting price for one clip (by its first shot number), summed over the quote's lines for it. */
export function pendingPriceForClip(quote: PendingQuote | null, clip: number): number | null {
  if (!quote) return null;
  const lines = quote.lines.filter((line) => line.clip === clip);
  if (lines.length === 0) return null;
  return Math.round(lines.reduce((sum, line) => sum + line.usd, 0) * 100) / 100;
}
