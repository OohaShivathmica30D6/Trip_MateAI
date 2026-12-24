import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isValidOtpCode,
  mapFirebaseAuthError,
  maskPhoneNumber,
  sanitizeOtpInput,
  toE164Phone,
} from './phone';

describe('phone and OTP helpers', () => {
  it('normalizes valid national and E.164 numbers cleanly', () => {
    assert.equal(toE164Phone('+91', '98765 43210'), '+919876543210');
    assert.equal(toE164Phone('+91', '09876543210'), '+919876543210');
    assert.equal(toE164Phone('+1', '(415) 555-0199'), '+14155550199');
    assert.equal(toE164Phone('+91', '+44 7700 900077'), '+447700900077');
    assert.equal(toE164Phone('+91', '12345'), null);
    assert.equal(toE164Phone('+91', 'abc'), null);
    assert.equal(toE164Phone('+1', '1234567890123456'), null);
  });

  it('validates and sanitizes 6-digit OTP codes', () => {
    assert.equal(sanitizeOtpInput('12a3-45678'), '123456');
    assert.equal(isValidOtpCode('123456'), true);
    assert.equal(isValidOtpCode(' 004321 '), true);
    assert.equal(isValidOtpCode('12345'), false);
    assert.equal(isValidOtpCode('12345a'), false);
  });

  it('masks middle digits of phone numbers', () => {
    assert.equal(maskPhoneNumber('+919876543210'), '+919•••••3210');
    assert.equal(maskPhoneNumber('+14155550199'), '+141••••0199');
  });

  it('maps Firebase error codes to helpful user-facing messages', () => {
    assert.match(
      mapFirebaseAuthError({ code: 'auth/invalid-verification-code' }, 'phone-verify'),
      /6-digit OTP/i
    );
    assert.match(
      mapFirebaseAuthError({ code: 'auth/operation-not-allowed' }, 'phone-send'),
      /Firebase Console/i
    );
    assert.match(
      mapFirebaseAuthError({ code: 'auth/popup-closed-by-user' }, 'google'),
      /cancelled/i
    );
    assert.match(
      mapFirebaseAuthError({ code: 'auth/captcha-check-failed' }, 'phone-send'),
      /security verification/i
    );
    assert.match(
      mapFirebaseAuthError({ code: 'auth/invalid-recaptcha-token' }, 'phone-send'),
      /expired/i
    );
    assert.match(
      mapFirebaseAuthError(
        new Error('reCAPTCHA has already been rendered in this element.'),
        'phone-send'
      ),
      /widget needed a reset/i
    );
  });
});
