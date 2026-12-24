import crypto from 'crypto';
import type { AuthUser } from '../src/types/travel';

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  phoneNumber?: string;
  photoUrl?: string;
  authProvider?: 'password' | 'google' | 'phone' | 'demo';
  firebaseUid?: string;
  passwordHash: string;
  isDemo: boolean;
  createdAt: string;
}

const SCRYPT_KEY_LEN = 64;
const SALT_BYTES = 16;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash || !storedHash.includes(':')) {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex || keyHex.length !== SCRYPT_KEY_LEN * 2) {
    return false;
  }
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function extractBearerToken(authHeader?: string | null): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

export function sanitizeUser(user: StoredUser): AuthUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phoneNumber: user.phoneNumber,
    photoUrl: user.photoUrl,
    authProvider: user.authProvider || (user.isDemo ? 'demo' : 'password'),
    isDemo: user.isDemo,
    createdAt: user.createdAt,
  };
}

export function canReadTrip(ownerUserId: string | undefined, user: AuthUser): boolean {
  return !ownerUserId || ownerUserId === user.id;
}

export function canModifyTrip(ownerUserId: string | undefined, user: AuthUser): boolean {
  if (ownerUserId) return ownerUserId === user.id;
  return user.isDemo;
}
