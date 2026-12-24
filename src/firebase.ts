import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function signInWithGooglePopup(): Promise<{ idToken: string; user: User }> {
  const credential = await signInWithPopup(auth, googleProvider);
  const idToken = await credential.user.getIdToken(true);
  return { idToken, user: credential.user };
}

interface GrecaptchaApi {
  render: (container: HTMLElement, parameters: Record<string, unknown>) => number;
  reset: (widgetId?: number) => void;
  getResponse: (widgetId?: number) => string;
  execute: (widgetId?: number) => void;
}

declare global {
  interface Window {
    grecaptcha?: GrecaptchaApi;
  }
}

export interface RecaptchaCallbacks {
  onSolved?: (token: string) => void;
  onExpired?: () => void;
  onError?: () => void;
}

interface ManagedRecaptchaState {
  verifier: RecaptchaVerifier | null;
  widgetId: number | null;
  hostEl: HTMLElement | null;
  mountEl: HTMLDivElement | null;
  initPromise: Promise<{ verifier: RecaptchaVerifier; widgetId: number }> | null;
  generation: number;
  callbacks: RecaptchaCallbacks;
}

const recaptchaState: ManagedRecaptchaState = {
  verifier: null,
  widgetId: null,
  hostEl: null,
  mountEl: null,
  initPromise: null,
  generation: 0,
  callbacks: {},
};

/**
 * Checks whether Google reCAPTCHA API script is already loaded in the document
 * to guard against duplicate script injections.
 */
export function isRecaptchaScriptLoaded(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  if (typeof window.grecaptcha?.render === 'function') {
    return true;
  }
  return Boolean(document.querySelector('script[src*="recaptcha/api.js"]'));
}

/**
 * Identifies reCAPTCHA widget-state errors (already rendered, stale widget ID,
 * or destroyed verifier) that warrant recreating a fresh mount node.
 */
export function isRecaptchaWidgetError(err: unknown): boolean {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : '';
  return /already been rendered|invalid recaptcha client id|verifier.*destroyed|has already been removed/i.test(
    message
  );
}

/**
 * Resets the currently rendered reCAPTCHA widget using its widget ID without
 * destroying or re-rendering it. Returns true if reset succeeded.
 */
export function resetRecaptchaWidget(): boolean {
  if (recaptchaState.widgetId === null) {
    return false;
  }
  try {
    if (typeof window !== 'undefined' && typeof window.grecaptcha?.reset === 'function') {
      window.grecaptcha.reset(recaptchaState.widgetId);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Returns true if the current reCAPTCHA widget already holds a response token.
 */
export function hasActiveRecaptchaResponse(): boolean {
  if (recaptchaState.widgetId === null) {
    return false;
  }
  try {
    if (typeof window !== 'undefined' && typeof window.grecaptcha?.getResponse === 'function') {
      return Boolean(window.grecaptcha.getResponse(recaptchaState.widgetId));
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Clears the active RecaptchaVerifier instance and removes its child mount node.
 * Firebase's clear() intentionally skips DOM cleanup for invisible widgets, so
 * removing our inner mount div guarantees future initializations always get a
 * pristine element.
 */
export function clearRecaptcha(expectedHostEl?: HTMLElement | null): void {
  if (expectedHostEl && recaptchaState.hostEl && recaptchaState.hostEl !== expectedHostEl) {
    return;
  }

  recaptchaState.generation += 1;

  if (recaptchaState.widgetId !== null) {
    try {
      window.grecaptcha?.reset(recaptchaState.widgetId);
    } catch {
      // Ignore reset errors if widget/iframe is already detached
    }
  }

  if (recaptchaState.verifier) {
    try {
      recaptchaState.verifier.clear();
    } catch {
      // Ignore cleanup errors from already-cleared or detached verifiers
    }
  }

  if (recaptchaState.mountEl) {
    try {
      recaptchaState.mountEl.remove();
    } catch {
      // Ignore DOM removal errors
    }
  }

  const host = expectedHostEl ?? recaptchaState.hostEl;
  if (host) {
    try {
      host.replaceChildren();
    } catch {
      // Ignore host cleanup errors
    }
  }

  recaptchaState.verifier = null;
  recaptchaState.widgetId = null;
  recaptchaState.hostEl = null;
  recaptchaState.mountEl = null;
  recaptchaState.initPromise = null;
}

/**
 * Waits briefly if a Google reCAPTCHA script tag is already present in the DOM
 * and still loading, so Firebase reuses the loaded window.grecaptcha instead of
 * injecting a duplicate script tag.
 */
async function waitForPendingRecaptchaScript(timeoutMs = 10000): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (typeof window.grecaptcha?.render === 'function') return;

  const existingScript = document.querySelector<HTMLScriptElement>(
    'script[src*="recaptcha/api.js"]'
  );
  if (!existingScript) return;

  await new Promise<void>((resolve) => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (typeof window.grecaptcha?.render === 'function' || Date.now() - started >= timeoutMs) {
        window.clearInterval(timer);
        resolve();
      }
    }, 100);
  });
}

/**
 * Ensures exactly one invisible RecaptchaVerifier is rendered inside hostEl.
 * Reuses the existing verifier and widget ID across retries and resends, and
 * shares in-flight initialization promises to prevent Strict Mode or rapid
 * double-click duplicate renders.
 */
export async function ensureRecaptchaVerifier(
  hostEl: HTMLElement,
  callbacks: RecaptchaCallbacks = {}
): Promise<{ verifier: RecaptchaVerifier; widgetId: number }> {
  // Always keep latest callbacks without recreating the widget.
  recaptchaState.callbacks = callbacks;

  // Reuse an already-rendered, connected verifier on the same host container.
  if (
    recaptchaState.verifier &&
    recaptchaState.widgetId !== null &&
    recaptchaState.hostEl === hostEl &&
    recaptchaState.mountEl?.isConnected
  ) {
    return { verifier: recaptchaState.verifier, widgetId: recaptchaState.widgetId };
  }

  // Share any in-flight render promise for the same host container.
  if (recaptchaState.initPromise && recaptchaState.hostEl === hostEl) {
    return recaptchaState.initPromise;
  }

  // Otherwise clear any stale instance before creating a fresh child mount node.
  clearRecaptcha();

  const currentGeneration = recaptchaState.generation;

  const initPromise = (async () => {
    await waitForPendingRecaptchaScript();
    if (recaptchaState.generation !== currentGeneration) {
      throw new Error('reCAPTCHA initialization was cancelled. Please try again.');
    }

    const mountEl = document.createElement('div');
    mountEl.dataset.recaptchaMount = String(currentGeneration);
    hostEl.replaceChildren(mountEl);

    const verifier = new RecaptchaVerifier(auth, mountEl, {
      size: 'invisible',
      callback: (token: string) => {
        if (recaptchaState.generation !== currentGeneration) return;
        recaptchaState.callbacks.onSolved?.(token);
      },
      'expired-callback': () => {
        if (recaptchaState.generation !== currentGeneration) return;
        resetRecaptchaWidget();
        recaptchaState.callbacks.onExpired?.();
      },
      'error-callback': () => {
        if (recaptchaState.generation !== currentGeneration) return;
        resetRecaptchaWidget();
        recaptchaState.callbacks.onError?.();
      },
    });

    recaptchaState.verifier = verifier;
    recaptchaState.hostEl = hostEl;
    recaptchaState.mountEl = mountEl;

    const widgetId = await verifier.render();
    if (recaptchaState.generation !== currentGeneration) {
      try {
        verifier.clear();
      } catch {
        // Ignore stale cleanup error
      }
      try {
        mountEl.remove();
      } catch {
        // Ignore stale DOM error
      }
      throw new Error('reCAPTCHA initialization was cancelled. Please try again.');
    }
    recaptchaState.widgetId = widgetId;
    recaptchaState.initPromise = null;
    return { verifier, widgetId };
  })().catch((err) => {
    if (recaptchaState.generation === currentGeneration) {
      clearRecaptcha(hostEl);
    }
    throw err;
  });

  recaptchaState.initPromise = initPromise;
  return initPromise;
}

export async function requestPhoneOtp(
  phoneE164: string,
  verifier: RecaptchaVerifier
): Promise<ConfirmationResult> {
  return signInWithPhoneNumber(auth, phoneE164, verifier);
}

export async function confirmPhoneOtp(
  confirmation: ConfirmationResult,
  code: string
): Promise<{ idToken: string; user: User }> {
  const credential = await confirmation.confirm(code.trim());
  const idToken = await credential.user.getIdToken(true);
  return { idToken, user: credential.user };
}

export async function signOutFirebase(): Promise<void> {
  if (auth.currentUser) {
    await signOut(auth).catch(() => undefined);
  }
}
