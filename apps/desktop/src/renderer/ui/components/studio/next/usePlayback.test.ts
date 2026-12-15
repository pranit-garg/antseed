import { describe, expect, it } from 'vitest';
import type { FilmSpan } from '../../../../../shared/studio-track.js';
import { advanceClock, clampSeek, clockSource, filmTimeLabel, filmTotal, loopRange, playEdge, playFailed, rulerSeconds, spaceBelongsTo, spanAt, stepSeek } from './usePlayback';

const still: FilmSpan = { anchor: 'a1', index: 0, start: 0, seconds: 5, kind: 'still' };
const made: FilmSpan = { anchor: 'a2', index: 1, start: 5, seconds: 4, kind: 'clip' };
const spans: FilmSpan[] = [still, made];

describe('film spans', () => {
  it('adds up the film', () => {
    expect(filmTotal(spans)).toBe(9);
    expect(filmTotal([])).toBe(0);
  });

  it('finds the span at a time', () => {
    expect(spanAt(spans, 0)).toBe(0);
    expect(spanAt(spans, 4.99)).toBe(0);
    expect(spanAt(spans, 5)).toBe(1);
    expect(spanAt(spans, 9)).toBe(1);
    expect(spanAt(spans, -2)).toBe(0);
    expect(spanAt([], 3)).toBe(-1);
  });

  it('takes the clock from the clip, and from wall time over a picture', () => {
    expect(clockSource(made)).toBe('clip');
    expect(clockSource(still)).toBe('wall');
  });

  it('gives the loop range of a clip', () => {
    expect(loopRange(spans, 'a2')).toEqual({ start: 5, end: 9 });
    expect(loopRange(spans, 'a9')).toBeNull();
    expect(loopRange(spans, null)).toBeNull();
  });
});

describe('the clock', () => {
  it('follows wall time over a picture and stops at its end', () => {
    expect(advanceClock(1, spans, 0.5, null)).toEqual({ at: 1.5, waiting: false });
    expect(advanceClock(4.9, spans, 0.5, null)).toEqual({ at: 5, waiting: false });
  });

  it('follows the clip over a clip, and waits while it loads', () => {
    expect(advanceClock(5, spans, 0.5, 1.5)).toEqual({ at: 6.5, waiting: false });
    expect(advanceClock(6, spans, 0.5, null)).toEqual({ at: 6, waiting: true });
    expect(advanceClock(6, spans, 0.5, Infinity)).toEqual({ at: 9, waiting: false });
  });

  it('stays put in a film with nothing to show', () => {
    expect(advanceClock(0, [], 1, null)).toEqual({ at: 0, waiting: false });
  });

  it('knows the end of the film and of a looped clip', () => {
    expect(playEdge(8.9, 9, 9, null)).toBe('end');
    expect(playEdge(3, 3.1, 9, null)).toBeNull();
    expect(playEdge(4.9, 5, 9, { start: 0, end: 5 })).toBe('loop');
    expect(playEdge(8.9, 9, 9, { start: 0, end: 5 })).toBe('end');
  });
});

describe('seeking', () => {
  it('keeps a seek inside the film', () => {
    expect(clampSeek(-1, 35)).toBe(0);
    expect(clampSeek(40, 35)).toBe(35);
    expect(clampSeek(Number.NaN, 35)).toBe(0);
    expect(clampSeek(7.5, 35)).toBe(7.5);
  });

  it('steps 1 s with the arrows', () => {
    expect(stepSeek(7, 'ArrowRight', 35)).toBe(8);
    expect(stepSeek(0.4, 'ArrowLeft', 35)).toBe(0);
    expect(stepSeek(34.5, 'ArrowRight', 35)).toBe(35);
    expect(stepSeek(7, 'Home', 35)).toBe(0);
    expect(stepSeek(7, 'End', 35)).toBe(35);
    expect(stepSeek(7, 'a', 35)).toBeNull();
  });

  it('maps a pointer on the ruler to film time', () => {
    expect(rulerSeconds(150, 100, 200, 40)).toBe(10);
    expect(rulerSeconds(50, 100, 200, 40)).toBe(0);
    expect(rulerSeconds(400, 100, 200, 40)).toBe(40);
    expect(rulerSeconds(150, 100, 0, 40)).toBe(0);
  });

  it('writes the film time for screen readers', () => {
    expect(filmTimeLabel(31.4, 35)).toBe('0:31 of 0:35');
    expect(filmTimeLabel(80, 65)).toBe('1:05 of 1:05');
  });
});

describe('play failures', () => {
  it('does not count a play cut short by a pause', () => {
    expect(playFailed({ name: 'AbortError' })).toBe(false);
    expect(playFailed({ name: 'NotSupportedError' })).toBe(true);
    expect(playFailed(new Error('no file'))).toBe(true);
    expect(playFailed(null)).toBe(true);
  });
});

describe('the Space key', () => {
  const target = (inside: string[], focusVisible: boolean) => ({
    closest: (selector: string) => (inside.some((word) => selector.includes(word)) ? {} : null),
    matches: () => focusVisible,
  });

  it('stays with a text field', () => {
    expect(spaceBelongsTo(target(['textarea'], false))).toBe(true);
    expect(spaceBelongsTo(target(['[role="textbox"]'], false))).toBe(true);
  });

  it('stays with a control reached by keyboard, and plays after a click', () => {
    expect(spaceBelongsTo(target(['button'], true))).toBe(true);
    expect(spaceBelongsTo(target(['button'], false))).toBe(false);
  });

  it('plays anywhere else', () => {
    expect(spaceBelongsTo(target([], false))).toBe(false);
    expect(spaceBelongsTo(null)).toBe(false);
  });
});
