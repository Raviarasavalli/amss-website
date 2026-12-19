/**
 * GET  /api/activities  (public)  — returns published activities in display order
 * POST /api/activities  (admin)   — creates a new activity
 */

import crypto from 'node:crypto';
import { getDb } from '../_lib/db.js';
import { requireAdmin } from '../_lib/auth.js';
import {
  COLLECTIONS,
  serializeActivity,
  validateActivityPayload,
  slugifyId,
} from '../_lib/models.js';
import {
  assertMethod,
  readJsonBody,
  sendSuccess,
  handleApiError,
} from '../_lib/http.js';

export default async function handler(req, res) {
  try {
    const method = assertMethod(req, ['GET', 'POST']);
    const db = await getDb();
    const col = db.collection(COLLECTIONS.ACTIVITIES);

    if (method === 'GET') {
      const docs = await col
        .find({ isDeleted: { $ne: true } })
        .sort({ displayOrder: 1, createdAt: -1 })
        .toArray();
      return sendSuccess(res, docs.map(serializeActivity), 200, { total: docs.length });
    }

    // POST requires authenticated admin + CSRF token
    await requireAdmin(req, { requireCsrf: true });
    const body = await readJsonBody(req);
    const validated = validateActivityPayload(body, { partial: false });

    let id = body.id ? slugifyId(body.id, 'activity') : slugifyId(validated.title, 'activity');
    const existing = await col.findOne({ id });
    if (existing) {
      id = `${id}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const now = new Date().toISOString();
    const doc = {
      id,
      ...validated,
      isDeleted: false,
      adminModified: true,
      createdAt: now,
      updatedAt: now,
    };

    await col.insertOne(doc);
    return sendSuccess(res, serializeActivity(doc), 201);
  } catch (err) {
    handleApiError(res, err);
  }
}
