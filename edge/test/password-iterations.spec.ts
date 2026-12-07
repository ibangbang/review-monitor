import { describe, expect, test } from 'vitest';
import { PASSWORD_ITERATIONS } from '../src/lib/crypto';

// Cloudflare Workers 的 WebCrypto 只允许 PBKDF2 迭代次数 ≤ 100000，
// 超过会在运行时抛 NotSupportedError（本地 workerd 不报，线上才炸）。
describe('password hashing parameters', () => {
  test('stays within the Workers PBKDF2 iteration cap', () => {
    expect(PASSWORD_ITERATIONS).toBeLessThanOrEqual(100_000);
    expect(PASSWORD_ITERATIONS).toBeGreaterThanOrEqual(60_000);
  });
});
