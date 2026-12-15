/**
 * Studio's one way to write money, lengths, film times and joined facts (design system, card v10, 11 Dec 2026).
 * Pure functions: no flags, no React, so any Studio file can import them.
 */

/** "$1,468.78": dollar sign, comma groups, two decimals. Under a cent reads "under $0.01". */
export function formatUsd(n: number): string {
  if (n === 0) return '$0.00';
  if (n > 0 && n < 0.01) return 'under $0.01';
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** A film time as m:ss, rounded down to the second: "0:35", "2:05". */
export function formatClock(seconds: number): string {
  const whole = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, '0')}`;
}

/**
 * A length: number, space, unit ("5 s", "4.6 s"), to one decimal at most and with no trailing ".0".
 * From a minute up it reads as a film time ("1:15").
 */
export function formatSeconds(seconds: number): string {
  const value = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 10) / 10 : 0;
  return value < 60 ? `${String(value)} s` : formatClock(value);
}

/** Related facts in one phrase, joined with commas and never a middle dot: "8 shots, 2 days ago". */
export function joinFacts(parts: ReadonlyArray<string | null | undefined | false>): string {
  return parts.filter((part): part is string => typeof part === 'string' && part !== '').join(', ');
}
