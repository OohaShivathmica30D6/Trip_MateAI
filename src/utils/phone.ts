export interface CountryDialCode {
  code: string;
  iso: string;
  label: string;
  placeholder: string;
}

export const COUNTRY_DIAL_CODES: CountryDialCode[] = [
  { code: '+91', iso: 'IN', label: 'India (+91)', placeholder: '98765 43210' },
  { code: '+1', iso: 'US', label: 'US / Canada (+1)', placeholder: '415 555 0199' },
  { code: '+44', iso: 'GB', label: 'United Kingdom (+44)', placeholder: '7700 900077' },
  { code: '+65', iso: 'SG', label: 'Singapore (+65)', placeholder: '8123 4567' },
  { code: '+81', iso: 'JP', label: 'Japan (+81)', placeholder: '90 1234 5678' },
  { code: '+971', iso: 'AE', label: 'UAE (+971)', placeholder: '50 123 4567' },
  { code: '+33', iso: 'FR', label: 'France (+33)', placeholder: '6 12 34 56 78' },
  { code: '+49', iso: 'DE', label: 'Germany (+49)', placeholder: '151 23456789' },
  { code: '+61', iso: 'AU', label: 'Australia (+61)', placeholder: '412 345 678' },
];

/**
 * Normalizes a dial code and raw national phone number into E.164 format.
 * Returns null if the combined number is clearly invalid.
 */
export function toE164Phone(dialCode: string, rawLocal: string): string | null {
  const cleanedDial = dialCode.trim().startsWith('+')
    ? `+${dialCode.replace(/\D/g, '')}`
    : `+${dialCode.replace(/\D/g, '')}`;
  const trimmed = rawLocal.trim();

  // If user pasted a full E.164 number directly, respect it.
  if (trimmed.startsWith('+')) {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) return null;
    return `+${digits}`;
  }

  let localDigits = trimmed.replace(/\D/g, '');
  // Strip single leading trunk zero for countries where callers often include it
  if (localDigits.startsWith('0') && localDigits.length > 7) {
    localDigits = localDigits.replace(/^0+/, '');
  }

  const dialDigits = cleanedDial.replace(/\D/g, '');
  if (!dialDigits || dialDigits.length > 4) return null;
  if (localDigits.length < 6 || localDigits.length > 12) return null;

  const totalDigits = dialDigits.length + localDigits.length;
  if (totalDigits < 8 || totalDigits > 15) return null;

  return `+${dialDigits}${localDigits}`;
}

export function isValidOtpCode(code: string): boolean {
  return /^\d{6}$/.test(code.trim());
}

export function sanitizeOtpInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export function maskPhoneNumber(e164: string): string {
  if (e164.length <= 6) return e164;
  const start = e164.slice(0, Math.min(4, e164.length - 4));
  const end = e164.slice(-4);
  const maskedLen = Math.max(2, e164.length - start.length - end.length);
  return `${start}${'•'.repeat(maskedLen)}${end}`;
}

export function mapFirebaseAuthError(err: unknown, context: 'google' | 'phone-send' | 'phone-verify'): string {
  const code =
    err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
      ? err.code
      : '';
  const hostname =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : 'this domain';

  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was cancelled before finishing.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return `Add "${hostname}" to Authorized domains in Firebase Console (Authentication → Settings) to enable this sign-in method.`;
    case 'auth/operation-not-allowed':
      return context === 'google'
        ? 'Google sign-in is not enabled in Firebase Console yet. Enable it under Authentication → Sign-in method.'
        : 'Phone sign-in is not enabled in Firebase Console yet. Enable Phone under Authentication → Sign-in method to send OTP codes.';
    case 'auth/billing-not-enabled':
      return 'Sending live SMS OTP codes requires Firebase Blaze billing, or you can configure test phone numbers under Authentication → Sign-in method → Phone.';
    case 'auth/invalid-phone-number':
      return 'Please enter a valid mobile number with the correct country code.';
    case 'auth/missing-phone-number':
      return 'Please enter your mobile number first.';
    case 'auth/invalid-verification-code':
      return 'That 6-digit OTP code does not match. Please double-check and try again.';
    case 'auth/code-expired':
    case 'auth/session-expired':
      return 'That OTP code has expired. Please request a new code.';
    case 'auth/too-many-requests':
      return 'Too many attempts from this device. Please wait a minute before trying again.';
    case 'auth/quota-exceeded':
      return 'SMS quota has been reached for this Firebase project. Try again later or use a configured test phone number.';
    case 'auth/captcha-check-failed':
    case 'auth/invalid-recaptcha-token':
    case 'auth/missing-recaptcha-token':
      return 'Security verification failed or expired. Please click Send OTP to try again.';
    case 'auth/invalid-app-credential':
    case 'auth/missing-app-credential':
      return 'Security verification could not be validated for this domain. Confirm this domain is allowlisted in Firebase Authentication settings and try again.';
    case 'auth/app-not-authorized':
      return `This app is not authorized for Phone Authentication on "${hostname}". Check Firebase Console → Authentication → Settings.`;
    case 'auth/network-request-failed':
      return 'Network error while reaching authentication servers. Please check your connection and retry.';
    default:
      if (err instanceof Error && err.message) {
        if (/already been rendered/i.test(err.message)) {
          return 'Security verification widget needed a reset. Please click Send OTP again.';
        }
        return context === 'google'
          ? `Google sign-in failed: ${err.message}`
          : context === 'phone-send'
          ? `Could not send OTP: ${err.message}`
          : `Could not verify OTP: ${err.message}`;
      }
      return 'Authentication failed. Please try again.';
  }
}
