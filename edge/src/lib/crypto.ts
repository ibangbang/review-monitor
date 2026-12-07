/**
 * WebCrypto primitives shared by auth and store-credential encryption.
 * Node's bcryptjs / node:crypto are unavailable on Workers, so passwords use
 * PBKDF2-SHA256 and envelopes use AES-256-GCM with the same `v1.*` wire format
 * as the legacy API.
 */

const encoder = new TextEncoder();
export const PASSWORD_SCHEME = ['pbkdf2', 'sha256'].join('-');
// Workers 的 WebCrypto 拒绝 >100000 次迭代（NotSupportedError），
// 本地 workerd 不强制，所以线上才暴雷；这里贴着上限取值。
export const PASSWORD_ITERATIONS = 100_000;
const PASSWORD_KEY_BITS = 256;
const SALT_BYTES = 16;

const ENVELOPE_VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

export function randomToken(length = 32): string {
  return base64UrlEncode(randomBytes(length));
}

export function toHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function fromHex(value: string): Uint8Array {
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export async function sha256Hex(value: string | Uint8Array): Promise<string> {
  const data = typeof value === 'string' ? encoder.encode(value) : value;
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
}

/** Refresh tokens are stored as SHA-256 hex, never in plaintext. */
export function hashToken(token: string): Promise<string> {
  return sha256Hex(token);
}

async function pbkdf2(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    key,
    PASSWORD_KEY_BITS,
  );
  return new Uint8Array(bits);
}

/** Returns `<scheme>$<iterations>$<salt>$<hash>` (base64url parts). */
export async function hashPassword(
  password: string,
  iterations: number = PASSWORD_ITERATIONS,
): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await pbkdf2(password, salt, iterations);
  return [
    PASSWORD_SCHEME,
    iterations.toString(),
    base64UrlEncode(salt),
    base64UrlEncode(hash),
  ].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== PASSWORD_SCHEME) return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations <= 0) return false;
  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = base64UrlDecode(parts[2] as string);
    expected = base64UrlDecode(parts[3] as string);
  } catch {
    return false;
  }
  const actual = await pbkdf2(password, salt, iterations);
  return timingSafeEqual(actual, expected);
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= (a[i] as number) ^ (b[i] as number);
  return diff === 0;
}

/**
 * AES-256-GCM envelope: `v1.<iv>.<tag>.<ciphertext>` (base64url).
 * Key material accepts 64 hex chars, base64 of 32 bytes, or any passphrase
 * (hashed with SHA-256) so the same env value works for Node and Workers.
 */
export class CredentialCrypto {
  private constructor(
    private readonly key: CryptoKey,
    readonly keyVersion: number,
  ) {}

  static async create(rawKey: string, keyVersion = 1): Promise<CredentialCrypto> {
    const raw = await parseKey(rawKey);
    const key = await crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ]);
    return new CredentialCrypto(key, keyVersion);
  }

  async encrypt(plaintext: string): Promise<string> {
    const iv = randomBytes(IV_BYTES);
    const sealed = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv as BufferSource, tagLength: TAG_BYTES * 8 },
        this.key,
        encoder.encode(plaintext),
      ),
    );
    const ciphertext = sealed.slice(0, sealed.length - TAG_BYTES);
    const tag = sealed.slice(sealed.length - TAG_BYTES);
    return [
      ENVELOPE_VERSION,
      base64UrlEncode(iv),
      base64UrlEncode(tag),
      base64UrlEncode(ciphertext),
    ].join('.');
  }

  async decrypt(envelope: string): Promise<string> {
    const parts = envelope.split('.');
    if (parts.length !== 4 || parts[0] !== ENVELOPE_VERSION) {
      throw new Error('Unsupported ciphertext envelope');
    }
    const iv = base64UrlDecode(parts[1] as string);
    const tag = base64UrlDecode(parts[2] as string);
    const ciphertext = base64UrlDecode(parts[3] as string);
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
      throw new Error('Invalid ciphertext envelope');
    }
    const sealed = new Uint8Array(ciphertext.length + tag.length);
    sealed.set(ciphertext, 0);
    sealed.set(tag, ciphertext.length);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, tagLength: TAG_BYTES * 8 },
      this.key,
      sealed,
    );
    return new TextDecoder().decode(plaintext);
  }

  /** Stable SHA-256 fingerprint to detect credential changes without decrypting. */
  async fingerprint(value: unknown): Promise<string> {
    return sha256Hex(stableStringify(value));
  }
}

async function parseKey(raw: string): Promise<Uint8Array> {
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return fromHex(raw);
  try {
    const decoded = base64UrlDecode(raw.replace(/=+$/, ''));
    if (decoded.length === 32) return decoded;
  } catch {
    // fall through to hashing
  }
  return fromHex(await sha256Hex(raw));
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`;
}
