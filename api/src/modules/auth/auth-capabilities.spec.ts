import { describe, expect, it } from 'vitest';
import { isRegistrationEnabled } from './auth-capabilities';

describe('isRegistrationEnabled', () => {
  it('defaults to enabled when the variable is missing or blank', () => {
    expect(isRegistrationEnabled(undefined)).toBe(true);
    expect(isRegistrationEnabled(null)).toBe(true);
    expect(isRegistrationEnabled('')).toBe(true);
    expect(isRegistrationEnabled('   ')).toBe(true);
  });

  it('accepts explicit true values', () => {
    expect(isRegistrationEnabled('true')).toBe(true);
    expect(isRegistrationEnabled('TRUE')).toBe(true);
    expect(isRegistrationEnabled('1')).toBe(true);
    expect(isRegistrationEnabled(true)).toBe(true);
  });

  it('rejects explicit false values', () => {
    expect(isRegistrationEnabled('false')).toBe(false);
    expect(isRegistrationEnabled(' False ')).toBe(false);
    expect(isRegistrationEnabled('0')).toBe(false);
    expect(isRegistrationEnabled('no')).toBe(false);
    expect(isRegistrationEnabled('off')).toBe(false);
    expect(isRegistrationEnabled(false)).toBe(false);
  });
});
