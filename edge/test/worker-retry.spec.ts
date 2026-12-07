import { describe, expect, test } from 'vitest';
import { backoffSeconds, nextRetryIso, retentionCutoffIso } from '../src/worker/retry';

describe('exponential backoff with jitter', () => {
  test('applies the base delay with ±20% jitter', () => {
    expect(backoffSeconds(1, 60, 3600, () => 0)).toBe(48);
    expect(backoffSeconds(1, 60, 3600, () => 0.5)).toBe(60);
    expect(backoffSeconds(1, 60, 3600, () => 1)).toBe(72);
  });

  test('doubles per attempt and caps before jitter', () => {
    expect(backoffSeconds(2, 60, 3600, () => 0.5)).toBe(120);
    expect(backoffSeconds(3, 60, 3600, () => 0.5)).toBe(240);
    expect(backoffSeconds(8, 60, 3600, () => 0.5)).toBe(3600);
    expect(backoffSeconds(30, 60, 3600, () => 0.5)).toBe(3600);
  });

  test('never returns less than one second or more than the jittered cap', () => {
    expect(backoffSeconds(1, 1, 1, () => 0)).toBe(1);
    expect(backoffSeconds(8, 60, 3600, () => 0)).toBe(2880);
    expect(backoffSeconds(8, 60, 3600, () => 1)).toBe(4320);
  });

  test('sanitizes non-finite attempts and bases', () => {
    expect(backoffSeconds(Number.NaN, 60, 3600, () => 0.5)).toBe(60);
    expect(backoffSeconds(-3, 60, 3600, () => 0.5)).toBe(60);
    expect(backoffSeconds(1, 0, 3600, () => 0.5)).toBe(1);
  });
});

describe('nextRetryIso', () => {
  test('adds the backoff to the supplied clock', () => {
    const now = Date.UTC(2026, 0, 1, 0, 0, 0);
    expect(nextRetryIso(1, 60, 3600, now, () => 0.5)).toBe(
      new Date(now + 60_000).toISOString(),
    );
    expect(nextRetryIso(2, 60, 3600, now, () => 0)).toBe(
      new Date(now + 96_000).toISOString(),
    );
  });
});

describe('retentionCutoffIso', () => {
  test('subtracts whole days from the supplied clock', () => {
    const now = Date.UTC(2026, 5, 15, 12, 0, 0);
    expect(retentionCutoffIso(30, now)).toBe('2026-05-16T12:00:00.000Z');
  });
});
