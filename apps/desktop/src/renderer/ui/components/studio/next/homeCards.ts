/**
 * Studio home (card v07, 11 Dec 2026): the words on a film card and the plan request, as pure functions.
 */
import { formatUsd, joinFacts } from './format';

export const UNTITLED_FILM = 'Untitled film';

/** The four ways to start on a first visit. */
export const FILM_STARTS = ['Launch film', 'Explainer', 'Vertical ad', 'Short story'] as const;

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? '' : 's'}`;
}

/** "Edited 2 days ago". Empty when the time is not known. */
export function editedAgo(updatedAt: number, now: number): string {
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return '';
  const seconds = Math.max(0, Math.floor((now - updatedAt) / 1000));
  if (seconds < 60) return 'Edited just now';
  const steps: ReadonlyArray<readonly [number, string]> = [[60, 'minute'], [24, 'hour'], [30, 'day'], [12, 'month']];
  let value = Math.floor(seconds / 60);
  for (const [size, unit] of steps) {
    if (value < size) return `Edited ${plural(value, unit)} ago`;
    value = Math.floor(value / size);
  }
  return `Edited ${plural(value, 'year')} ago`;
}

/** "8 shots, 1 of 7 clips made"; "8 shots, ready to export" once every clip is made. */
export function countsLine(film: { shotCount: number; clipCount?: number; clipsMade?: number }): string {
  if (film.shotCount <= 0) return 'No shots yet';
  const shots = plural(film.shotCount, 'shot');
  const { clipCount, clipsMade } = film;
  if (clipCount === undefined || clipCount <= 0) return shots;
  if (clipsMade === undefined) return joinFacts([shots, plural(clipCount, 'clip')]);
  if (clipsMade >= clipCount) return joinFacts([shots, 'ready to export']);
  return joinFacts([shots, `${String(Math.max(0, clipsMade))} of ${plural(clipCount, 'clip')} made`]);
}

/** "$0.81 spent", or null when the film's spend is not known. */
export function spentText(spentUsd: number | undefined): string | null {
  return spentUsd === undefined || !Number.isFinite(spentUsd) || spentUsd < 0 ? null : `${formatUsd(spentUsd)} spent`;
}

/** Which shot shows while the pointer is at `x` on a thumbnail `width` wide. */
export function shotIndexAt(x: number, width: number, count: number): number {
  if (count <= 1 || !(width > 0) || !Number.isFinite(x)) return 0;
  return Math.min(count - 1, Math.max(0, Math.floor((x / width) * count)));
}

export type PlanBrief = { idea: string; shape?: string; start?: string; kind?: string; nameIt?: boolean };

/** The first message to the film's agent: the idea, then what the user chose, then the ask for a plan. */
export function planRequest(brief: PlanBrief): string {
  return [
    `Here is the idea for this film: ${brief.idea}`,
    ...(brief.start ? [`- Start from: ${brief.start}.`] : []),
    ...(brief.shape ? [`- Frame shape: ${brief.shape}.`] : []),
    ...(brief.kind ? [`- Kind of film: ${brief.kind}.`] : []),
    ...(brief.nameIt ? ['Name the film in the plan.'] : []),
    'Propose the shots as a plan card first, with the prices. Make nothing yet.',
  ].join('\n');
}
