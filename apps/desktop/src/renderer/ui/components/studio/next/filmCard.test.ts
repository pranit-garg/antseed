import { describe, expect, it } from 'vitest';
import { clipsMadeLabel, filmChips, filmCounts, filmSeconds, filmSlots, lowestCost, missingEstimate, quoteButtonLabel, quoteRequest, slotsSeconds } from './filmCard';

type Clip = { use: string | null; plannedSeconds: number; real?: number };

const play = (clip: Clip): number => clip.real ?? clip.plannedSeconds;

const anchors: Array<{ id: string; clip: Clip | null }> = [
  { id: 'a', clip: { use: null, plannedSeconds: 5 } },
  { id: 'b', clip: { use: 'clips/b.mp4', plannedSeconds: 5, real: 4 } },
  { id: 'c', clip: { use: null, plannedSeconds: 8 } },
  { id: 'd', clip: { use: null, plannedSeconds: 5 } },
];

describe('filmSlots', () => {
  it('lists every clip between two shots with its start and length', () => {
    expect(filmSlots(anchors, play)).toEqual([
      { anchor: 'a', index: 0, start: 0, seconds: 5, made: false },
      { anchor: 'b', index: 1, start: 5, seconds: 4, made: true },
      { anchor: 'c', index: 2, start: 9, seconds: 8, made: false },
    ]);
  });

  it('skips shots with no clip and gives an empty film no slots', () => {
    expect(filmSlots([{ id: 'a', clip: null }, { id: 'b', clip: null }], play)).toEqual([]);
    expect(filmSlots([], play)).toEqual([]);
  });
});

describe('film length and counts', () => {
  const slots = filmSlots(anchors, play);

  it('adds made clips at their real length and the rest as planned', () => {
    expect(slotsSeconds(slots)).toBe(17);
  });

  it('reads the same length from a track', () => {
    const track = { anchors: [{ id: 'a', clip: { use: null, plannedSeconds: 5 } }, { id: 'b', clip: { use: null, plannedSeconds: 5 } }, { id: 'c', clip: null }] };
    expect(filmSeconds(track as unknown as Parameters<typeof filmSeconds>[0])).toBe(10);
  });

  it('counts made and missing clips', () => {
    expect(filmCounts(slots)).toEqual({ total: 3, made: 1, missing: 2 });
    expect(clipsMadeLabel(filmCounts(slots), 4)).toBe('1 of 3 clips made');
    expect(clipsMadeLabel({ total: 1, made: 0, missing: 1 }, 2)).toBe('0 of 1 clip made');
    expect(clipsMadeLabel({ total: 0, made: 0, missing: 0 }, 1)).toBe('1 shot');
  });
});

describe('estimate for the missing clips', () => {
  const slots = filmSlots(anchors, play);

  it('sums each missing clip at its own length, to cents', () => {
    expect(missingEstimate(slots, (seconds) => seconds * 0.1)).toBe(1.3);
  });

  it('shows no figure when a clip has no live price or nothing is missing', () => {
    expect(missingEstimate(slots, (seconds) => (seconds === 8 ? null : 1))).toBeNull();
    expect(missingEstimate(slots.filter((slot) => slot.made), () => 1)).toBeNull();
  });

  it('picks the lowest known price', () => {
    expect(lowestCost([null, 0.98, 0.9])).toBe(0.9);
    expect(lowestCost([null, null])).toBeNull();
  });
});

describe('words', () => {
  it('labels the button', () => {
    expect(quoteButtonLabel(6)).toBe('Quote 6 missing clips');
    expect(quoteButtonLabel(1)).toBe('Quote 1 missing clip');
  });

  it('asks for one quote card with a line per clip', () => {
    const text = quoteRequest(['Clip 1→2', 'Clip 2→3']);
    expect(text).toContain('the 2 missing clips');
    expect(text).toContain('one studio-quote card');
    expect(text).toContain('Clip 1→2, Clip 2→3');
    expect(text).toContain('one Approve');
    expect(text).not.toContain('·');
  });

  it('offers next steps in order', () => {
    expect(filmChips({ missing: ['Clip 1→2', 'Clip 2→3'], hasTitle: false, hasShots: true }).map((chip) => chip.label)).toEqual(['Quote the 2 missing clips', 'Add a title', 'Export a 9:16 cut']);
    expect(filmChips({ missing: [], hasTitle: true, hasShots: true }).map((chip) => chip.label)).toEqual(['Export a 9:16 cut']);
    expect(filmChips({ missing: [], hasTitle: false, hasShots: false })).toEqual([]);
  });
});
