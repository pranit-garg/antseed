import { describe, expect, it } from 'vitest';
import { emptyStudioTrack, type StudioTrack, type TrackAnchor, type TrackClip } from '../../../../../shared/studio-track.js';
import { addShotMessage, clipMenuItems, firstWords, gridRows, readDockView, rulerTicks, saveDockView, snapTrim, storyCells, tagState, tagTitle, tickStep } from './storyboard';

function clip(id: string, over: Partial<TrackClip> = {}): TrackClip {
  return { id, plannedSeconds: 5, prompt: '', then: null, use: null, end: null, endFrame: null, versions: [], requestedAt: null, requested: null, ...over };
}

function shot(id: string, title: string, leaving: TrackClip | null): TrackAnchor {
  return { id, image: null, earlier: [], from: null, title, prompt: '', requestedAt: null, clip: leaving };
}

function film(): StudioTrack {
  const made = clip('c2', { then: 'extend', use: 'clips/2.mp4', versions: [{ file: 'clips/2.mp4', from: null, to: null, seconds: 4.6, label: '', addedAt: 0 }] });
  return { ...emptyStudioTrack(), anchors: [shot('a1', 'Rooftop', clip('c1', { then: 'cut' })), shot('a2', 'Dragon', made), shot('a3', '', null)] };
}

describe('storyboard grid', () => {
  it('names shots, marks scene starts and gives each clip a tag', () => {
    const cells = storyCells(film());
    expect(cells.map((cell) => cell.name)).toEqual(['1. Rooftop', '2. Dragon', '3.']);
    expect(cells.map((cell) => cell.sceneStart)).toEqual([false, true, false]);
    expect(cells[0]?.tag).toMatchObject({ state: 'not-made', seconds: 5, then: 'cut', stale: false });
    expect(cells[1]?.tag).toMatchObject({ state: 'made', seconds: 4.6, then: 'extend' });
    expect(cells[2]?.tag).toBeNull();
  });

  it('shows a clip being made as making', () => {
    expect(storyCells(film(), new Set(['a1']))[0]?.tag?.state).toBe('making');
    expect(tagState(true, true)).toBe('making');
    expect(tagState(true, false)).toBe('made');
    expect(tagState(false, false)).toBe('not-made');
  });

  it('writes the tag tooltip', () => {
    const cells = storyCells(film());
    const first = cells[0]?.tag;
    const second = cells[1]?.tag;
    if (!first || !second) throw new Error('tags missing');
    expect(tagTitle(first)).toBe('Clip 1→2, 5 s, Cut, not made');
    expect(tagTitle(second)).toBe('Clip 2→3, 4.6 s, Extend, made');
    expect(tagTitle(first, 0.9)).toBe('Clip 1→2, 5 s, Cut, not made, quote waiting $0.90');
  });

  it('wraps at four', () => {
    expect(gridRows([1, 2, 3, 4, 5, 6, 7, 8, 9]).map((row) => row.length)).toEqual([4, 4, 1]);
    expect(gridRows([])).toEqual([]);
  });

  it('asks for a shot after the last one', () => {
    expect(addShotMessage(8)).toBe('Add a shot after shot 8. Ask me what it shows before you make anything.');
  });

  it('builds the clip menu with words', () => {
    const calls: string[] = [];
    const items = clipMenuItems(film(), 0, { busy: false, onThen: (anchor, then) => calls.push(`${anchor}:${then}`) });
    expect(items.map((item) => item.label)).toEqual(['Cut to shot 2', 'Extend into shot 2']);
    expect(items.map((item) => item.checked)).toEqual([true, false]);
    items[1]?.onSelect();
    expect(calls).toEqual(['a1:extend']);
    expect(clipMenuItems(film(), 2, { busy: false })).toEqual([]);
  });
});

describe('timeline sums', () => {
  it('picks a tick step for the zoom', () => {
    expect(tickStep(13.3)).toBe(5);
    expect(tickStep(100)).toBe(1);
    expect(tickStep(0.01)).toBe(600);
    expect(rulerTicks(35, 13.3)).toEqual([0, 5, 10, 15, 20, 25, 30]);
  });

  it('snaps a trim to 0.1 s inside the made length', () => {
    expect(snapTrim(4.23, 5)).toBe(4.2);
    expect(snapTrim(9, 5)).toBe(5);
    expect(snapTrim(0, 5)).toBe(0.1);
  });

  it('takes the first words', () => {
    expect(firstWords('  Introducing Antseed Studio today now ', 3)).toBe('Introducing Antseed Studio');
  });

  it('remembers the view per film', () => {
    const map = new Map<string, string>();
    const store = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); } };
    expect(readDockView(store, 'film-1')).toBeNull();
    saveDockView(store, 'film-1', 'timeline');
    expect(readDockView(store, 'film-1')).toBe('timeline');
    expect(readDockView(store, 'film-2')).toBeNull();
    expect(readDockView(null, 'film-1')).toBeNull();
  });
});
