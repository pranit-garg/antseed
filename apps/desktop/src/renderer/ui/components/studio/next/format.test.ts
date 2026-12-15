import { describe, expect, it } from 'vitest';
import { formatClock, formatSeconds, formatUsd, joinFacts } from './format';

describe('formatUsd', () => {
  it('writes two decimals with a thousands comma', () => {
    expect(formatUsd(1468.78)).toBe('$1,468.78');
    expect(formatUsd(1234567.891)).toBe('$1,234,567.89');
    expect(formatUsd(0.81)).toBe('$0.81');
    expect(formatUsd(0.9)).toBe('$0.90');
    expect(formatUsd(5)).toBe('$5.00');
  });

  it('writes zero as $0.00', () => {
    expect(formatUsd(0)).toBe('$0.00');
  });

  it('says "under $0.01" below a cent', () => {
    expect(formatUsd(0.004)).toBe('under $0.01');
    expect(formatUsd(0.0099)).toBe('under $0.01');
    expect(formatUsd(0.01)).toBe('$0.01');
  });
});

describe('formatClock', () => {
  it('writes a film time as m:ss, rounded down', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(31)).toBe('0:31');
    expect(formatClock(35.9)).toBe('0:35');
    expect(formatClock(125)).toBe('2:05');
    expect(formatClock(600)).toBe('10:00');
  });

  it('reads as 0:00 for a time that is not a number or is below zero', () => {
    expect(formatClock(Number.NaN)).toBe('0:00');
    expect(formatClock(-4)).toBe('0:00');
  });
});

describe('formatSeconds', () => {
  it('writes a length as number, space, unit', () => {
    expect(formatSeconds(5)).toBe('5 s');
    expect(formatSeconds(13)).toBe('13 s');
    expect(formatSeconds(0)).toBe('0 s');
  });

  it('keeps one decimal at most and drops a trailing .0', () => {
    expect(formatSeconds(4.6)).toBe('4.6 s');
    expect(formatSeconds(5.04)).toBe('5 s');
    expect(formatSeconds(2.449)).toBe('2.4 s');
  });

  it('reads as a film time from a minute up', () => {
    expect(formatSeconds(60)).toBe('1:00');
    expect(formatSeconds(59.96)).toBe('1:00');
    expect(formatSeconds(75.4)).toBe('1:15');
  });

  it('reads as 0 s for a length that is not a number or is below zero', () => {
    expect(formatSeconds(Number.NaN)).toBe('0 s');
    expect(formatSeconds(-3)).toBe('0 s');
  });
});

describe('joinFacts', () => {
  it('joins facts with a comma', () => {
    expect(joinFacts(['8 shots', '2 days ago'])).toBe('8 shots, 2 days ago');
  });

  it('leaves out what is missing', () => {
    expect(joinFacts(['0:35', null, '', false, undefined, '$0.81 spent'])).toBe('0:35, $0.81 spent');
    expect(joinFacts([null, '$0.81 spent'])).toBe('$0.81 spent');
    expect(joinFacts([])).toBe('');
  });
});
