#!/usr/bin/env node
/**
 * Safe, repeatable, idempotent JSON-to-MongoDB migration script for AMSS.
 *
 * Reads:
 *   - src/data/activities.json
 *   - src/data/team.json
 *
 * Guarantees:
 *   - Original JSON files are NEVER deleted or modified.
 *   - Dry-run is the DEFAULT mode. Writes only happen with --apply.
 *   - Creates timestamped backups of JSON source files (and target DB collections
 *     if they already contain records) under backups/ before applying.
 *   - Uses stable legacy IDs (preserves exact existing IDs including spaces).
 *   - Never duplicates records on repeated runs.
 *   - Never overwrites records edited by an admin (adminModified: true).
 *   - Never resurrects records deleted by an admin (migration_tombstones).
 *
 * Usage:
 *   node scripts/migrate-json-to-mongo.js            # Dry run (default)
 *   node scripts/migrate-json-to-mongo.js --dry-run  # Explicit dry run
 *   node scripts/migrate-json-to-mongo.js --apply    # Backup + execute migration
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb, closeDb } from '../api/_lib/db.js';
import {
  COLLECTIONS,
  sanitizeString,
  isValidImageSrc,
} from '../api/_lib/models.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function validateActivityRecord(raw, index) {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, reason: `Index ${index}: not an object` };
  }
  const id = sanitizeString(String(raw.id || ''), 120);
  const title = sanitizeString(raw.title, 200);
  if (!id) return { valid: false, reason: `Index ${index}: missing id` };
  if (!title) return { valid: false, reason: `Record "${id}": missing title` };

  const images = Array.isArray(raw.images)
    ? raw.images.filter((img) => typeof img === 'string' && isValidImageSrc(img.trim())).map((s) => s.trim())
    : [];

  const doc = {
    id,
    title,
    description: sanitizeString(raw.description || '', 1500),
    date: sanitizeString(raw.date || '', 120),
    location: sanitizeString(raw.location || '', 300),
    images,
    featured: Boolean(raw.featured ?? index < 3),
    displayOrder: typeof raw.displayOrder === 'number' ? raw.displayOrder : index,
  };

  if (raw.longDescription !== undefined) doc.longDescription = sanitizeString(raw.longDescription, 5000);
  if (raw.amountSpent !== undefined) doc.amountSpent = sanitizeString(String(raw.amountSpent), 60);
  if (typeof raw.beneficiariesCount === 'number') doc.beneficiariesCount = raw.beneficiariesCount;
  if (typeof raw.volunteersCount === 'number') doc.volunteersCount = raw.volunteersCount;
  if (raw.missionImpact !== undefined) doc.missionImpact = sanitizeString(raw.missionImpact, 2000);
  if (raw.category !== undefined) doc.category = sanitizeString(raw.category, 100);
  if (Array.isArray(raw.cases)) doc.cases = raw.cases;

  return { valid: true, doc };
}

function validateTeamRecord(raw, index) {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, reason: `Index ${index}: not an object` };
  }
  const id = sanitizeString(String(raw.id || ''), 120);
  const name = sanitizeString(raw.name, 150);
  if (!id) return { valid: false, reason: `Index ${index}: missing id` };
  if (!name) return { valid: false, reason: `Record "${id}": missing name` };

  const role = sanitizeString(raw.role || raw.designation || '', 120);
  const doc = {
    id,
    name,
    role,
    designation: sanitizeString(raw.designation || role, 120),
    bio: sanitizeString(raw.bio || '', 1200),
    socialLinks: Array.isArray(raw.socialLinks) ? raw.socialLinks : [],
    status: raw.status === 'inactive' ? 'inactive' : 'active',
    displayOrder: typeof raw.displayOrder === 'number' ? raw.displayOrder : index,
  };

  if (raw.isFounder !== undefined) doc.isFounder = Boolean(raw.isFounder);
  if (raw.badge !== undefined) doc.badge = sanitizeString(raw.badge, 80);
  if (typeof raw.image === 'string' && raw.image.trim() && isValidImageSrc(raw.image.trim())) {
    doc.image = raw.image.trim();
  }

  return { valid: true, doc };
}

/**
 * Core migration routine exported for automated testing.
 */
export async function runMigration({
  db,
  activitiesData = [],
  teamData = [],
  dryRun = true,
}) {
  const now = new Date().toISOString();
  const report = {
    dryRun,
    activities: {
      total: activitiesData.length,
      inserted: 0,
      skippedExisting: 0,
      skippedAdminModified: 0,
      skippedDeleted: 0,
      rejected: 0,
      errors: [],
    },
    team: {
      total: teamData.length,
      inserted: 0,
      skippedExisting: 0,
      skippedAdminModified: 0,
      skippedDeleted: 0,
      rejected: 0,
      errors: [],
    },
  };

  const tombstoneCol = db.collection(COLLECTIONS.MIGRATION_TOMBSTONES);

  async function migrateCollection(items, collectionName, entityType, validator, stats) {
    const col = db.collection(collectionName);
    for (let i = 0; i < items.length; i++) {
      const checked = validator(items[i], i);
      if (!checked.valid) {
        stats.rejected++;
        stats.errors.push(checked.reason);
        continue;
      }

      const { doc } = checked;
      const legacyId = doc.id;

      // Never resurrect a record deleted by an admin
      const tombstone = await tombstoneCol.findOne({ entityType, legacyId });
      if (tombstone) {
        stats.skippedDeleted++;
        continue;
      }

      const existing = await col.findOne({ id: legacyId });
      if (existing) {
        if (existing.isDeleted) {
          stats.skippedDeleted++;
        } else if (existing.adminModified) {
          stats.skippedAdminModified++;
        } else {
          stats.skippedExisting++;
        }
        continue;
      }

      if (!dryRun) {
        await col.insertOne({
          ...doc,
          isDeleted: false,
          adminModified: false,
          migrationMeta: {
            source: 'legacy-json',
            legacyId,
            migratedAt: now,
          },
          createdAt: now,
          updatedAt: now,
        });
      }
      stats.inserted++;
    }
  }

  await migrateCollection(
    activitiesData,
    COLLECTIONS.ACTIVITIES,
    'activity',
    validateActivityRecord,
    report.activities
  );

  await migrateCollection(
    teamData,
    COLLECTIONS.TEAM,
    'team',
    validateTeamRecord,
    report.team
  );

  return report;
}

async function createBackups(db, activitiesRaw, teamRaw) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(ROOT_DIR, 'backups', `migration-${stamp}`);
  await fs.mkdir(backupDir, { recursive: true });

  await fs.writeFile(path.join(backupDir, 'activities.source.json'), activitiesRaw, 'utf8');
  await fs.writeFile(path.join(backupDir, 'team.source.json'), teamRaw, 'utf8');

  if (db) {
    const existingActivities = await db.collection(COLLECTIONS.ACTIVITIES).find({}).toArray();
    const existingTeam = await db.collection(COLLECTIONS.TEAM).find({}).toArray();
    if (existingActivities.length > 0) {
      await fs.writeFile(
        path.join(backupDir, 'activities.db.backup.json'),
        JSON.stringify(existingActivities, null, 2),
        'utf8'
      );
    }
    if (existingTeam.length > 0) {
      await fs.writeFile(
        path.join(backupDir, 'team.db.backup.json'),
        JSON.stringify(existingTeam, null, 2),
        'utf8'
      );
    }
  }

  return backupDir;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const dryRun = !apply;

  const activitiesPath = path.join(ROOT_DIR, 'src', 'data', 'activities.json');
  const teamPath = path.join(ROOT_DIR, 'src', 'data', 'team.json');

  const [activitiesRaw, teamRaw] = await Promise.all([
    fs.readFile(activitiesPath, 'utf8'),
    fs.readFile(teamPath, 'utf8'),
  ]);

  const activitiesData = JSON.parse(activitiesRaw);
  const teamData = JSON.parse(teamRaw);

  if (!process.env.MONGODB_URI) {
    console.error('Error: MONGODB_URI environment variable is required.');
    process.exit(1);
  }

  const db = await getDb();

  if (apply) {
    const backupDir = await createBackups(db, activitiesRaw, teamRaw);
    console.log(`Backups saved to: ${backupDir}`);
  } else {
    console.log('Running in DRY-RUN mode (no database writes will be made).');
  }

  const report = await runMigration({ db, activitiesData, teamData, dryRun });
  console.log('\nMigration Report:');
  console.log(JSON.stringify(report, null, 2));

  if (dryRun) {
    console.log('\nTo execute this migration, run:');
    console.log('  node scripts/migrate-json-to-mongo.js --apply');
  }
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isCli) {
  main()
    .catch((err) => {
      console.error('Migration failed:', err.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDb().catch(() => {});
    });
}
