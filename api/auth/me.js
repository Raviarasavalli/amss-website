/**
 * GET /api/auth/me
 * Returns current authentication status, safe admin profile, and CSRF token.
 */

import { getActiveSession } from '../_lib/auth.js';
import { assertMethod, sendSuccess, handleApiError } from '../_lib/http.js';

export default async function handler(req, res) {
  try {
    assertMethod(req, ['GET']);
    const active = await getActiveSession(req);

    if (!active) {
      return sendSuccess(res, {
        authenticated: false,
        admin: null,
        csrfToken: null,
      });
    }

    return sendSuccess(res, {
      authenticated: true,
      admin: active.admin,
      csrfToken: active.csrfToken,
    });
  } catch (err) {
    handleApiError(res, err);
  }
}
