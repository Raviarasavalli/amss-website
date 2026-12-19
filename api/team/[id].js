/**
 * GET    /api/team/:id  (public) — returns one public team member by ID
 * PUT    /api/team/:id  (admin)  — updates a team member
 * PATCH  /api/team/:id  (admin)  — partially updates a team member
 * DELETE /api/team/:id  (admin)  — soft-deletes a team member + writes migration tombstone
 */

import { getDb } from '../_lib/db.js';
import { requireAdmin } from '../_lib/auth.js';
import {
  COLLECTIONS,
  serializeTeamMember,
  validateTeamPayload,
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
      throw new HttpError(400, 'MISSING_ID', 'Team member ID is required.');
    }

    const db = await getDb();
    const col = db.collection(COLLECTIONS.TEAM);

    if (method === 'GET') {
      const doc = await col.findOne({ id, isDeleted: { $ne: true } });
      if (!doc) {
        throw new HttpError(404, 'NOT_FOUND', 'Team member not found.');
      }
      return sendSuccess(res, serializeTeamMember(doc));
    }

    // All mutations require authenticated admin + valid CSRF token
    const { admin } = await requireAdmin(req, { requireCsrf: true });

    const existing = await col.findOne({ id, isDeleted: { $ne: true } });
    if (!existing) {
      throw new HttpError(404, 'NOT_FOUND', 'Team member not found.');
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
        { entityType: 'team', legacyId },
        {
          $set: {
            entityType: 'team',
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
    const validated = validateTeamPayload(body, { partial });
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
    return sendSuccess(res, serializeTeamMember(updated));
  } catch (err) {
    handleApiError(res, err);
  }
}
