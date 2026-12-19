/**
 * Secure admin authentication, password hashing (scrypt), server-side sessions,
 * HttpOnly cookies, CSRF protection, and MongoDB-backed login rate limiting.
 */

import crypto from 'node:crypto';
import { getDb } from './db.js';
import { COLLECTIONS, serializeAdmin, normalizeEmail } from './models.js';
import {
  HttpError,
  parseCookies,
  buildSetCookie,
  appendSetCookie,
  getClientIp,
  isHttpsRequest,
} from './http.js';

export const SESSION_COOKIE_NAME = 'amss_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 hours
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RATE_LIMIT_MAX_ATTEMPTS = 5;

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 };

// ── Password hashing (Node built-in crypto.scrypt) ───────────────────────────

export function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_PARAMS.keylen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
  });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hexHash] = parts;
  let storedBuffer;
  try {
    storedBuffer = Buffer.from(hexHash, 'hex');
  } catch {
    return false;
  }
  const derived = crypto.scryptSync(password, salt, storedBuffer.length, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
  });
  if (derived.length !== storedBuffer.length) return false;
  return crypto.timingSafeEqual(derived, storedBuffer);
}

// ── Token hashing & timing-safe comparison ───────────────────────────────────

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function safeEqualString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// ── Login rate limiting (MongoDB-backed for serverless consistency) ──────────

function makeRateKeys(ip, email) {
  const keys = [`ip:${ip || 'unknown'}`];
  const normalized = normalizeEmail(email);
  if (normalized) keys.push(`email:${normalized}`);
  return keys;
}

export async function checkLoginRateLimit(req, email) {
  const db = await getDb();
  const col = db.collection(COLLECTIONS.LOGIN_ATTEMPTS);
  const now = Date.now();
  const ip = getClientIp(req);
  const keys = makeRateKeys(ip, email);

  for (const key of keys) {
    const record = await col.findOne({ key });
    if (!record) continue;
    const resetTime = record.resetAt instanceof Date ? record.resetAt.getTime() : Number(record.resetAt || 0);
    if (resetTime > now && (record.count || 0) >= RATE_LIMIT_MAX_ATTEMPTS) {
      const retryAfterSeconds = Math.max(1, Math.ceil((resetTime - now) / 1000));
      throw new HttpError(
        429,
        'TOO_MANY_ATTEMPTS',
        `Too many failed login attempts. Please wait ${Math.ceil(retryAfterSeconds / 60)} minute(s) before trying again.`,
        { retryAfterSeconds }
      );
    }
  }
}

export async function recordFailedLogin(req, email) {
  const db = await getDb();
  const col = db.collection(COLLECTIONS.LOGIN_ATTEMPTS);
  const now = Date.now();
  const ip = getClientIp(req);
  const keys = makeRateKeys(ip, email);

  for (const key of keys) {
    const existing = await col.findOne({ key });
    const resetTime = existing?.resetAt instanceof Date
      ? existing.resetAt.getTime()
      : Number(existing?.resetAt || 0);

    if (!existing || resetTime <= now) {
      await col.updateOne(
        { key },
        {
          $set: {
            key,
            count: 1,
            resetAt: new Date(now + RATE_LIMIT_WINDOW_MS),
            updatedAt: new Date(now),
          },
        },
        { upsert: true }
      );
    } else {
      await col.updateOne(
        { key },
        {
          $inc: { count: 1 },
          $set: { updatedAt: new Date(now) },
        }
      );
    }
  }
}

export async function clearFailedLogins(req, email) {
  const db = await getDb();
  const col = db.collection(COLLECTIONS.LOGIN_ATTEMPTS);
  const ip = getClientIp(req);
  const keys = makeRateKeys(ip, email);
  for (const key of keys) {
    await col.deleteOne({ key });
  }
}

// ── Cookie helpers ───────────────────────────────────────────────────────────

function shouldUseSecureCookie(req) {
  if (process.env.NODE_ENV === 'production') return true;
  return isHttpsRequest(req);
}

export function setSessionCookie(req, res, rawToken) {
  const cookie = buildSetCookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: shouldUseSecureCookie(req),
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
  appendSetCookie(res, cookie);
}

export function clearSessionCookie(req, res) {
  const cookie = buildSetCookie(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: shouldUseSecureCookie(req),
    sameSite: 'Lax',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });
  appendSetCookie(res, cookie);
}

// ── Session lifecycle ────────────────────────────────────────────────────────

export async function createSession(adminId) {
  const db = await getDb();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const csrfToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);

  await db.collection(COLLECTIONS.SESSIONS).insertOne({
    tokenHash,
    adminId,
    csrfToken,
    createdAt: now,
    lastActiveAt: now,
    expiresAt,
  });

  return { rawToken, csrfToken, expiresAt };
}

export async function getActiveSession(req) {
  const cookies = parseCookies(req);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;

  const tokenHash = sha256Hex(rawToken);
  const db = await getDb();
  const session = await db.collection(COLLECTIONS.SESSIONS).findOne({ tokenHash });
  if (!session) return null;

  const expiresMs = session.expiresAt instanceof Date
    ? session.expiresAt.getTime()
    : Number(new Date(session.expiresAt).getTime());

  if (!expiresMs || expiresMs <= Date.now()) {
    await db.collection(COLLECTIONS.SESSIONS).deleteOne({ tokenHash });
    return null;
  }

  const admin = await db.collection(COLLECTIONS.ADMINS).findOne({ id: session.adminId });
  if (!admin) {
    await db.collection(COLLECTIONS.SESSIONS).deleteOne({ tokenHash });
    return null;
  }

  return {
    session,
    admin: serializeAdmin(admin),
    csrfToken: session.csrfToken,
  };
}

export async function destroySession(req) {
  const cookies = parseCookies(req);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return;

  const tokenHash = sha256Hex(rawToken);
  const db = await getDb();
  await db.collection(COLLECTIONS.SESSIONS).deleteOne({ tokenHash });
}

// ── Route guard ──────────────────────────────────────────────────────────────

export function verifyCsrfToken(req, session) {
  const headerToken = req.headers?.['x-csrf-token'];
  const provided = Array.isArray(headerToken) ? headerToken[0] : headerToken;
  if (!provided || !session?.csrfToken || !safeEqualString(String(provided), session.csrfToken)) {
    throw new HttpError(
      403,
      'CSRF_INVALID',
      'Invalid or missing security token. Please refresh the page and try again.'
    );
  }
}

export async function requireAdmin(req, { requireCsrf = false } = {}) {
  const active = await getActiveSession(req);
  if (!active) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required. Please log in.');
  }
  if (requireCsrf) {
    verifyCsrfToken(req, active.session);
  }
  return active;
}
