import { describe, expect, it } from 'vitest';
import { emptyStudioTrack, type StudioLibraryItem, type StudioTrack, type TrackAnchor, type TrackClip } from '../../../../../shared/studio-track.js';
import { draftCounts, draftTitle, exportButtonLabel, exportTitle, groupLibrary, libraryMade, musicNames, speechSeconds, voicePriceWords } from './library';

function clip(id: string, use: string | null, files: string[]): TrackClip {
  return {
    id, plannedSeconds: 5, prompt: '', then: 'cut', use, end: null, endFrame: null,
    versions: files.map((file, index) => ({ file, from: null, to: null, seconds: 5, label: '', addedAt: index + 1 })),
    requestedAt: null, requested: null,
  };
}

function anchor(id: string, image: string | null, earlier: string[] = [], leaving: TrackClip | null = null): TrackAnchor {
  return { id, image, earlier, from: null, title: '', prompt: '', requestedAt: null, clip: leaving };
}

function item(file: string, status: StudioLibraryItem['status']): StudioLibraryItem {
  return { file, kind: file.endsWith('.mp4') ? 'video' : 'image', label: file, version: 1, status };
}

function film(): StudioTrack {
  return {
    ...emptyStudioTrack(),
    anchors: [
      anchor('a1', 's1.png', [], clip('c1', null, [])),
      anchor('a2', 's2b.png', ['s2a.png'], clip('c2', 'c.mp4', ['c.mp4'])),
      anchor('a3', 's3.png'),
    ],
    exports: ['out.mp4'],
    delivered: [{ key: 'k', at: 100, seconds: 5, delivery: { kind: 'clip', clip: 'c2', file: 'c.mp4', usd: 0.8, model: 'm' } }],
  };
}

const ITEMS = [item('s1.png', 'in-use'), item('s2a.png', 'earlier'), item('s2b.png', 'in-use'), item('s3.png', 'in-use'), item('c.mp4', 'in-use'), item('out.mp4', 'export'), item('extra.png', 'unused')];

describe('groupLibrary', () => {
  it('groups versions under their shot, the one in use first', () => {
    const groups = groupLibrary(ITEMS, film(), 'all');
    expect(groups.map((group) => group.name)).toEqual(['Shot 1', 'Shot 2', 'Shot 3', 'Clip 2→3', 'Other files']);
    const shot2 = groups[1];
    expect(shot2?.count).toBe('2 versions');
    expect(shot2?.tiles.map((tile) => tile.caption)).toEqual(['Version 2', 'Version 1']);
    expect(shot2?.tiles.map((tile) => tile.inUse)).toEqual([true, false]);
    expect(shot2?.target).toEqual({ anchor: 'a2', clip: false });
  });

  it('shows takes with their length and keeps exports out of All', () => {
    const groups = groupLibrary(ITEMS, film(), 'all');
    const takes = groups[3];
    expect(takes?.count).toBe('1 take');
    expect(takes?.tiles[0]).toMatchObject({ caption: 'Take 1', inUse: true, seconds: 5, kind: 'video' });
    expect(groups.flatMap((group) => group.tiles.map((tile) => tile.file))).not.toContain('out.mp4');
  });

  it('filters pictures, clips and exports', () => {
    expect(groupLibrary(ITEMS, film(), 'pictures').map((group) => group.name)).toEqual(['Shot 1', 'Shot 2', 'Shot 3', 'Other files']);
    expect(groupLibrary(ITEMS, film(), 'clips').map((group) => group.name)).toEqual(['Clip 2→3']);
    const exportsOnly = groupLibrary(ITEMS, film(), 'exports');
    expect(exportsOnly).toHaveLength(1);
    expect(exportsOnly[0]?.tiles.map((tile) => tile.caption)).toEqual(['Export 1']);
    expect(groupLibrary([], film(), 'exports')).toEqual([]);
  });
});

describe('libraryMade', () => {
  it('reads the date and price a delivery recorded', () => {
    expect(libraryMade(film(), 'c.mp4')).toEqual({ at: 100, usd: 0.8 });
    expect(libraryMade(film(), 's1.png')).toEqual({ at: null, usd: null });
  });
});

describe('sound and export words', () => {
  it('prices a short voiceover in words, and shows no figure otherwise', () => {
    expect(voicePriceWords(52, 0.05)).toBe('under $0.01');
    expect(voicePriceWords(5000, 5)).toBeNull();
    expect(voicePriceWords(0, 0.05)).toBeNull();
  });

  it('splits a music label into the track and who it is by', () => {
    expect(musicNames('Cinematic Electronic (BerryDeep, Pixabay).mp3')).toEqual({ title: 'Cinematic Electronic', by: 'BerryDeep' });
    expect(musicNames('theme.mp3')).toEqual({ title: 'theme', by: null });
  });

  it('estimates speech length', () => {
    expect(speechSeconds(45, null)).toBe(3);
    expect(speechSeconds(52, 3.8)).toBe(3.8);
  });

  it('counts the clips not made and words the export', () => {
    expect(draftCounts(film())).toEqual({ missing: 1, total: 2 });
    expect(draftTitle(6, 7)).toBe('6 of 7 clips are not made yet');
    expect(draftTitle(1, 1)).toBe('1 of 1 clip is not made yet');
    expect(exportTitle(true)).toBe('Export a draft');
    expect(exportTitle(false)).toBe('Export the film');
    expect(exportButtonLabel(true, 1)).toBe('Export draft');
    expect(exportButtonLabel(false, 3)).toBe('Export 3 files');
  });
});
