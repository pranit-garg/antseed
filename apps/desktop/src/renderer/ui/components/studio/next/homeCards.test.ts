import { describe, expect, it } from 'vitest';
import { countsLine, editedAgo, planRequest, shotIndexAt, spentText } from './homeCards';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('editedAgo', () => {
  const now = 1_800_000_000_000;
  it('reads in whole words', () => {
    expect(editedAgo(now - 5_000, now)).toBe('Edited just now');
    expect(editedAgo(now - MINUTE, now)).toBe('Edited 1 minute ago');
    expect(editedAgo(now - 5 * HOUR, now)).toBe('Edited 5 hours ago');
    expect(editedAgo(now - 2 * DAY, now)).toBe('Edited 2 days ago');
    expect(editedAgo(now - 65 * DAY, now)).toBe('Edited 2 months ago');
    expect(editedAgo(now - 800 * DAY, now)).toBe('Edited 2 years ago');
  });
  it('is empty when the time is not known, and never negative', () => {
    expect(editedAgo(0, now)).toBe('');
    expect(editedAgo(now + HOUR, now)).toBe('Edited just now');
  });
});

describe('countsLine', () => {
  it('says how many clips are made', () => {
    expect(countsLine({ shotCount: 8, clipCount: 7, clipsMade: 1 })).toBe('8 shots, 1 of 7 clips made');
    expect(countsLine({ shotCount: 2, clipCount: 1, clipsMade: 0 })).toBe('2 shots, 0 of 1 clip made');
  });
  it('says ready to export when every clip is made', () => {
    expect(countsLine({ shotCount: 8, clipCount: 7, clipsMade: 7 })).toBe('8 shots, ready to export');
  });
  it('leaves out what is not known', () => {
    expect(countsLine({ shotCount: 0 })).toBe('No shots yet');
    expect(countsLine({ shotCount: 1, clipCount: 0, clipsMade: 0 })).toBe('1 shot');
    expect(countsLine({ shotCount: 8 })).toBe('8 shots');
    expect(countsLine({ shotCount: 8, clipCount: 7 })).toBe('8 shots, 7 clips');
  });
  it('never uses a middle dot', () => {
    expect(countsLine({ shotCount: 8, clipCount: 7, clipsMade: 1 })).not.toContain('·');
  });
});

describe('spentText', () => {
  it('writes money the Studio way', () => {
    expect(spentText(0.81)).toBe('$0.81 spent');
    expect(spentText(0)).toBe('$0.00 spent');
    expect(spentText(1468.78)).toBe('$1,468.78 spent');
    expect(spentText(0.004)).toBe('under $0.01 spent');
  });
  it('is null when the spend is not known', () => {
    expect(spentText(undefined)).toBeNull();
    expect(spentText(Number.NaN)).toBeNull();
  });
});

describe('shotIndexAt', () => {
  it('splits the width evenly between the shots', () => {
    expect(shotIndexAt(0, 296, 8)).toBe(0);
    expect(shotIndexAt(36, 296, 8)).toBe(0);
    expect(shotIndexAt(38, 296, 8)).toBe(1);
    expect(shotIndexAt(295, 296, 8)).toBe(7);
  });
  it('stays inside the film', () => {
    expect(shotIndexAt(-20, 296, 8)).toBe(0);
    expect(shotIndexAt(400, 296, 8)).toBe(7);
    expect(shotIndexAt(100, 0, 8)).toBe(0);
    expect(shotIndexAt(100, 296, 1)).toBe(0);
  });
});

describe('planRequest', () => {
  it('keeps the request as it was for a named film', () => {
    expect(planRequest({ idea: 'An ant ships a film', start: 'an idea', shape: '9:16' })).toBe([
      'Here is the idea for this film: An ant ships a film',
      '- Start from: an idea.',
      '- Frame shape: 9:16.',
      'Propose the shots as a plan card first, with the prices. Make nothing yet.',
    ].join('\n'));
  });
  it('asks for a name and says the kind of film when given', () => {
    const text = planRequest({ idea: 'An ant ships a film', kind: 'Explainer', nameIt: true });
    expect(text).toContain('- Kind of film: Explainer.');
    expect(text).toContain('Name the film in the plan.');
    expect(text.endsWith('Make nothing yet.')).toBe(true);
  });
});
