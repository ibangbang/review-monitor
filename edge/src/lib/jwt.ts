import { SignJWT, jwtVerify } from 'jose';

const encoder = new TextEncoder();

export interface AccessTokenPayload {
  sub: string;
  email: string;
  type: 'access' | 'admin';
}

function key(secret: string): Uint8Array {
  return encoder.encode(secret);
}

export async function signAccessToken(
  userId: string,
  email: string,
  secret: string,
  ttlSeconds: number,
): Promise<{ token: string; expiresAt: string }> {
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  const token = await new SignJWT({ email, type: 'access' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + ttlSeconds)
    .sign(key(secret));
  return { token, expiresAt };
}

export async function signAdminToken(
  adminId: string,
  email: string,
  secret: string,
  ttlSeconds: number,
): Promise<{ token: string; expiresAt: string }> {
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  const token = await new SignJWT({ email, type: 'admin' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(adminId)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + ttlSeconds)
    .sign(key(secret));
  return { token, expiresAt };
}

export type VerifyResult =
  | { ok: true; payload: AccessTokenPayload }
  | { ok: false; reason: 'expired' | 'invalid' };

export async function verifyToken(
  token: string,
  secret: string,
  expectedType: 'access' | 'admin',
): Promise<VerifyResult> {
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
    if (
      !payload.sub ||
      payload.type !== expectedType ||
      typeof payload.email !== 'string'
    ) {
      return { ok: false, reason: 'invalid' };
    }
    return {
      ok: true,
      payload: { sub: payload.sub, email: payload.email, type: expectedType },
    };
  } catch (error) {
    const expired = error instanceof Error && error.name === 'JWTExpired';
    return { ok: false, reason: expired ? 'expired' : 'invalid' };
  }
}
