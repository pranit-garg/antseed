import { describe, expect, it } from 'vitest';
import { applyTrackEdit, parseStudioTrack } from '../../../../../shared/studio-track.js';
import { approveWords, chosenThen, endSlotLines, formatElapsed, makeButtonWords, makingStatus, makingStep, notMadeLine, stageFrameSize, takingLonger } from './clipStage';

describe('clip stage words', () => {
  it('reads only the steps it knows', () => {
    expect(makingStep('competing')).toBe('competing');
    expect(makingStep('queued')).toBeNull();
    expect(makingStep(undefined)).toBeNull();
  });

  it('ties each status line to its step', () => {
    expect(makingStatus('carrying', 'Clip 2→3')).toBe('Carrying your request to the network');
    expect(makingStatus('competing', 'Clip 2→3')).toBe('Providers are competing for this clip');
    expect(makingStatus('picked', 'Clip 2→3')).toBe('A provider picked it up. Making clip 2→3');
    expect(makingStatus('returning', 'Clip 2→3')).toBe('Carrying the clip back');
    expect(makingStatus(null, 'Clip 2→3')).toBe('Making clip 2→3');
    expect(makingStatus('competing', 'Clip 2→3', true)).toBe('This clip is taking longer than usual');
  });

  it('counts a clip as taking longer only past the usual time plus a margin', () => {
    expect(takingLonger(170, 170)).toBe(false);
    expect(takingLonger(255, 170)).toBe(false);
    expect(takingLonger(256, 170)).toBe(true);
    expect(takingLonger(75, 50)).toBe(false);
    expect(takingLonger(81, 50)).toBe(true);
  });

  it('writes the timer as m:ss', () => {
    expect(formatElapsed(42)).toBe('0:42');
    expect(formatElapsed(125.9)).toBe('2:05');
    expect(formatElapsed(-1)).toBe('0:00');
  });

  it('labels the button by access mode', () => {
    expect(makeButtonWords({ bypass: false, made: false, takes: 1, change: false })).toEqual({ label: 'Get quote', about: true });
    expect(makeButtonWords({ bypass: true, made: false, takes: 1, change: false })).toEqual({ label: 'Make clip', about: false });
    expect(makeButtonWords({ bypass: false, made: true, takes: 1, change: false })).toEqual({ label: 'Make another take', about: false });
    expect(makeButtonWords({ bypass: false, made: true, takes: 2, change: false })).toEqual({ label: 'Get quote for 2 takes', about: true });
    expect(makeButtonWords({ bypass: true, made: false, takes: 3, change: false })).toEqual({ label: 'Make 3 takes', about: false });
    expect(makeButtonWords({ bypass: false, made: true, takes: 1, change: true }).label).toBe('Change this take');
  });

  it('says how a clip ends', () => {
    expect(endSlotLines('cut', 3)).toEqual(['Ends freely,', 'then cuts to shot 3']);
    expect(endSlotLines(null, 3)).toEqual(['Choose Cut or Extend below']);
    expect(endSlotLines(null, null)).toEqual(['Ends freely']);
    expect(chosenThen(null, true)).toBe('cut');
    expect(chosenThen(null, false)).toBeNull();
    expect(chosenThen('extend', true)).toBe('extend');
    expect(notMadeLine('Clip 2→3', true)).toBe('Clip 2→3 is not made yet. Describe it below or ask in chat.');
  });

  it('writes the same yes as the chat card', () => {
    expect(approveWords(0.9, 'q3')).toBe('Yes, make it for $0.90 (quote q3).');
    expect(approveWords(1, '')).toBe('Yes, make it for $1.00.');
  });

  it('sizes the frames by the film shape', () => {
    expect(stageFrameSize(16 / 9)).toEqual({ width: 208, height: 117 });
    expect(stageFrameSize(9 / 16)).toEqual({ width: 90, height: 160 });
    expect(stageFrameSize(Number.NaN)).toEqual({ width: 208, height: 117 });
  });
});

describe('a take keeps its trim', () => {
  const files = { has: () => true };
  const start = () => parseStudioTrack({
    version: 1,
    aspectRatio: '16:9',
    nextId: 10,
    anchors: [
      {
        id: 'a1',
        image: 'stills/one.png',
        clip: {
          id: 'c1', then: 'extend', use: 'clips/a.mp4', end: 2, endFrame: 'frames/end.png',
          versions: [
            { file: 'clips/a.mp4', from: 'stills/one.png', to: null, seconds: 5 },
            { file: 'clips/b.mp4', from: 'stills/one.png', to: null, seconds: 5 },
          ],
        },
      },
      { id: 'a2', image: 'frames/end.png', from: { clip: 'c1', at: 2, replaced: 'stills/two.png' } },
    ],
  });

  it('stores the trim on the take it leaves and restores it when that take is used again', () => {
    const track = start();
    expect(track.anchors[0]?.clip?.end).toBe(2);
    const onB = applyTrackEdit(track, { type: 'use-version', anchor: 'a1', file: 'clips/b.mp4', restore: true }, files);
    expect(onB.anchors[0]?.clip?.end).toBeNull();
    expect(onB.anchors[1]?.from).toBeNull();
    expect(onB.anchors[0]?.clip?.versions[0]?.trim).toEqual({ end: 2, endFrame: 'frames/end.png', replaced: 'stills/two.png' });
    const again = parseStudioTrack(JSON.parse(JSON.stringify(onB)));
    const onA = applyTrackEdit(again, { type: 'use-version', anchor: 'a1', file: 'clips/a.mp4', restore: true }, files);
    expect(onA.anchors[0]?.clip?.end).toBe(2);
    expect(onA.anchors[0]?.clip?.endFrame).toBe('frames/end.png');
    expect(onA.anchors[1]?.from).toEqual({ clip: 'c1', at: 2, replaced: 'stills/two.png' });
  });

  it('clears the trim as before when the edit does not ask to restore', () => {
    const onB = applyTrackEdit(start(), { type: 'use-version', anchor: 'a1', file: 'clips/b.mp4' }, files);
    const onA = applyTrackEdit(onB, { type: 'use-version', anchor: 'a1', file: 'clips/a.mp4' }, files);
    expect(onA.anchors[0]?.clip?.end).toBeNull();
    expect(onA.anchors[1]?.from).toBeNull();
  });
});
