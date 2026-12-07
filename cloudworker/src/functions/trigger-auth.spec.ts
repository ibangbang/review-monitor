import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { resolveInternalEvent } from './trigger-auth';

const SECRET = 'test-secret';

function sign(body: string, timestamp: string): string {
  return createHmac('sha256', SECRET).update(`${timestamp}.${body}`).digest('hex');
}

describe('resolveInternalEvent', () => {
  it('passes through direct invocations without HTTP headers', () => {
    expect(resolveInternalEvent({ taskId: 't1' }, SECRET)).toEqual({ taskId: 't1' });
    expect(resolveInternalEvent('{"taskId":"t2"}', SECRET)).toEqual({ taskId: 't2' });
  });

  it('accepts a signed HTTP event and returns its parsed body', () => {
    const body = JSON.stringify({ taskId: 't3' });
    const timestamp = '1700000000000';
    const event = {
      httpMethod: 'POST',
      headers: { 'x-internal-timestamp': timestamp, 'x-internal-signature': sign(body, timestamp) },
      body,
    };
    expect(resolveInternalEvent(event, SECRET, 1700000000000)).toEqual({ taskId: 't3' });
  });

  it('decodes base64 HTTP bodies before verification', () => {
    const body = JSON.stringify({ outboxId: 'o1' });
    const timestamp = '1700000000000';
    const event = {
      headers: { 'x-internal-timestamp': timestamp, 'x-internal-signature': sign(body, timestamp) },
      body: Buffer.from(body, 'utf8').toString('base64'),
      isBase64Encoded: true,
    };
    expect(resolveInternalEvent(event, SECRET, 1700000000000)).toEqual({ outboxId: 'o1' });
  });

  it('rejects unsigned, tampered or stale HTTP events', () => {
    const body = JSON.stringify({ taskId: 't4' });
    const timestamp = '1700000000000';
    const signature = sign(body, timestamp);
    const headers = { 'x-internal-timestamp': timestamp, 'x-internal-signature': signature };

    expect(() => resolveInternalEvent({ headers: {}, body }, SECRET, 1700000000000)).toThrow(
      'INTERNAL_SIGNATURE_INVALID',
    );
    expect(() =>
      resolveInternalEvent({ headers, body: JSON.stringify({ taskId: 't5' }) }, SECRET, 1700000000000),
    ).toThrow('INTERNAL_SIGNATURE_INVALID');
    expect(() => resolveInternalEvent({ headers, body }, SECRET, 1700000600000)).toThrow(
      'INTERNAL_SIGNATURE_INVALID',
    );
    expect(() => resolveInternalEvent({ headers, body }, '', 1700000000000)).toThrow(
      'INTERNAL_SIGNATURE_INVALID',
    );
  });
});
