import { describe, expect, it } from 'vitest';
import { parseStudioTrack } from '../../../../../shared/studio-track.js';
import { layoutTextPictures, wrapText, type MeasureText } from './textPictures';

// Every character 0.5 em wide: enough to check wrapping and places without a canvas.
const measure: MeasureText = (text, font) => text.length * Number(/(\d+)px/.exec(font)?.[1] ?? 10) * 0.5;

const track = parseStudioTrack({
  aspectRatio: '16:9',
  anchors: [
    { id: 'a1', image: 'stills/a1.png', clip: { id: 'c1', then: 'cut', plannedSeconds: 4 } },
    { id: 'a2', image: 'stills/a2.png', clip: { id: 'c2', then: 'cut', plannedSeconds: 4 } },
    { id: 'a3', image: 'stills/a3.png' },
  ],
  text: { title: 'Introducing Antseed Studio', subtitle: 'Made on the open intelligence network', titleSeconds: 3, captions: true, style: 'clean' },
  sound: { voice: { file: 'voice/vo-1.mp3', script: 'Every film starts as an idea. Then it all comes home.', start: 0.5, seconds: 4 } },
});

describe('studio export text pictures', () => {
  it('wraps words to the width and keeps a long word on its own line', () => {
    expect(wrapText('one two three four', '10px sans', 50, measure)).toEqual(['one two', 'three four']);
    expect(wrapText('supercalifragilistic', '10px sans', 20, measure)).toEqual(['supercalifragilistic']);
  });

  it('lays out the title, subtitle and each caption for the export frame, with the end card when asked', () => {
    const layout = layoutTextPictures(track, { shape: '9:16', stills: true, endCard: true }, measure);
    expect([layout.width, layout.height]).toEqual([1080, 1920]);
    const [title, ...captions] = layout.pieces;
    expect(title!.from).toBe(0);
    expect(title!.to).toBe(3);
    expect(title!.fade).toBe(true);
    expect(title!.block.lines.map((line) => line.text).join(' ')).toBe('Introducing Antseed Studio Made on the open intelligence network');
    expect(title!.top).toBeGreaterThan(0);
    expect(title!.top).toBeLessThan(1920 / 2);
    expect(captions.map((piece) => piece.block.lines.map((line) => line.text).join(' '))).toEqual(['Every film starts as an idea.', 'Then it all comes home.']);
    expect(captions[0]!.from).toBe(0.5);
    expect(captions.every((piece) => piece.top === 1920 * 0.7 && piece.block.lines.every((line) => line.box))).toBe(true);
    expect(layout.endCard).not.toBeNull();
  });

  it('draws nothing the export leaves out, and keeps text inside the film', () => {
    expect(layoutTextPictures(track, { title: false, captions: false }, measure)).toMatchObject({ width: 1920, height: 1080, pieces: [], endCard: null });
    // Without stills only the made clips play: none here, so there is no film to put text on.
    expect(layoutTextPictures(track, { stills: false }, measure).pieces).toEqual([]);
  });
});
