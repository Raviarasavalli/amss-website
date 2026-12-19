/**
 * POST /api/admin/cloudinary-sign
 * Generates a short-lived signed upload payload for Cloudinary direct uploads.
 *
 * Security:
 * - Protected by requireAdmin + CSRF token verification.
 * - Reads CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET
 *   strictly from server-side environment variables.
 * - Never returns CLOUDINARY_API_SECRET to the client.
 * - Restricts target folders to an explicit allowlist.
 */

import { v2 as cloudinary } from 'cloudinary';
import { requireAdmin } from '../_lib/auth.js';
import {
  HttpError,
  assertMethod,
  readJsonBody,
  sendSuccess,
  handleApiError,
} from '../_lib/http.js';

const ALLOWED_FOLDERS = {
  activities: 'amss/activities',
  team: 'amss/team',
};

function readCloudinaryConfig() {
  const urlStr = process.env.CLOUDINARY_URL?.trim();
  if (urlStr) {
    try {
      const parsed = new URL(urlStr);
      if (parsed.protocol === 'cloudinary:' && parsed.hostname && parsed.username && parsed.password) {
        return {
          cloudName: parsed.hostname,
          apiKey: decodeURIComponent(parsed.username),
          apiSecret: decodeURIComponent(parsed.password),
        };
      }
    } catch {
      // Fall through to validation error
    }
    throw new HttpError(
      500,
      'CLOUDINARY_CONFIG_INVALID',
      'CLOUDINARY_URL is invalid. Expected format: cloudinary://<api_key>:<api_secret>@<cloud_name>.'
    );
  }

  return {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME?.trim(),
    apiKey: process.env.CLOUDINARY_API_KEY?.trim(),
    apiSecret: process.env.CLOUDINARY_API_SECRET?.trim(),
  };
}

export default async function handler(req, res) {
  try {
    assertMethod(req, ['POST']);
    await requireAdmin(req, { requireCsrf: true });

    const { cloudName, apiKey, apiSecret } = readCloudinaryConfig();

    if (!cloudName || !apiKey || !apiSecret) {
      throw new HttpError(
        500,
        'CLOUDINARY_NOT_CONFIGURED',
        'Cloudinary is not configured on the server. Set CLOUDINARY_URL (or CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET).'
      );
    }

    const body = await readJsonBody(req);
    const key = String(body?.folder || 'activities').trim().toLowerCase();
    const folder = ALLOWED_FOLDERS[key];
    if (!folder) {
      throw new HttpError(400, 'INVALID_FOLDER', 'Upload folder must be "activities" or "team".');
    }

    const timestamp = Math.round(Date.now() / 1000);
    const paramsToSign = {
      folder,
      timestamp,
    };

    const signature = cloudinary.utils.api_sign_request(paramsToSign, apiSecret);

    sendSuccess(res, {
      cloudName,
      apiKey,
      timestamp,
      folder,
      signature,
    });
  } catch (err) {
    handleApiError(res, err);
  }
}
