import crypto from 'crypto';

const EPHEMERAL_RUNTIME_KEY = crypto.randomBytes(32);

function getSessionSigningKey(): Buffer {
  const envKey =
    process.env['SESSION_SECRET'] ||
    process.env['SQL_PASSWORD'] ||
    process.env['PGPASSWORD'] ||
    process.env['DATABASE_URL'];
  if (envKey) {
    return crypto.createHash('sha256').update(`vf-session:${envKey}`).digest();
  }
  return EPHEMERAL_RUNTIME_KEY;
}

function getIntegrationEncryptionKey(): Buffer {
  const envKey =
    process.env['INTEGRATION_ENCRYPTION_KEY'] ||
    process.env['SQL_PASSWORD'] ||
    process.env['PGPASSWORD'] ||
    process.env['SESSION_SECRET'] ||
    process.env['DATABASE_URL'];
  if (envKey) {
    return crypto.createHash('sha256').update(`vf-secrets:${envKey}`).digest();
  }
  return EPHEMERAL_RUNTIME_KEY;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export interface SessionTokenPayload {
  uid: string;
  userId: number;
  email: string;
  name: string;
  sid?: string;
  impersonatedBy?: number;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionTokenPayload, 'exp'>, ttlSeconds = 60 * 60 * 12): string {
  const fullPayload: SessionTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSigningKey()).update(encoded).digest('base64url');
  return `vf1.${encoded}.${sig}`;
}

export interface ClientSessionTokenPayload {
  kind: 'client_portal';
  partyId: number;
  orgId: number;
  email: string;
  partyName: string;
  exp: number;
}

export function signClientSessionToken(
  payload: Omit<ClientSessionTokenPayload, 'exp' | 'kind'>,
  ttlSeconds = 60 * 60 * 12,
): string {
  const fullPayload: ClientSessionTokenPayload = {
    ...payload,
    kind: 'client_portal',
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSigningKey()).update(encoded).digest('base64url');
  return `vfclient1.${encoded}.${sig}`;
}

export function verifyClientSessionToken(token: string): ClientSessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'vfclient1') return null;
  const encoded = parts[1];
  const sig = parts[2];
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSessionSigningKey()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ClientSessionTokenPayload;
    if (parsed.kind !== 'client_portal' || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'vf1') return null;
  const encoded = parts[1];
  const sig = parts[2];
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSessionSigningKey()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface PasswordResetTokenPayload {
  kind: 'password_reset';
  userId: number;
  email: string;
  pwFingerprint: string;
  exp: number;
}

export function passwordHashFingerprint(passwordHash: string): string {
  return crypto.createHash('sha256').update(passwordHash || 'empty').digest('hex').slice(0, 16);
}

export function signPasswordResetToken(
  payload: { userId: number; email: string; passwordHash: string },
  ttlSeconds = 60 * 30,
): string {
  const fullPayload: PasswordResetTokenPayload = {
    kind: 'password_reset',
    userId: payload.userId,
    email: payload.email.toLowerCase(),
    pwFingerprint: passwordHashFingerprint(payload.passwordHash),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSigningKey()).update(encoded).digest('base64url');
  return `vfpw1.${encoded}.${sig}`;
}

export function verifyPasswordResetToken(token: string): PasswordResetTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'vfpw1') return null;
  const encoded = parts[1];
  const sig = parts[2];
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSessionSigningKey()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as PasswordResetTokenPayload;
    if (parsed.kind !== 'password_reset' || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) return '';
  const key = getIntegrationEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(stored: string): string {
  if (!stored) return '';
  if (!stored.startsWith('enc1:')) return stored;
  const parts = stored.split(':');
  if (parts.length !== 4) return '';
  try {
    const iv = Buffer.from(parts[1]!, 'hex');
    const tag = Buffer.from(parts[2]!, 'hex');
    const data = Buffer.from(parts[3]!, 'hex');
    const key = getIntegrationEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(secret: string): string {
  if (!secret) return '';
  if (secret.length <= 4) return '••••';
  return `••••••••${secret.slice(-4)}`;
}
