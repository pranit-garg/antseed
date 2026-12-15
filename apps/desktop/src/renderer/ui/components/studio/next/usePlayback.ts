import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject } from 'react';
import { filmSpans, type FilmSpan, type StudioTrack } from '../../../../../shared/studio-track.js';
import { formatClock } from './format';

/**
 * Film playback for the editor (card v01, review items c12 and c13): one clock in seconds of the film, which the
 * preview, the play control and the timeline all read. Over a made clip the clock follows that clip's own
 * player, so picture and sound cannot drift; over a picture standing in for a clip not made yet it follows wall time.
 */

const EDGE = 1e-6;
/** How long the clock must stand still behind a loading clip before the music and voice wait with it. */
const WAIT_MS = 250;

export type LoopRange = { start: number; end: number };

/** Reads the playing clip's own time in seconds: null while it is not ready, Infinity once it has ended. */
export type ClipClock = (anchor: string, seeks: number) => number | null;

export function filmTotal(spans: readonly FilmSpan[]): number {
  return spans.reduce((sum, span) => sum + span.seconds, 0);
}

/** The span on screen at a film time: the last one at or after the end, -1 for a film with nothing to show. */
export function spanAt(spans: readonly FilmSpan[], at: number): number {
  if (spans.length === 0) return -1;
  if (!(at > 0)) return 0;
  const found = spans.findIndex((span) => at >= span.start && at < span.start + span.seconds);
  return found < 0 ? spans.length - 1 : found;
}

/** What drives the clock over a span: the clip's own player, or wall time over a picture. */
export function clockSource(span: FilmSpan): 'clip' | 'wall' {
  return span.kind === 'clip' ? 'clip' : 'wall';
}

export function clampSeek(at: number, total: number): number {
  if (!Number.isFinite(at)) return 0;
  return Math.min(Math.max(0, at), Math.max(0, total));
}

/** One frame of the clock. It never runs past the end of the span it is in, so every cut lands on its frame. */
export function advanceClock(at: number, spans: readonly FilmSpan[], wallSeconds: number, clipSeconds: number | null): { at: number; waiting: boolean } {
  const span = spans[spanAt(spans, at)];
  if (!span) return { at, waiting: false };
  const end = span.start + span.seconds;
  if (clockSource(span) === 'wall') return { at: Math.min(end, at + Math.max(0, wallSeconds)), waiting: false };
  if (clipSeconds === null) return { at, waiting: true };
  return { at: Math.min(end, span.start + Math.max(0, clipSeconds)), waiting: false };
}

/** What a step from `before` to `after` reached: the end of the looped clip, the end of the film, or neither. */
export function playEdge(before: number, after: number, total: number, range: LoopRange | null): 'loop' | 'end' | null {
  if (range && before >= range.start && before < range.end && after >= range.end - EDGE) return 'loop';
  return after >= total - EDGE ? 'end' : null;
}

export function loopRange(spans: readonly FilmSpan[], anchor: string | null): LoopRange | null {
  const span = anchor === null ? undefined : spans.find((entry) => entry.anchor === anchor);
  return span ? { start: span.start, end: span.start + span.seconds } : null;
}

/** A rejected play() is a failure unless it was only cut short by a pause or a new source (AbortError). */
export function playFailed(error: unknown): boolean {
  return !(typeof error === 'object' && error !== null && 'name' in error && (error as { name: unknown }).name === 'AbortError');
}

/** "0:31 of 0:35", for screen readers. */
export function filmTimeLabel(at: number, total: number): string {
  return `${formatClock(Math.min(at, total))} of ${formatClock(total)}`;
}

/** Where a key moves the playhead on the ruler: arrows step 1 s, Home and End jump. Null for any other key. */
export function stepSeek(at: number, key: string, total: number): number | null {
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowDown': return clampSeek(at - 1, total);
    case 'ArrowRight':
    case 'ArrowUp': return clampSeek(at + 1, total);
    case 'Home': return 0;
    case 'End': return Math.max(0, total);
    default: return null;
  }
}

/** The film time under a pointer on the ruler. */
export function rulerSeconds(x: number, left: number, width: number, length: number): number {
  if (!(width > 0)) return 0;
  return clampSeek(((x - left) / width) * length, length);
}

const TEXT_PLACES = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="dialog"]';
const CONTROLS = 'button, a[href], summary, [role="button"], [role="slider"], [role="menuitem"], [role="option"], [role="switch"], [role="tab"]';

/**
 * Whether Space keeps its usual job where the focus is: always in a text field or a dialog, and on a control
 * reached with the keyboard (so Space still presses it). A control that was clicked with the mouse lets Space play.
 */
export function spaceBelongsTo(target: { closest: (selector: string) => unknown; matches: (selector: string) => boolean } | null): boolean {
  if (!target) return false;
  if (target.closest(TEXT_PLACES)) return true;
  if (!target.closest(CONTROLS)) return false;
  try {
    return target.matches(':focus-visible');
  } catch {
    return true;
  }
}

// ---------- the playhead, shared with the timeline ----------

export type SharedPlayback = { at: number; total: number; playing: boolean; seek: (at: number) => void };

let shared: SharedPlayback | null = null;
const watchers = new Set<() => void>();

function publish(next: SharedPlayback | null): void {
  shared = next;
  watchers.forEach((watcher) => watcher());
}

function watch(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => { watchers.delete(watcher); };
}

/** The preview's playhead, for the timeline. Null while no preview shares one. */
export function useSharedPlayback(): SharedPlayback | null {
  return useSyncExternalStore(watch, () => shared, () => shared);
}

// ---------- the hook ----------

export type Playback = {
  spans: FilmSpan[];
  total: number;
  at: number;
  playing: boolean;
  /** The clock is standing still behind a clip that is loading. */
  waiting: boolean;
  /** Counts seeks, so the stage knows when to move its players. */
  seeks: number;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seek: (at: number) => void;
  /** The stage puts the playing clip's clock here. */
  clip: MutableRefObject<ClipClock | null>;
};

export function usePlayback(track: StudioTrack, options: { share?: boolean; loopAnchor?: string | null } = {}): Playback {
  const share = options.share === true;
  const spans = useMemo(() => filmSpans(track, { stills: true }), [track]);
  const total = filmTotal(spans);
  const range = loopRange(spans, options.loopAnchor ?? null);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [seeks, setSeeks] = useState(0);
  const clip = useRef<ClipClock | null>(null);
  const live = useRef({ at: 0, seeks: 0, playing: false, spans, total, range });
  live.current.spans = spans;
  live.current.total = total;
  live.current.range = range;
  live.current.playing = playing;

  const move = useCallback((next: number) => {
    live.current.at = next;
    setAt(next);
  }, []);
  const seek = useCallback((next: number) => {
    move(clampSeek(next, live.current.total));
    live.current.seeks += 1;
    setSeeks(live.current.seeks);
  }, [move]);
  const pause = useCallback(() => setPlaying(false), []);
  const play = useCallback(() => {
    if (live.current.total <= 0) return;
    if (live.current.at >= live.current.total - 0.05) seek(0);
    setPlaying(true);
  }, [seek]);
  const toggle = useCallback(() => {
    if (live.current.playing) pause();
    else play();
  }, [pause, play]);

  // A changed film (an edit, a delivery) stops playback where it is, so the clock never restarts under the sound.
  useEffect(() => {
    setPlaying(false);
    if (live.current.at > total) move(total);
  }, [track]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!playing) {
      setWaiting(false);
      return undefined;
    }
    let last = performance.now();
    let held = 0;
    let frame = requestAnimationFrame(function tick(now: number) {
      const state = live.current;
      const passed = Math.max(0, now - last);
      last = now;
      const span = state.spans[spanAt(state.spans, state.at)];
      const clipSeconds = span && clip.current ? clip.current(span.anchor, state.seeks) : null;
      const step = advanceClock(state.at, state.spans, Math.min(0.25, passed / 1000), clipSeconds);
      held = step.waiting ? held + passed : 0;
      setWaiting(held > WAIT_MS);
      const edge = playEdge(state.at, step.at, state.total, state.range);
      if (edge === 'loop' && state.range) {
        seek(state.range.start);
      } else if (edge === 'end') {
        move(state.total);
        setPlaying(false);
        return;
      } else if (step.at !== state.at) {
        move(step.at);
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, move, seek]);

  useEffect(() => {
    if (share) publish({ at, total, playing, seek });
  }, [share, at, total, playing, seek]);
  useEffect(() => (share ? () => publish(null) : undefined), [share]);

  return { spans, total, at, playing, waiting, seeks, play, pause, toggle, seek, clip };
}
