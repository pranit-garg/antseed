import { describe, expect, it } from 'vitest';
import {
  FUN_AFTER_MS,
  FUN_EVERY_MS,
  STATUS_LINE_MAX,
  STEP_FALLBACK,
  formatStatusTimer,
  formatStatusUsd,
  statusLine,
  statusStep,
} from './chatStatus';
import { STUDIO_MAKING_PHRASES, STUDIO_PLANNING_PHRASES } from './thinking-phrases';

describe('formatStatusTimer', () => {
  it('counts in minutes and two-digit seconds', () => {
    expect(formatStatusTimer(0)).toBe('0:00');
    expect(formatStatusTimer(8_400)).toBe('0:08');
    expect(formatStatusTimer(65_000)).toBe('1:05');
    expect(formatStatusTimer(-5)).toBe('0:00');
  });
});

describe('formatStatusUsd', () => {
  it('writes money with a thousands comma and two decimals', () => {
    expect(formatStatusUsd(0.9)).toBe('$0.90');
    expect(formatStatusUsd(1468.78)).toBe('$1,468.78');
    expect(formatStatusUsd(0.004)).toBe('under $0.01');
  });
});

describe('statusStep', () => {
  it('uses the phase the chat reports, without trailing dots', () => {
    expect(statusStep({ phase: 'Looking at clip 2→3...', waitingOnYou: false, amountUsd: null })).toBe('Looking at clip 2→3');
    expect(statusStep({ phase: 'Thinking…', waitingOnYou: false, amountUsd: null })).toBe('Thinking');
  });

  it('falls back to a plain line', () => {
    expect(statusStep({ phase: null, waitingOnYou: false, amountUsd: null })).toBe(STEP_FALLBACK);
    expect(statusStep({ phase: '  ', waitingOnYou: false, amountUsd: null })).toBe(STEP_FALLBACK);
  });

  it('says it waits for the user, with the price only when known', () => {
    expect(statusStep({ phase: 'Thinking', waitingOnYou: true, amountUsd: 0.9 })).toBe('Waiting for your yes on $0.90');
    expect(statusStep({ phase: 'Thinking', waitingOnYou: true, amountUsd: null })).toBe('Waiting for your yes');
  });
});

describe('statusLine', () => {
  const phrases = ['One', 'Two'];
  const at = (stepElapsedMs: number) => statusLine({ step: 'Step', stepElapsedMs, elapsedMs: stepElapsedMs, waitingOnYou: false, phrases });

  it('shows the real step for the first 20 s', () => {
    expect(at(0)).toEqual({ text: 'Step', fun: false, timer: '0:00' });
    expect(at(FUN_AFTER_MS - 1).text).toBe('Step');
  });

  it('then takes turns between an ant line and the step', () => {
    expect(at(FUN_AFTER_MS)).toEqual({ text: 'One', fun: true, timer: '0:20' });
    expect(at(FUN_AFTER_MS + FUN_EVERY_MS).text).toBe('Step');
    expect(at(FUN_AFTER_MS + 2 * FUN_EVERY_MS).text).toBe('Two');
    expect(at(FUN_AFTER_MS + 3 * FUN_EVERY_MS).text).toBe('Step');
    expect(at(FUN_AFTER_MS + 4 * FUN_EVERY_MS).text).toBe('One');
  });

  it('has no ant line and no timer while it waits on the user', () => {
    expect(statusLine({ step: 'Waiting for your yes', stepElapsedMs: 60_000, elapsedMs: 60_000, waitingOnYou: true, phrases }))
      .toEqual({ text: 'Waiting for your yes', fun: false, timer: '' });
  });

  it('keeps the step when there are no ant lines', () => {
    expect(statusLine({ step: 'Step', stepElapsedMs: 30_000, elapsedMs: 30_000, waitingOnYou: false, phrases: [] }).text).toBe('Step');
  });
});

describe('Studio ant lines', () => {
  it('fit the strip', () => {
    for (const line of [...STUDIO_PLANNING_PHRASES, ...STUDIO_MAKING_PHRASES]) {
      expect(line.length).toBeLessThanOrEqual(STATUS_LINE_MAX);
    }
  });

  it('never say a take is rolling while only planning', () => {
    for (const line of STUDIO_PLANNING_PHRASES) {
      expect(line).not.toMatch(/rolling|take|camera/i);
    }
  });
});
