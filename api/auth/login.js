/**
 * POST /api/auth/login
 * Authenticates an admin using email and password, sets HttpOnly session cookie,
 * and returns admin metadata + CSRF token (kept in memory by frontend).
 */

import { getDb } from '../_lib/db.js';
import { COLLECTIONS, normalizeEmail, isValidEmail, serializeAdmin } from '../_lib/models.js';
import {
  verifyPassword,
  createSession,
  setSessionCookie,
  checkLoginRateLimit,
  recordFailedLogin,
  clearFailedLogins,
} from '../_lib/auth.js';
import {
  HttpError,
  assertMethod,
  readJsonBody,
  sendSuccess,
  handleApiError,
} from '../_lib/http.js';

export default async function handler(req, res) {
  try {
    assertMethod(req, ['POST']);

    const body = await readJsonBody(req);
    const email = normalizeEmail(body?.email);
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!email || !password) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Email and password are required.');
    }
    if (!isValidEmail(email)) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Please enter a valid email address.');
    }

    await checkLoginRateLimit(req, email);

    const db = await getDb();
    const admin = await db.collection(COLLECTIONS.ADMINS).findOne({ email });

    const passwordOk = admin ? verifyPassword(password, admin.passwordHash) : false;
    if (!admin || !passwordOk) {
      await recordFailedLogin(req, email);
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    await clearFailedLogins(req, email);
    const { rawToken, csrfToken, expiresAt } = await createSession(admin.id);
    setSessionCookie(req, res, rawToken);

    sendSuccess(res, {
      authenticated: true,
      admin: serializeAdmin(admin),
      csrfToken,
      expiresAt: expiresAt.toISOString(),
    });
  } catch (err) {
    handleApiError(res, err);
  }
}
