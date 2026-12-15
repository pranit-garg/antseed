import { describe, expect, it } from 'vitest';
import { clipNumberFromName, getPendingQuote, pendingPriceForClip, setPendingQuote } from './pendingQuote';

describe('pending quote', () => {
  it('reads the clip from a line name', () => {
    expect(clipNumberFromName('Clip 2→3, take 1')).toBe(2);
    expect(clipNumberFromName('clip 7->8')).toBe(7);
    expect(clipNumberFromName('Clip 1 to 2')).toBe(1);
    expect(clipNumberFromName('Voiceover')).toBeNull();
    expect(clipNumberFromName('Clip 3→5')).toBeNull();
  });

  it('sums the waiting price per clip', () => {
    const quote = { id: 'q1', totalUsd: 1.8, lines: [
      { name: 'Clip 1→2, take 1', usd: 0.9, clip: 1 },
      { name: 'Clip 1→2, sound', usd: 0.05, clip: 1 },
      { name: 'Clip 2→3', usd: 0.85, clip: 2 },
    ] };
    expect(pendingPriceForClip(quote, 1)).toBe(0.95);
    expect(pendingPriceForClip(quote, 2)).toBe(0.85);
    expect(pendingPriceForClip(quote, 3)).toBeNull();
    expect(pendingPriceForClip(null, 1)).toBeNull();
  });

  it('keeps the newest quote', () => {
    setPendingQuote({ id: 'q2', totalUsd: 0.9, lines: [{ name: 'Clip 1→2', usd: 0.9, clip: 1 }] });
    expect(getPendingQuote()?.id).toBe('q2');
    setPendingQuote(null);
    expect(getPendingQuote()).toBeNull();
  });
});
