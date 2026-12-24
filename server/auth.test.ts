import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canModifyTrip,
  canReadTrip,
  extractBearerToken,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  normalizeEmail,
  sanitizeUser,
  verifyPassword,
} from './auth';

describe('server auth helpers', () => {
  it('hashes and verifies passwords with unique random salts', () => {
    const h1 = hashPassword('CorrectHorseBattery9!');
    const h2 = hashPassword('CorrectHorseBattery9!');
    assert.notEqual(h1, h2);
    assert.equal(verifyPassword('CorrectHorseBattery9!', h1), true);
    assert.equal(verifyPassword('WrongPassword!', h1), false);
    assert.equal(verifyPassword('CorrectHorseBattery9!', ''), false);
    assert.equal(verifyPassword('', h1), false);
    assert.equal(verifyPassword('anything', 'invalid-hash'), false);
  });

  it('generates high-entropy session tokens and deterministic hashes', () => {
    const t1 = generateSessionToken();
    const t2 = generateSessionToken();
    assert.notEqual(t1, t2);
    assert.equal(t1.length, 64);
    assert.equal(hashSessionToken(t1), hashSessionToken(t1));
    assert.notEqual(hashSessionToken(t1), t1);
  });

  it('extracts Bearer token safely and sanitizes user payload', () => {
    assert.equal(extractBearerToken('Bearer abc123'), 'abc123');
    assert.equal(extractBearerToken('bearer xyz_9'), 'xyz_9');
    assert.equal(extractBearerToken('Basic abc123'), null);
    assert.equal(extractBearerToken(undefined), null);
    assert.equal(normalizeEmail('  User@Example.COM '), 'user@example.com');

    const safe = sanitizeUser({
      id: 'u1',
      name: 'Maya',
      email: 'maya@example.com',
      passwordHash: 'secret-salt:secret-hash',
      isDemo: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    assert.equal('passwordHash' in safe, false);
    assert.equal(safe.email, 'maya@example.com');
  });

  it('enforces trip read and write ownership rules', () => {
    const member = { id: 'u1', name: 'Maya', email: 'maya@example.com', isDemo: false, createdAt: '' };
    const other = { id: 'u2', name: 'Raj', email: 'raj@example.com', isDemo: false, createdAt: '' };
    const demo = { id: 'demo-user', name: 'Demo', email: 'demo@tripmate.ai', isDemo: true, createdAt: '' };

    assert.equal(canReadTrip(undefined, member), true);
    assert.equal(canReadTrip('u1', member), true);
    assert.equal(canReadTrip('u1', other), false);

    assert.equal(canModifyTrip('u1', member), true);
    assert.equal(canModifyTrip('u1', other), false);
    assert.equal(canModifyTrip(undefined, demo), true);
    assert.equal(canModifyTrip(undefined, member), false);
  });
});
