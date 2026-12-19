/**
 * GET    /api/activities/:id  (public) — returns one public activity by ID
 * PUT    /api/activities/:id  (admin)  — updates an activity
 * PATCH  /api/activities/:id  (admin)  — partially updates an activity
 * DELETE /api/activities/:id  (admin)  — soft-deletes an activity + writes migration tombstone
 */

import { getDb } from '../_lib/db.js';
import { requireAdmin } from '../_lib/auth.js';
import {
  COLLECTIONS,
  serializeActivity,
  validateActivityPayload,
} from '../_lib/models.js';
import {
  HttpError,
  assertMethod,
  readJsonBody,
  getRouteId,
  sendSuccess,
  handleApiError,
} from '../_lib/http.js';

export default async function handler(req, res) {
  try {
    const method = assertMethod(req, ['GET', 'PUT', 'PATCH', 'DELETE']);
    const id = getRouteId(req);
    if (!id) {
      throw new HttpError(400, 'MISSING_ID', 'Activity ID is required.');
    }

    const db = await getDb();
    const col = db.collection(COLLECTIONS.ACTIVITIES);

    if (method === 'GET') {
      const doc = await col.findOne({ id, isDeleted: { $ne: true } });
      if (!doc) {
        throw new HttpError(404, 'NOT_FOUND', 'Activity not found.');
      }
      return sendSuccess(res, serializeActivity(doc));
    }

    // All mutations require authenticated admin + valid CSRF token
    const { admin } = await requireAdmin(req, { requireCsrf: true });

    const existing = await col.findOne({ id, isDeleted: { $ne: true } });
    if (!existing) {
      throw new HttpError(404, 'NOT_FOUND', 'Activity not found.');
    }

    if (method === 'DELETE') {
      const now = new Date().toISOString();
      await col.updateOne(
        { id },
        {
          $set: {
            isDeleted: true,
            deletedAt: now,
            deletedBy: admin.id,
            updatedAt: now,
          },
        }
      );

      // Record tombstone so repeated JSON migrations never resurrect deleted items
      const legacyId = existing.migrationMeta?.legacyId || existing.id;
      await db.collection(COLLECTIONS.MIGRATION_TOMBSTONES).updateOne(
        { entityType: 'activity', legacyId },
        {
          $set: {
            entityType: 'activity',
            legacyId,
            deletedAt: now,
            deletedBy: admin.id,
          },
        },
        { upsert: true }
      );

      return sendSuccess(res, { id, deleted: true });
    }

    // PUT / PATCH
    const body = await readJsonBody(req);
    const partial = method === 'PATCH';
    const validated = validateActivityPayload(body, { partial });
    const now = new Date().toISOString();

    await col.updateOne(
      { id },
      {
        $set: {
          ...validated,
          adminModified: true,
          updatedAt: now,
        },
      }
    );

    const updated = await col.findOne({ id });
    return sendSuccess(res, serializeActivity(updated));
  } catch (err) {
    handleApiError(res, err);
  }
}
