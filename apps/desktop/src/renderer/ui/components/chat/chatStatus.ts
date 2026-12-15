/**
 * The ant's status line in Studio's chat (11 Dec design): which words show at which second.
 * Pure, so it can be tested without a clock.
 */

/** The real step shows alone for this long before an ant line may take a turn. */
export const FUN_AFTER_MS = 20_000;
/** After that, an ant line and the real step take turns, this long each. */
export const FUN_EVERY_MS = 8_000;
/** Longest line the strip is written for. */
export const STATUS_LINE_MAX = 38;

export const STEP_FALLBACK = 'Working on it';

/** $1,468.78; under a cent reads "under $0.01". */
export function formatStatusUsd(amount: number): string {
  if (amount > 0 && amount < 0.01) return 'under $0.01';
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Elapsed time as 0:08, 1:05. */
export function formatStatusTimer(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** The real step: a waiting approval first, then the phase the chat reports, then a plain fallback. */
export function statusStep({ phase, waitingOnYou, amountUsd }: {
  phase: string | null | undefined;
  waitingOnYou: boolean;
  /** The price the user is asked to approve, when the caller knows it. */
  amountUsd: number | null;
}): string {
  if (waitingOnYou) {
    return amountUsd !== null && Number.isFinite(amountUsd) && amountUsd >= 0
      ? `Waiting for your yes on ${formatStatusUsd(amountUsd)}`
      : 'Waiting for your yes';
  }
  const cleaned = (phase ?? '').trim().replace(/[.…\s]+$/u, '');
  return cleaned || STEP_FALLBACK;
}

/**
 * What the strip shows: the real step for the first 20 s on that step, then an ant line and the step
 * in turns of 8 s. While the run waits on the user there is no ant line and no timer.
 */
export function statusLine({ step, stepElapsedMs, elapsedMs, waitingOnYou, phrases }: {
  step: string;
  /** Time on this step. */
  stepElapsedMs: number;
  /** Time since the request started; the timer shows it. */
  elapsedMs: number;
  waitingOnYou: boolean;
  phrases: readonly string[];
}): { text: string; fun: boolean; timer: string } {
  if (waitingOnYou) return { text: step, fun: false, timer: '' };
  let text = step;
  let fun = false;
  if (phrases.length > 0 && stepElapsedMs >= FUN_AFTER_MS) {
    const slot = Math.floor((stepElapsedMs - FUN_AFTER_MS) / FUN_EVERY_MS);
    if (slot % 2 === 0) {
      const phrase = phrases[(slot / 2) % phrases.length];
      if (phrase) {
        text = phrase;
        fun = true;
      }
    }
  }
  return { text, fun, timer: formatStatusTimer(elapsedMs) };
}
