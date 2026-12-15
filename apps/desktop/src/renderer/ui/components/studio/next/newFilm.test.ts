import { describe, expect, it } from 'vitest';
import {
  FILM_STARTS,
  FRAME_SHAPES,
  MAX_FILES,
  addFileLines,
  estimateHint,
  estimateLabel,
  fileLines,
  filePathsReadable,
  pickedFilePath,
  radioStep,
  shapeHelp,
  startBrief,
  startClips,
  startEstimate,
  startFacts,
  type FilmStart,
} from './newFilm';

function startById(id: string): FilmStart {
  const found = FILM_STARTS.find((entry) => entry.id === id);
  if (!found) throw new Error(`No start called ${id}`);
  return found;
}

describe('starting points', () => {
  it('says length, shots and extras with commas and no frame shape', () => {
    expect(FILM_STARTS.map(startFacts)).toEqual(['30 s, 6 shots', '60 s, 10 shots, voiceover', '15 s, 4 shots, captions', '45 s, 8 shots']);
    expect(FILM_STARTS.map(startFacts).join(' ')).not.toMatch(/[\u00b7:]/);
  });

  it('says one shot in the singular', () => {
    expect(startFacts({ id: 'one', name: 'One shot', seconds: 5, shots: 1, extra: '', shape: '1:1' })).toBe('5 s, 1 shot');
  });

  it('briefs the agent with the name and the facts, or nothing when no start is picked', () => {
    expect(startBrief(startById('launch'))).toBe('Launch film (30 s, 6 shots)');
    expect(startBrief(startById('explainer'))).toBe('Explainer (60 s, 10 shots, voiceover)');
    expect(startBrief(null)).toBe('');
  });

  it('keeps Launch film first and sets the tall shape for the vertical ad', () => {
    expect(FILM_STARTS[0]?.id).toBe('launch');
    expect(startById('ad').shape).toBe('9:16');
  });

  it('puts a clip between each pair of shots, filling the length', () => {
    expect(startClips(startById('launch'))).toEqual({ count: 5, seconds: 6 });
    expect(startClips(startById('ad'))).toEqual({ count: 3, seconds: 5 });
    expect(startClips({ id: 'one', name: 'One shot', seconds: 5, shots: 1, extra: '', shape: '1:1' })).toEqual({ count: 0, seconds: 0 });
  });
});

describe('estimates', () => {
  const rate = { perSecondUsd: 0.2, perVideoUsd: 0 };

  it('adds a picture per shot and the clips at the live prices', () => {
    expect(startEstimate(startById('launch'), 0.04, rate)).toBeCloseTo(6.24, 5);
    expect(startEstimate(startById('ad'), 0.04, rate)).toBeCloseTo(3.16, 5);
  });

  it('adds the fixed charge of every clip', () => {
    expect(startEstimate(startById('launch'), 0.04, { perSecondUsd: 0.2, perVideoUsd: 0.1 })).toBeCloseTo(6.74, 5);
  });

  it('has no figure when a price cannot be read', () => {
    expect(startEstimate(startById('launch'), null, rate)).toBeNull();
    expect(startEstimate(startById('launch'), 0.04, null)).toBeNull();
  });

  it('needs no clip price for a film of one shot', () => {
    expect(startEstimate({ id: 'one', name: 'One shot', seconds: 5, shots: 1, extra: '', shape: '1:1' }, 0.04, null)).toBeCloseTo(0.04, 5);
  });

  it('writes the figure as money, and nothing when there is none', () => {
    expect(estimateLabel(6.24)).toBe('about $6.24');
    expect(estimateLabel(1468.78)).toBe('about $1,468.78');
    expect(estimateLabel(0)).toBe('about $0.00');
    expect(estimateLabel(0.004)).toBe('under $0.01');
    expect(estimateLabel(null)).toBeNull();
  });

  it('names the models in the tooltip', () => {
    expect(estimateHint('Picture model', 'Clip model')).toBe('Estimate at current network prices for Picture model and Clip model. The plan gives the exact price of each item.');
  });
});

describe('frame shapes', () => {
  it('offers the three shapes in order', () => {
    expect(FRAME_SHAPES.map((entry) => entry.label)).toEqual(['16:9 wide', '9:16 tall', '1:1 square']);
  });

  it('says where each shape is for', () => {
    expect(shapeHelp('16:9', false)).toBe('For X and YouTube');
    expect(shapeHelp('9:16', false)).toBe('For Reels and TikTok');
    expect(shapeHelp('1:1', false)).toBe('For square feed posts');
  });

  it('adds the export sentence only where export can make the other shapes', () => {
    expect(shapeHelp('16:9', true)).toBe('For X and YouTube. You can export the other shapes later.');
  });
});

describe('radio keys', () => {
  it('moves forward and back, wrapping at the ends', () => {
    expect(radioStep(0, 'ArrowRight', 4)).toBe(1);
    expect(radioStep(3, 'ArrowDown', 4)).toBe(0);
    expect(radioStep(0, 'ArrowLeft', 4)).toBe(3);
    expect(radioStep(2, 'ArrowUp', 4)).toBe(1);
  });

  it('jumps to the ends with Home and End', () => {
    expect(radioStep(2, 'Home', 4)).toBe(0);
    expect(radioStep(1, 'End', 4)).toBe(3);
  });

  it('starts at an end when nothing is picked', () => {
    expect(radioStep(-1, 'ArrowRight', 4)).toBe(0);
    expect(radioStep(-1, 'ArrowLeft', 4)).toBe(3);
  });

  it('leaves other keys and empty groups alone', () => {
    expect(radioStep(0, 'Enter', 4)).toBeNull();
    expect(radioStep(0, 'ArrowRight', 0)).toBeNull();
  });
});

describe('files in the idea', () => {
  it('starts an empty idea with the file line', () => {
    expect(addFileLines('', ['/Users/me/logo.png'])).toBe('Use this file: /Users/me/logo.png');
  });

  it('adds each file on its own line after the words', () => {
    expect(addFileLines('An ant tours five worlds.  \n', ['/a.png', '/b.png'])).toBe('An ant tours five worlds.\nUse this file: /a.png\nUse this file: /b.png');
  });

  it('does not add a file twice, and then returns the idea as it was', () => {
    const idea = 'A film.\nUse this file: /a.png\n';
    expect(addFileLines(idea, ['/a.png'])).toBe(idea);
    expect(addFileLines(idea, ['/a.png', '/b.png'])).toBe('A film.\nUse this file: /a.png\nUse this file: /b.png');
  });

  it('skips blank paths', () => {
    expect(addFileLines('A film.', ['', '   '])).toBe('A film.');
  });

  it('keeps no more than the most files', () => {
    const many = Array.from({ length: MAX_FILES + 2 }, (_, index) => `/file-${String(index)}.png`);
    const idea = addFileLines('', many);
    expect(fileLines(idea)).toHaveLength(MAX_FILES);
    expect(addFileLines(idea, ['/one-more.png'])).toBe(idea);
  });

  it('reads the paths back out of the idea', () => {
    expect(fileLines('A film.\n  Use this file: /a.png  \nUse this file:\nMore words.')).toEqual(['/a.png']);
  });
});

describe('where a picked file is', () => {
  it('reads File.path when the app gives it', () => {
    expect(pickedFilePath({ path: '/Users/me/logo.png' })).toBe('/Users/me/logo.png');
  });

  it('has no path when the app does not say', () => {
    expect(pickedFilePath({ name: 'logo.png' })).toBeNull();
    expect(pickedFilePath({ path: '' })).toBeNull();
  });

  it("prefers the caller's reader", () => {
    expect(pickedFilePath({ path: '/old.png' }, () => '/from/reader.png')).toBe('/from/reader.png');
  });

  it('falls back to File.path when the reader fails or says nothing', () => {
    expect(pickedFilePath({ path: '/own.png' }, () => { throw new Error('no path'); })).toBe('/own.png');
    expect(pickedFilePath({ path: '/own.png' }, () => '')).toBe('/own.png');
  });

  it('knows whether files carry a path at all', () => {
    class WithPath {
      get path(): string {
        return '/x';
      }
    }
    expect(filePathsReadable(WithPath.prototype)).toBe(true);
    expect(filePathsReadable({})).toBe(false);
    expect(filePathsReadable(null)).toBe(false);
    expect(filePathsReadable(undefined)).toBe(false);
  });
});
