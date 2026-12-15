import { clipPlaySeconds, type StudioTrack } from '../../../../../shared/studio-track.js';
import type { StudioChatChip } from './chatChips';

/**
 * The film card's numbers (design review d06, 11 Dec 2026): the film's one length, how many clips are made,
 * which are missing and what quoting them would come to. Pure functions, no flags and no React.
 */

type SlotClip = { use: string | null; plannedSeconds: number };
type SlotAnchor<C extends SlotClip> = { id: string; clip?: C | null };
type TrackClip = NonNullable<StudioTrack['anchors'][number]['clip']>;

/** One clip's place in the film: where it starts and how long it runs (its real length once made, the planned one before). */
export type FilmSlot = { anchor: string; index: number; start: number; seconds: number; made: boolean };

/** Every clip between two shots, in film order. The last shot has no clip after it. */
export function filmSlots<C extends SlotClip>(anchors: ReadonlyArray<SlotAnchor<C>>, playSeconds: (clip: C) => number): FilmSlot[] {
  const slots: FilmSlot[] = [];
  let start = 0;
  anchors.forEach((anchor, index) => {
    const clip = anchor.clip;
    if (!clip || index === anchors.length - 1) return;
    const made = clip.use !== null;
    const seconds = made ? playSeconds(clip) : clip.plannedSeconds;
    slots.push({ anchor: anchor.id, index, start, seconds, made });
    start += seconds;
  });
  return slots;
}

/** The slots of a real track. */
export function trackSlots(track: Pick<StudioTrack, 'anchors'>): FilmSlot[] {
  return filmSlots<TrackClip>(track.anchors, clipPlaySeconds);
}

/** The length of the film these slots make, in seconds. */
export function slotsSeconds(slots: readonly FilmSlot[]): number {
  return slots.reduce((sum, slot) => sum + slot.seconds, 0);
}

/** The film's one length: the film card, the ruler and the player all read this, so they never disagree. */
export function filmSeconds(track: Pick<StudioTrack, 'anchors'>): number {
  return slotsSeconds(trackSlots(track));
}

export type FilmCounts = { total: number; made: number; missing: number };

export function filmCounts(slots: readonly FilmSlot[]): FilmCounts {
  const made = slots.filter((slot) => slot.made).length;
  return { total: slots.length, made, missing: slots.length - made };
}

/** "1 of 7 clips made"; a film with no clip yet says how many shots it has. */
export function clipsMadeLabel(counts: FilmCounts, shots: number): string {
  if (counts.total === 0) return shots === 1 ? '1 shot' : `${String(shots)} shots`;
  return `${String(counts.made)} of ${String(counts.total)} ${counts.total === 1 ? 'clip' : 'clips'} made`;
}

/** The lowest of several live prices, or null when none is known. */
export function lowestCost(costs: ReadonlyArray<number | null>): number | null {
  let lowest: number | null = null;
  for (const cost of costs) {
    if (cost !== null && (lowest === null || cost < lowest)) lowest = cost;
  }
  return lowest;
}

/**
 * What the missing clips come to, each priced at its own length. Null when nothing is missing or when any
 * missing clip has no live price: the card then shows no figure rather than a part of one.
 */
export function missingEstimate(slots: readonly FilmSlot[], costOf: (seconds: number) => number | null): number | null {
  const missing = slots.filter((slot) => !slot.made);
  if (missing.length === 0) return null;
  let sum = 0;
  for (const slot of missing) {
    const cost = costOf(slot.seconds);
    if (cost === null) return null;
    sum += cost;
  }
  return Math.round(sum * 100) / 100;
}

/** The film card's one button. */
export function quoteButtonLabel(missing: number): string {
  return missing === 1 ? 'Quote 1 missing clip' : `Quote ${String(missing)} missing clips`;
}

/** The one request that asks the agent for one quote card covering every missing clip. */
export function quoteRequest(names: readonly string[]): string {
  const what = names.length === 1 ? 'the missing clip of this film' : `the ${String(names.length)} missing clips of this film`;
  return `Quote ${what} in one studio-quote card: one line per clip (${names.join(', ')}), a Total row and one Approve. Make nothing until I approve. If the total is over the $5 limit of Bypass permissions, ask me even when Bypass is on.`;
}

/** The next steps the chat offers for the open film, most useful first. Never a price. */
export function filmChips({ missing, hasTitle, hasShots }: { missing: readonly string[]; hasTitle: boolean; hasShots: boolean }): StudioChatChip[] {
  if (!hasShots) return [];
  const chips: StudioChatChip[] = [];
  if (missing.length > 0) {
    chips.push({ label: missing.length === 1 ? 'Quote the missing clip' : `Quote the ${String(missing.length)} missing clips`, text: quoteRequest(missing) });
  }
  if (!hasTitle) chips.push({ label: 'Add a title', text: 'Add a title at the start of this film. Suggest three short ones first.' });
  chips.push({ label: 'Export a 9:16 cut', text: 'Export a 9:16 cut of this film.' });
  return chips;
}
