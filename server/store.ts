import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { INITIAL_DEMO_TRIPS } from '../src/data/demoTrips';
import { INITIAL_ENTITY_REVIEWS, INITIAL_FEEDBACK } from '../src/data/travelContent';
import type {
  AuthUser,
  ChatMessage,
  EntityReview,
  FeedbackEntry,
  TripPlan,
  UserPreferences,
} from '../src/types/travel';
import {
  canReadTrip,
  generateSessionToken,
  hashSessionToken,
  normalizeEmail,
  sanitizeUser,
  type StoredUser,
} from './auth';

interface SessionRecord {
  userId: string;
  createdAt: string;
  expiresAt: string;
}

interface DatabaseShape {
  trips: TripPlan[];
  preferences: UserPreferences;
  userPreferences: Record<string, UserPreferences>;
  users: StoredUser[];
  sessions: Record<string, SessionRecord>;
  reviews: EntityReview[];
  feedback: FeedbackEntry[];
  chatHistory: Record<string, ChatMessage[]>;
  updatedAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'tripmate.json');
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DEMO_USER_ID = 'demo-traveler';
const DEMO_USER_EMAIL = 'demo@tripmate.ai';

const DEFAULT_PREFERENCES: UserPreferences = {
  name: 'Aarav Sharma',
  email: 'demo@tripmate.ai',
  defaultOrigin: 'Bangalore',
  preferredCurrency: 'INR',
  distanceUnit: 'km',
  language: 'en',
  defaultPace: 'moderate',
  defaultTier: 'balanced',
  dietary: ['Vegetarian'],
  accessibility: '',
  passportNationality: 'India',
  preferLiveApis: true,
  theme: 'light',
};

let memoryDb: DatabaseShape | null = null;

function ensureLoaded(): DatabaseShape {
  if (memoryDb) return memoryDb;
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<DatabaseShape>;
      if (parsed && Array.isArray(parsed.trips) && parsed.trips.length > 0) {
        memoryDb = {
          trips: parsed.trips,
          preferences: { ...DEFAULT_PREFERENCES, ...(parsed.preferences || {}) },
          userPreferences: parsed.userPreferences && typeof parsed.userPreferences === 'object' ? parsed.userPreferences : {},
          users: Array.isArray(parsed.users) ? parsed.users : [],
          sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
          reviews: Array.isArray(parsed.reviews) && parsed.reviews.length > 0 ? parsed.reviews : INITIAL_ENTITY_REVIEWS.map((r) => ({ ...r })),
          feedback: Array.isArray(parsed.feedback) && parsed.feedback.length > 0 ? parsed.feedback : INITIAL_FEEDBACK.map((f) => ({ ...f })),
          chatHistory: parsed.chatHistory && typeof parsed.chatHistory === 'object' ? parsed.chatHistory : {},
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
        return memoryDb;
      }
    }
  } catch {
    // Fall through to clean seed
  }
  memoryDb = {
    trips: INITIAL_DEMO_TRIPS.map((t) => structuredClone(t)),
    preferences: { ...DEFAULT_PREFERENCES },
    userPreferences: {},
    users: [],
    sessions: {},
    reviews: INITIAL_ENTITY_REVIEWS.map((r) => ({ ...r })),
    feedback: INITIAL_FEEDBACK.map((f) => ({ ...f })),
    chatHistory: {},
    updatedAt: new Date().toISOString(),
  };
  persist();
  return memoryDb;
}

function persist(): void {
  if (!memoryDb) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    memoryDb.updatedAt = new Date().toISOString();
    const tmp = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(memoryDb, null, 2), 'utf-8');
    fs.renameSync(tmp, DB_FILE);
  } catch {
    // Non-fatal in read-only environments; keep in-memory state intact
  }
}

export function listTrips(): TripPlan[] {
  return ensureLoaded().trips;
}

export function listTripsForUser(user: AuthUser): TripPlan[] {
  return ensureLoaded().trips.filter((t) => canReadTrip(t.ownerUserId, user));
}

export function getTripById(id: string): TripPlan | undefined {
  return ensureLoaded().trips.find((t) => t.id === id);
}

export function getTripByShareToken(token: string): TripPlan | undefined {
  const normalized = token.trim().toLowerCase();
  return ensureLoaded().trips.find(
    (t) => (t.shareToken && t.shareToken.toLowerCase() === normalized) || t.id.toLowerCase() === normalized
  );
}

export function saveTrip(trip: TripPlan): TripPlan {
  const db = ensureLoaded();
  const idx = db.trips.findIndex((t) => t.id === trip.id);
  const nextTrip: TripPlan = {
    ...trip,
    shareToken: trip.shareToken || `tm-${trip.id.slice(-6)}-${crypto.randomBytes(2).toString('hex')}`,
    updatedAt: new Date().toISOString(),
  };
  if (idx >= 0) {
    db.trips[idx] = nextTrip;
  } else {
    db.trips.unshift(nextTrip);
  }
  persist();
  return nextTrip;
}

export function deleteTrip(id: string): boolean {
  const db = ensureLoaded();
  const before = db.trips.length;
  db.trips = db.trips.filter((t) => t.id !== id);
  if (db.trips.length !== before) {
    persist();
    return true;
  }
  return false;
}

export function duplicateTrip(id: string, ownerUserId?: string): TripPlan | null {
  const source = getTripById(id);
  if (!source) return null;
  const now = new Date().toISOString();
  const copy: TripPlan = {
    ...structuredClone(source),
    id: `trip-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    title: `${source.title} (Copy)`,
    shareToken: `tm-${crypto.randomBytes(4).toString('hex')}`,
    ownerUserId,
    createdAt: now,
    updatedAt: now,
  };
  return saveTrip(copy);
}

export function getPreferences(userId?: string): UserPreferences {
  const db = ensureLoaded();
  if (userId && db.userPreferences[userId]) {
    return db.userPreferences[userId];
  }
  return db.preferences;
}

export function updatePreferences(partial: Partial<UserPreferences>, userId?: string): UserPreferences {
  const db = ensureLoaded();
  const base = userId && db.userPreferences[userId] ? db.userPreferences[userId] : db.preferences;
  const next: UserPreferences = { ...base, ...partial };
  if (userId) {
    db.userPreferences[userId] = next;
  } else {
    db.preferences = next;
  }
  persist();
  return next;
}

// Users & Sessions
export function findUserByEmail(email: string): StoredUser | undefined {
  const normalized = normalizeEmail(email);
  return ensureLoaded().users.find((u) => u.email === normalized);
}

export function findUserById(id: string): StoredUser | undefined {
  return ensureLoaded().users.find((u) => u.id === id);
}

export function createUser(input: { name: string; email: string; passwordHash: string }): AuthUser {
  const db = ensureLoaded();
  const now = new Date().toISOString();
  const normalized = normalizeEmail(input.email);
  const stored: StoredUser = {
    id: `user-${crypto.randomBytes(8).toString('hex')}`,
    name: input.name.trim(),
    email: normalized,
    authProvider: 'password',
    passwordHash: input.passwordHash,
    isDemo: false,
    createdAt: now,
  };
  db.users.push(stored);
  db.userPreferences[stored.id] = {
    ...DEFAULT_PREFERENCES,
    name: stored.name,
    email: stored.email,
  };
  persist();
  return sanitizeUser(stored);
}

export function findOrCreateFirebaseUser(input: {
  firebaseUid: string;
  provider: 'google' | 'phone';
  name: string;
  email: string;
  phoneNumber?: string;
  photoUrl?: string;
}): AuthUser {
  const db = ensureLoaded();
  const normalizedEmail = input.email ? normalizeEmail(input.email) : '';

  let user = db.users.find((u) => u.firebaseUid === input.firebaseUid);
  if (!user && normalizedEmail) {
    user = db.users.find((u) => !u.isDemo && u.email && u.email === normalizedEmail);
  }
  if (!user && input.phoneNumber) {
    user = db.users.find((u) => !u.isDemo && u.phoneNumber === input.phoneNumber);
  }

  if (user) {
    user.firebaseUid = input.firebaseUid;
    if (!user.authProvider) user.authProvider = input.provider;
    if (input.photoUrl && !user.photoUrl) user.photoUrl = input.photoUrl;
    if (input.phoneNumber && !user.phoneNumber) user.phoneNumber = input.phoneNumber;
    if (normalizedEmail && !user.email) user.email = normalizedEmail;
    persist();
    return sanitizeUser(user);
  }

  const now = new Date().toISOString();
  const stored: StoredUser = {
    id: `user-${crypto.randomBytes(8).toString('hex')}`,
    name: input.name.trim() || 'Traveler',
    email: normalizedEmail,
    phoneNumber: input.phoneNumber,
    photoUrl: input.photoUrl,
    authProvider: input.provider,
    firebaseUid: input.firebaseUid,
    // Federated Google / Phone users cannot sign in via password route.
    passwordHash: '',
    isDemo: false,
    createdAt: now,
  };
  db.users.push(stored);
  db.userPreferences[stored.id] = {
    ...DEFAULT_PREFERENCES,
    name: stored.name,
    email: stored.email,
  };
  persist();
  return sanitizeUser(stored);
}

export function getOrCreateDemoUser(): AuthUser {
  const db = ensureLoaded();
  const existing = db.users.find((u) => u.id === DEMO_USER_ID);
  if (existing) {
    return sanitizeUser(existing);
  }
  const now = new Date().toISOString();
  // Demo user intentionally has an empty passwordHash so password login cannot authenticate it.
  const demoUser: StoredUser = {
    id: DEMO_USER_ID,
    name: 'Demo Traveler',
    email: DEMO_USER_EMAIL,
    authProvider: 'demo',
    passwordHash: '',
    isDemo: true,
    createdAt: now,
  };
  db.users.push(demoUser);
  if (!db.userPreferences[DEMO_USER_ID]) {
    db.userPreferences[DEMO_USER_ID] = {
      ...DEFAULT_PREFERENCES,
      name: 'Demo Traveler',
      email: DEMO_USER_EMAIL,
    };
  }
  persist();
  return sanitizeUser(demoUser);
}

export function createSession(userId: string): { token: string; expiresAt: string } {
  const db = ensureLoaded();
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_TTL_MS).toISOString();
  db.sessions[tokenHash] = {
    userId,
    createdAt: new Date(now).toISOString(),
    expiresAt,
  };
  persist();
  return { token, expiresAt };
}

export function getSessionUser(rawToken: string | null): AuthUser | null {
  if (!rawToken) return null;
  const db = ensureLoaded();
  const tokenHash = hashSessionToken(rawToken);
  const record = db.sessions[tokenHash];
  if (!record) return null;
  if (Date.parse(record.expiresAt) <= Date.now()) {
    delete db.sessions[tokenHash];
    persist();
    return null;
  }
  const user = db.users.find((u) => u.id === record.userId);
  if (!user) {
    delete db.sessions[tokenHash];
    persist();
    return null;
  }
  return sanitizeUser(user);
}

export function deleteSession(rawToken: string | null): boolean {
  if (!rawToken) return false;
  const db = ensureLoaded();
  const tokenHash = hashSessionToken(rawToken);
  if (tokenHash in db.sessions) {
    delete db.sessions[tokenHash];
    persist();
    return true;
  }
  return false;
}

// Reviews (Hotels & Transport)
export function listReviews(targetType?: string, targetId?: string): EntityReview[] {
  const all = ensureLoaded().reviews;
  return all.filter((r) => {
    if (targetType && r.targetType !== targetType) return false;
    if (targetId && r.targetId !== targetId) return false;
    return true;
  });
}

export function addReview(review: Omit<EntityReview, 'id' | 'createdAt' | 'isSample'>): EntityReview {
  const db = ensureLoaded();
  const next: EntityReview = {
    ...review,
    id: `rev-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    createdAt: new Date().toISOString().slice(0, 10),
    isSample: false,
  };
  db.reviews.unshift(next);
  persist();
  return next;
}

// User Feedback
export function listFeedback(): FeedbackEntry[] {
  return ensureLoaded().feedback;
}

export function addFeedback(entry: Omit<FeedbackEntry, 'id' | 'createdAt'>): FeedbackEntry {
  const db = ensureLoaded();
  const next: FeedbackEntry = {
    ...entry,
    id: `fb-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    createdAt: new Date().toISOString().slice(0, 10),
  };
  db.feedback.unshift(next);
  persist();
  return next;
}

// AI Assistant Chat History
export function getChatHistory(scopeKey: string): ChatMessage[] {
  const list = ensureLoaded().chatHistory[scopeKey];
  return Array.isArray(list) ? list : [];
}

export function saveChatHistory(scopeKey: string, messages: ChatMessage[]): ChatMessage[] {
  const db = ensureLoaded();
  const trimmed = messages.slice(-40);
  db.chatHistory[scopeKey] = trimmed;
  persist();
  return trimmed;
}

export function clearChatHistory(scopeKey: string): void {
  const db = ensureLoaded();
  delete db.chatHistory[scopeKey];
  persist();
}
