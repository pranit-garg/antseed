/**
 * Pure rules for the clip stage and the clip card (cards v01 and v02, 11 Dec): the making steps and their words,
 * the timer, when a clip counts as taking longer than usual, and the words on the price button.
 */

export type MakingStep = 'carrying' | 'competing' | 'picked' | 'returning';

const STEPS: readonly MakingStep[] = ['carrying', 'competing', 'picked', 'returning'];

/** The step a job reports, or null when it reports none this app knows. */
export function makingStep(value: unknown): MakingStep | null {
  return STEPS.find((step) => step === value) ?? null;
}

function lowerFirst(words: string): string {
  return words.charAt(0).toLowerCase() + words.slice(1);
}

/** The line under the stage while a clip is made. With no known step it only says what is being made. */
export function makingStatus(step: MakingStep | null, clip: string, long = false): string {
  if (long) return 'This clip is taking longer than usual';
  switch (step) {
    case 'carrying': return 'Carrying your request to the network';
    case 'competing': return 'Providers are competing for this clip';
    case 'picked': return `A provider picked it up. Making ${lowerFirst(clip)}`;
    case 'returning': return 'Carrying the clip back';
    default: return `Making ${lowerFirst(clip)}`;
  }
}

/** Past the usual time by half again, and by at least this many seconds, a clip is taking longer than usual. */
export const LONGER_MIN_SECONDS = 30;
export const LONGER_SHARE = 0.5;

export function takingLonger(elapsedSeconds: number, typicalSeconds: number): boolean {
  if (!Number.isFinite(elapsedSeconds) || !Number.isFinite(typicalSeconds)) return false;
  return elapsedSeconds > typicalSeconds + Math.max(LONGER_MIN_SECONDS, typicalSeconds * LONGER_SHARE);
}

/** The timer: "0:42", "12:05". */
export function formatElapsed(seconds: number): string {
  const whole = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, '0')}`;
}

/** The words on the clip card's dark button. `about`: the price is an estimate until the quote lands. */
export function makeButtonWords(state: { bypass: boolean; made: boolean; takes: number; change: boolean }): { label: string; about: boolean } {
  if (state.change) return { label: 'Change this take', about: false };
  if (state.takes > 1) return state.bypass ? { label: `Make ${String(state.takes)} takes`, about: false } : { label: `Get quote for ${String(state.takes)} takes`, about: true };
  if (state.made) return { label: 'Make another take', about: false };
  return state.bypass ? { label: 'Make clip', about: false } : { label: 'Get quote', about: true };
}

/** 13 Dec design: a clip with a next shot and no choice yet counts as a Cut (as in the mock-up) until Extend is picked. */
export function chosenThen(then: 'cut' | 'extend' | null, hasNext: boolean): 'cut' | 'extend' | null {
  return then ?? (hasNext ? 'cut' : null);
}

/** What the end slot of a clip that lands on nothing says, one entry per line. */
export function endSlotLines(then: 'cut' | 'extend' | null, nextShot: number | null): string[] {
  if (nextShot === null) return ['Ends freely'];
  if (then === 'cut') return ['Ends freely,', `then cuts to shot ${String(nextShot)}`];
  return ['Choose Cut or Extend below'];
}

/** The line under a clip that is not made. */
export function notMadeLine(clip: string, composer: boolean): string {
  return composer ? `${clip} is not made yet. Describe it below or ask in chat.` : `${clip} is not made yet. Ask for it in chat.`;
}

/** The yes the chat's quote card sends, so the clip card's Approve is the same approval. */
export function approveWords(totalUsd: number, id: string): string {
  return `Yes, make it for $${totalUsd.toFixed(2)}${id ? ` (quote ${id})` : ''}.`;
}

/** The size of one frame on the stage: 208 px wide for a wide film, 160 px tall for a tall one. */
export function stageFrameSize(ratio: number): { width: number; height: number } {
  if (!Number.isFinite(ratio) || ratio <= 0) return { width: 208, height: 117 };
  return ratio >= 1 ? { width: 208, height: Math.round(208 / ratio) } : { width: Math.round(160 * ratio), height: 160 };
}

/** Where the connector's dots sit, in px from its left edge: one every 8 px. */
export const CONNECTOR_DOTS: readonly number[] = [7, 15, 23, 31, 39, 47, 55, 63, 71, 79, 87];

/** The stage keeps the player's box. */
export const STAGE_WIDTH = 'min(100%, calc(max(220px, 100vh - var(--preview-reserve, 400px)) * var(--ar, 1.7778)))';
