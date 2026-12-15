import { describe, expect, it } from 'vitest';
import { clipRequestRow, clipRequestSummary, isClipRequest, replyRouteTitle, replySource } from './clipRequest';
import { setStudioChatChips, studioChatChips, subscribeStudioChatChips } from '../studio/next/chatChips';

describe('isClipRequest', () => {
  it('knows the editor verbs', () => {
    expect(isClipRequest('Quote one new take of clip 1→2.')).toBe(true);
    expect(isClipRequest('Make clip 2→3 with sound.')).toBe(true);
    expect(isClipRequest('Remake shot 4.')).toBe(true);
    expect(isClipRequest('Update the look.')).toBe(true);
    expect(isClipRequest('Add a shot after shot 3.')).toBe(true);
    expect(isClipRequest('  Quote the 6 missing clips')).toBe(true);
    expect(isClipRequest('Here is a Studio request for clip 1→2')).toBe(true);
  });

  it('leaves other messages alone', () => {
    expect(isClipRequest('yes')).toBe(false);
    expect(isClipRequest('Please make it slower')).toBe(false);
    expect(isClipRequest('Quoted wrong, try again')).toBe(false);
  });
});

describe('clipRequestSummary', () => {
  it('cuts at the first sentence', () => {
    expect(clipRequestSummary('Quote one new take of clip 1→2. Quote the price first and wait for my yes.'))
      .toBe('Quote one new take of clip 1→2');
  });

  it('keeps decimals and prices whole', () => {
    expect(clipRequestSummary('Make the voiceover start at 0.5 s into the film. Then show it.'))
      .toBe('Make the voiceover start at 0.5 s into the film');
    expect(clipRequestSummary('Quote clip 1→2 under $0.90. Thanks.')).toBe('Quote clip 1→2 under $0.90');
  });

  it('uses the first line only and drops trailing dots', () => {
    expect(clipRequestSummary('Quote one new take of clip 1→2 ...\n- Words: "Hello."')).toBe('Quote one new take of clip 1→2');
  });
});

describe('clipRequestRow', () => {
  it('gives a row when there is more to show', () => {
    expect(clipRequestRow('Quote one new take of clip 1→2. Wait for my yes.')).toEqual({ summary: 'Quote one new take of clip 1→2' });
  });

  it('gives none for a one-sentence message or a plain message', () => {
    expect(clipRequestRow('Make clip 2→3 a slow push over the dragon')).toBeNull();
    expect(clipRequestRow('Make clip 2→3 a slow push over the dragon.')).toBeNull();
    expect(clipRequestRow('Looks good. Go on.')).toBeNull();
  });
});

describe('reply line', () => {
  it('joins model and seller with "from"', () => {
    expect(replySource('Claude Opus 5.5', 'Banter')).toBe('Claude Opus 5.5 from Banter');
    expect(replySource('Claude Opus 5.5', null)).toBe('Claude Opus 5.5');
    expect(replySource(null, ' Banter ')).toBe('Banter');
    expect(replySource(null, null)).toBeNull();
  });

  it('explains a reroute in the hover text only', () => {
    expect(replyRouteTitle('claude-opus-5-5', 'claude-opus-5.5')).toBe('Asked for claude-opus-5-5, served as claude-opus-5.5');
    expect(replyRouteTitle('claude-opus-5-5', 'claude-opus-5-5')).toBe('claude-opus-5-5');
    expect(replyRouteTitle(null, null)).toBeNull();
  });
});

describe('studio chat chips store', () => {
  it('keeps what the editor publishes and tells listeners', () => {
    let calls = 0;
    const stop = subscribeStudioChatChips(() => { calls += 1; });
    setStudioChatChips([{ label: 'Add a title', text: 'Add a title to the film' }]);
    expect(studioChatChips()).toEqual([{ label: 'Add a title', text: 'Add a title to the film' }]);
    expect(calls).toBe(1);
    stop();
    setStudioChatChips([]);
    expect(studioChatChips()).toEqual([]);
    expect(calls).toBe(1);
  });
});
