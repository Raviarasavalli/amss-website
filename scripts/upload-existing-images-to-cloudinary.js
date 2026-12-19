#!/usr/bin/env node
/**
 * Safely uploads existing local Activity and Team photos to Cloudinary
 * and updates their URLs in MongoDB (amss_db).
 *
 * Guarantees:
 *   - Original local image files are NEVER deleted or modified.
 *   - Dry-run is the DEFAULT mode. Uploads & DB updates only run with --apply.
 *   - Skips images that are already hosted on https://res.cloudinary.com/.
 *   - Saves a mapping report under backups/ (gitignored).
 *   - Uses CLOUDINARY_* and MONGODB_URI from environment (never hardcoded).
 *
 * Usage:
 *   node --env-file=.env scripts/upload-existing-images-to-cloudinary.js --dry-run
 *   node --env-file=.env scripts/upload-existing-images-to-cloudinary.js --apply
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v2 as cloudinary } from 'cloudinary';
import { getDb, closeDb } from '../api/_lib/db.js';
import { COLLECTIONS } from '../api/_lib/models.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// Matches the existing static imports in src/assets/images/index.js
const TEAM_LOCAL_FILES = {
  'ravi-kiran': 'src/assets/images/placeholders/team_ravi.png',
  'simhachalam': 'src/assets/images/placeholders/team_simhachalam.jpg',
  'sravan-kumar': 'src/assets/images/placeholders/team_sravan.jpg',
  'anil-kumar': 'src/assets/images/placeholders/team_anil.png',
  'p-deepika': 'src/assets/images/placeholders/team_deepika.png',
  'g-karthik': 'src/assets/images/placeholders/team_karthik.png',
  'b-revathi': 'src/assets/images/placeholders/team_revathi.png',
  'p-pujitha': 'src/assets/images/placeholders/team_pujitha.png',
  'v-anitha': 'src/assets/images/placeholders/team_anitha.jpg',
  'ajay-kumar': 'src/assets/images/placeholders/team_ajay.png',
  'm-suresh': 'src/assets/images/placeholders/team_suresh.png',
  't-sai-ram': 'src/assets/images/placeholders/team_sai_ram.png',
  'n-swapna': 'src/assets/images/placeholders/team_swapna.png',
  'k-vandana': 'src/assets/images/placeholders/team_vandana.png',
  'A Tejeswara rao': 'src/assets/images/placeholders/team_bhanu_prakash.png',
  'y-pakeeru-naidu': 'src/assets/images/placeholders/team_pakeeru_naidu.png',
};

function isCloudinaryUrl(value) {
  return typeof value === 'string' && value.startsWith('https://res.cloudinary.com/');
}

function sanitizePublicId(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9/_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const apply = process.argv.includes('--apply');
  const dryRun = !apply;

  if (!process.env.MONGODB_URI) {
    console.error('Error: MONGODB_URI is required in .env');
    process.exit(1);
  }

  let cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  let apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  let apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();

  const urlStr = process.env.CLOUDINARY_URL?.trim();
  if (urlStr) {
    const parsed = new URL(urlStr);
    if (parsed.protocol === 'cloudinary:' && parsed.hostname && parsed.username && parsed.password) {
      cloudName = parsed.hostname;
      apiKey = decodeURIComponent(parsed.username);
      apiSecret = decodeURIComponent(parsed.password);
    }
  }

  if (apply && (!cloudName || !apiKey || !apiSecret)) {
    console.error(
      'Error: Set CLOUDINARY_URL (or CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET) in .env'
    );
    process.exit(1);
  }

  if (apply) {
    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
  }

  const db = await getDb();
  const activitiesCol = db.collection(COLLECTIONS.ACTIVITIES);
  const teamCol = db.collection(COLLECTIONS.TEAM);

  const report = {
    dryRun,
    activities: { uploaded: 0, skippedCloudinary: 0, missingLocal: 0, updatedDocs: 0, errors: [] },
    team: { uploaded: 0, skippedCloudinary: 0, missingLocal: 0, updatedDocs: 0, errors: [] },
    mappings: [],
  };

  console.log(
    dryRun
      ? 'Running in DRY-RUN mode (no uploads or DB writes).'
      : 'Uploading existing local photos to Cloudinary and updating MongoDB...'
  );

  // 1. Activities images (from public/images/...)
  const activities = await activitiesCol.find({ isDeleted: { $ne: true } }).toArray();
  for (const act of activities) {
    const images = Array.isArray(act.images) ? act.images : [];
    const nextImages = [];
    let changed = false;

    for (const img of images) {
      if (isCloudinaryUrl(img)) {
        report.activities.skippedCloudinary++;
        nextImages.push(img);
        continue;
      }

      if (typeof img !== 'string' || !img.startsWith('/')) {
        nextImages.push(img);
        continue;
      }

      const localPath = path.join(ROOT_DIR, 'public', img.replace(/^\/+/, ''));
      if (!(await fileExists(localPath))) {
        report.activities.missingLocal++;
        report.activities.errors.push(`Missing file for activity "${act.id}": ${localPath}`);
        nextImages.push(img);
        continue;
      }

      const baseName = path.basename(localPath, path.extname(localPath));
      const publicId = sanitizePublicId(baseName);
      const folder = `amss/activities/${sanitizePublicId(act.id)}`;

      if (dryRun) {
        report.activities.uploaded++;
        nextImages.push(img);
        report.mappings.push({ type: 'activity', id: act.id, localPath, folder, publicId });
      } else {
        try {
          const uploaded = await cloudinary.uploader.upload(localPath, {
            folder,
            public_id: publicId,
            overwrite: true,
            resource_type: 'image',
          });
          nextImages.push(uploaded.secure_url);
          report.activities.uploaded++;
          changed = true;
          report.mappings.push({
            type: 'activity',
            id: act.id,
            oldUrl: img,
            newUrl: uploaded.secure_url,
          });
          console.log(`  [activity] ${act.id} -> ${uploaded.secure_url}`);
        } catch (err) {
          report.activities.errors.push(`Upload failed for "${localPath}": ${err.message}`);
          nextImages.push(img);
        }
      }
    }

    if (!dryRun && changed) {
      await activitiesCol.updateOne(
        { id: act.id },
        { $set: { images: nextImages, updatedAt: new Date().toISOString() } }
      );
      report.activities.updatedDocs++;
    }
  }

  // 2. Team member photos (from src/assets/images/placeholders/...)
  const members = await teamCol.find({ isDeleted: { $ne: true } }).toArray();
  for (const member of members) {
    if (isCloudinaryUrl(member.image)) {
      report.team.skippedCloudinary++;
      continue;
    }

    const relLocal = TEAM_LOCAL_FILES[member.id];
    if (!relLocal) {
      continue;
    }

    const localPath = path.join(ROOT_DIR, relLocal);
    if (!(await fileExists(localPath))) {
      report.team.missingLocal++;
      report.team.errors.push(`Missing file for team "${member.id}": ${localPath}`);
      continue;
    }

    const folder = 'amss/team';
    const publicId = sanitizePublicId(member.id);

    if (dryRun) {
      report.team.uploaded++;
      report.mappings.push({ type: 'team', id: member.id, localPath, folder, publicId });
    } else {
      try {
        const uploaded = await cloudinary.uploader.upload(localPath, {
          folder,
          public_id: publicId,
          overwrite: true,
          resource_type: 'image',
        });
        await teamCol.updateOne(
          { id: member.id },
          { $set: { image: uploaded.secure_url, updatedAt: new Date().toISOString() } }
        );
        report.team.uploaded++;
        report.team.updatedDocs++;
        report.mappings.push({
          type: 'team',
          id: member.id,
          oldLocal: relLocal,
          newUrl: uploaded.secure_url,
        });
        console.log(`  [team] ${member.id} -> ${uploaded.secure_url}`);
      } catch (err) {
        report.team.errors.push(`Upload failed for "${localPath}": ${err.message}`);
      }
    }
  }

  if (!dryRun) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupDir = path.join(ROOT_DIR, 'backups');
    await fs.mkdir(backupDir, { recursive: true });
    const reportPath = path.join(backupDir, `cloudinary-migration-${stamp}.json`);
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(`\nMapping report saved to: ${reportPath}`);
  }

  console.log('\nSummary:');
  console.log(
    JSON.stringify(
      { dryRun: report.dryRun, activities: report.activities, team: report.team },
      null,
      2
    )
  );

  if (dryRun) {
    console.log('\nTo upload everything to Cloudinary and update MongoDB, run:');
    console.log('  node --env-file=.env scripts/upload-existing-images-to-cloudinary.js --apply');
  }
}

main()
  .catch((err) => {
    console.error('Cloudinary migration failed:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb().catch(() => {});
  });
