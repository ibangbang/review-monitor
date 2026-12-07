import { describe, expect, test } from 'vitest';
import {
  CredentialCrypto,
  base64UrlEncode,
  hashPassword,
  hashToken,
  randomToken,
  sha256Hex,
  verifyPassword,
  PASSWORD_SCHEME,
} from '../src/lib/crypto';

describe('password hashing', () => {
  test('verifies the right password and rejects the wrong one', async () => {
    const stored = await hashPassword('s3cret-password');
    expect(stored.startsWith(`${PASSWORD_SCHEME}$`)).toBe(true);
    expect(await verifyPassword('s3cret-password', stored)).toBe(true);
    expect(await verifyPassword('s3cret-passwore', stored)).toBe(false);
  });

  test('produces a salted hash each time', async () => {
    const a = await hashPassword('same-password-value');
    const b = await hashPassword('same-password-value');
    expect(a).not.toBe(b);
    expect(await verifyPassword('same-password-value', a)).toBe(true);
    expect(await verifyPassword('same-password-value', b)).toBe(true);
  });

  test('rejects malformed stored hashes', async () => {
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
    expect(await verifyPassword('x', `${PASSWORD_SCHEME}$0$abc$def`)).toBe(false);
  });
});

describe('tokens', () => {
  test('hashes tokens deterministically and returns url-safe randomness', async () => {
    const token = randomToken(32);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await hashToken(token)).toBe(await hashToken(token));
    expect(await hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashToken(token)).not.toBe(await hashToken(`${token}x`));
    expect(await sha256Hex('abc')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('credential envelope', () => {
  const hexKey = 'a'.repeat(64);
  const b64Key = base64UrlEncode(new Uint8Array(32).fill(98));

  test('round-trips credential JSON without leaking plaintext', async () => {
    const crypto = await CredentialCrypto.create(hexKey, 1);
    const plaintext = JSON.stringify({ botToken: '123:abc', chatId: '-100' });
    const envelope = await crypto.encrypt(plaintext);
    expect(envelope).toMatch(/^v1\./);
    expect(envelope).not.toContain('abc');
    expect(await crypto.decrypt(envelope)).toBe(plaintext);
  });

  test('accepts base64url keys and rejects a different key', async () => {
    const writer = await CredentialCrypto.create(b64Key, 1);
    const envelope = await writer.encrypt(JSON.stringify({ secret: 'value' }));
    const reader = await CredentialCrypto.create(b64Key, 1);
    expect(await reader.decrypt(envelope)).toBe(JSON.stringify({ secret: 'value' }));
    const wrongKey = await CredentialCrypto.create('c'.repeat(64), 1);
    await expect(wrongKey.decrypt(envelope)).rejects.toThrow();
  });

  test('rejects envelopes with a malformed shape', async () => {
    const crypto = await CredentialCrypto.create(hexKey, 1);
    await expect(crypto.decrypt('v2.abc')).rejects.toThrow();
    await expect(crypto.decrypt('v1.only.three')).rejects.toThrow();
  });
});
