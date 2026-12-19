/**
 * GET /api/admin/overview
 * Authenticated dashboard overview endpoint returning accurate counts and
 * recently added activities and team members from MongoDB.
 */

import { getDb } from '../_lib/db.js';
import { requireAdmin } from '../_lib/auth.js';
import { COLLECTIONS, serializeActivity, serializeTeamMember } from '../_lib/models.js';
import { assertMethod, sendSuccess, handleApiError } from '../_lib/http.js';

export default async function handler(req, res) {
  try {
    assertMethod(req, ['GET']);
    const { admin } = await requireAdmin(req);

    const db = await getDb();
    const activitiesCol = db.collection(COLLECTIONS.ACTIVITIES);
    const teamCol = db.collection(COLLECTIONS.TEAM);

    const activeFilter = { isDeleted: { $ne: true } };

    const [totalActivities, totalTeamMembers, featuredActivities, recentActivities, recentTeam] =
      await Promise.all([
        activitiesCol.countDocuments(activeFilter),
        teamCol.countDocuments(activeFilter),
        activitiesCol.countDocuments({ ...activeFilter, featured: true }),
        activitiesCol.find(activeFilter).sort({ createdAt: -1 }).limit(5).toArray(),
        teamCol.find(activeFilter).sort({ createdAt: -1 }).limit(5).toArray(),
      ]);

    sendSuccess(res, {
      admin,
      counts: {
        totalActivities,
        totalTeamMembers,
        featuredActivities,
      },
      recentActivities: recentActivities.map(serializeActivity),
      recentTeamMembers: recentTeam.map(serializeTeamMember),
    });
  } catch (err) {
    handleApiError(res, err);
  }
}
