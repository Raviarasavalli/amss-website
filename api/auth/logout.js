/**
 * POST /api/auth/logout
 * Destroys the active server-side session and clears the HttpOnly cookie.
 */

import { requireAdmin, destroySession, clearSessionCookie } from '../_lib/auth.js';
import { assertMethod, sendSuccess, handleApiError } from '../_lib/http.js';

export default async function handler(req, res) {
  try {
    assertMethod(req, ['POST']);
    // Require valid CSRF token if an active session exists
    try {
      await requireAdmin(req, { requireCsrf: true });
    } catch (err) {
      // Allow logout to clear a stale/expired cookie without failing
      if (err.status !== 401) throw err;
    }

    await destroySession(req);
    clearSessionCookie(req, res);

    sendSuccess(res, { loggedOut: true });
  } catch (err) {
    handleApiError(res, err);
  }
}
