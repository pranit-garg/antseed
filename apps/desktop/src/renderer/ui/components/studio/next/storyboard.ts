/**
 * The storyboard grid and the timeline's small sums (design, cards v04 and v01, 11 Dec 2026).
 * Pure functions: no flags, no React, so the editor, the timeline and the tests share them.
 */
import { clipName, clipPlaySeconds, clipState, shotTitle, type ClipEnd, type StudioTrack } from '../../../../../shared/studio-track.js';
import { formatSeconds, formatUsd, joinFacts } from './format';

export const SHOTS_PER_ROW = 4;
/** Empty frames shown while a plan is written and its shot count is not known. */
export const PLAN_FRAMES = 6;

export type TagState = 'made' | 'making' | 'not-made';

export function tagState(made: boolean, making: boolean): TagState {
  return making ? 'making' : made ? 'made' : 'not-made';
}

export type StoryTag = { name: string; state: TagState; seconds: number; then: ClipEnd | null; stale: boolean };
export type StoryCell = { id: string; index: number; name: string; image: string | null; sceneStart: boolean; tag: StoryTag | null };

/** One cell per shot, in film order: its name, whether a new scene starts on it, and the tag of the clip leaving it. */
export function storyCells(track: StudioTrack, making: ReadonlySet<string> = new Set<string>()): StoryCell[] {
  return track.anchors.map((anchor, index) => {
    const previous = track.anchors[index - 1];
    const clip = index < track.anchors.length - 1 ? anchor.clip : null;
    return {
      id: anchor.id,
      index,
      name: shotTitle(track, anchor.id),
      image: anchor.image,
      sceneStart: previous !== undefined && previous.clip?.then === 'cut',
      tag: clip ? {
        name: clipName(track, anchor.id),
        state: tagState(clip.use !== null, making.has(anchor.id)),
        seconds: clipPlaySeconds(clip),
        then: clip.then,
        stale: clipState(track, index) === 'stale',
      } : null,
    };
  });
}

/** Rows of four (or `perRow`), the last one short. */
export function gridRows<T>(cells: readonly T[], perRow: number = SHOTS_PER_ROW): T[][] {
  const rows: T[][] = [];
  const size = Math.max(1, Math.floor(perRow));
  for (let at = 0; at < cells.length; at += size) rows.push(cells.slice(at, at + size));
  return rows;
}

const STATE_WORDS: Record<TagState, string> = { made: 'made', making: 'being made', 'not-made': 'not made' };

/** "Clip 1→2, 5 s, Cut, not made", with "out of date" and a waiting quote's price when there is one. */
export function tagTitle(tag: StoryTag, price: number | null = null): string {
  return joinFacts([
    tag.name,
    formatSeconds(tag.seconds),
    tag.then === 'cut' ? 'Cut' : tag.then === 'extend' ? 'Extend' : null,
    STATE_WORDS[tag.state],
    tag.stale ? 'out of date' : null,
    price !== null ? `quote waiting ${formatUsd(price)}` : null,
  ]);
}

export function addShotMessage(shots: number): string {
  return `Add a shot after shot ${String(shots)}. Ask me what it shows before you make anything.`;
}

/** The first words of a line, for a short block. */
export function firstWords(text: string, words = 4): string {
  return text.trim().split(/\s+/).filter(Boolean).slice(0, Math.max(1, words)).join(' ');
}

export type StudioMenuItem = { label: string; checked?: boolean; disabled?: boolean; danger?: boolean; onSelect: () => void };

/** A clip's right-click menu: Cut or Extend with words, its takes, and Update when it is out of date. */
export function clipMenuItems(track: StudioTrack, index: number, actions: {
  busy: boolean;
  onThen?: (anchor: string, then: ClipEnd) => void;
  onUse?: (anchor: string, file: string) => void;
  onUpdate?: ((anchors: string[]) => void) | null;
}): StudioMenuItem[] {
  const anchor = track.anchors[index];
  const clip = anchor?.clip;
  const next = track.anchors[index + 1];
  if (!anchor || !clip) return [];
  const items: StudioMenuItem[] = [];
  const { onThen, onUse, onUpdate } = actions;
  if (next && onThen) {
    const fromFrame = clip.end !== null && next.from?.clip !== clip.id;
    items.push({ label: `Cut to shot ${String(index + 2)}`, checked: clip.then === 'cut', disabled: actions.busy, onSelect: () => onThen(anchor.id, 'cut') });
    items.push({ label: fromFrame ? 'Extend from this frame' : `Extend into shot ${String(index + 2)}`, checked: clip.then === 'extend', disabled: actions.busy, onSelect: () => onThen(anchor.id, 'extend') });
  }
  if (onUse && clip.versions.length > 1) {
    clip.versions.forEach((version, number) => {
      items.push({
        label: joinFacts([`Use take ${String(number + 1)}`, version.seconds ? formatSeconds(version.seconds) : null]),
        checked: version.file === clip.use,
        disabled: actions.busy,
        onSelect: () => onUse(anchor.id, version.file),
      });
    });
  }
  if (onUpdate && clipState(track, index) === 'stale') items.push({ label: 'Update clip', onSelect: () => onUpdate([anchor.id]) });
  return items;
}

const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600] as const;

/** Seconds between ruler labels, so they sit at least `minGap` px apart at this zoom. */
export function tickStep(pxPerSecond: number, minGap = 40): number {
  return TICK_STEPS.find((step) => step * pxPerSecond >= minGap) ?? 600;
}

/** The ruler's labels, in seconds; one within 32 px of the label before it is left out. */
export function rulerTicks(length: number, pxPerSecond: number): number[] {
  const step = tickStep(pxPerSecond);
  const ticks: number[] = [];
  let last = -Infinity;
  for (let t = 0; t < length; t += step) {
    if ((t - last) * pxPerSecond < 32) continue;
    ticks.push(t);
    last = t;
  }
  return ticks;
}

/** A trimmed end: steps of 0.1 s, never under 0.1 s and never past the made length. */
export function snapTrim(seconds: number, made: number): number {
  const snapped = Math.round(seconds * 10) / 10;
  return Math.max(0.1, Math.min(made, snapped));
}

export type DockView = 'storyboard' | 'timeline';
type ViewStore = Pick<Storage, 'getItem' | 'setItem'>;
const VIEW_KEY = 'antseed:studioView:';

export function dockStore(): ViewStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The view this film was last left on, or null. */
export function readDockView(store: ViewStore | null, film: string): DockView | null {
  try {
    const value = store?.getItem(`${VIEW_KEY}${film}`);
    return value === 'storyboard' || value === 'timeline' ? value : null;
  } catch {
    return null;
  }
}

export function saveDockView(store: ViewStore | null, film: string, view: DockView): void {
  try {
    store?.setItem(`${VIEW_KEY}${film}`, view);
  } catch {
    // Storage off: the view lasts until the editor closes.
  }
}
