# AMSS Admin System — Local Setup, Migration & Verification Guide

This document covers local setup for the AMSS Admin System added to the existing repository.
No production deployment, production environment variables, or production database migrations were performed automatically.

## 1. Required Dependency

The sandbox environment blocks outbound requests to `registry.npmjs.org`. Install the official MongoDB driver locally before connecting to MongoDB Atlas:

```bash
npm install mongodb
```

## 2. Environment Variables (Server-Side Only)

Copy `.env.example` to `.env` (gitignored) and fill in your values. Never prefix secrets with `VITE_`.

- `MONGODB_URI` — MongoDB Atlas connection string (`mongodb+srv://...`)
- `MONGODB_DB_NAME` — optional database name (defaults to `amss_db` or the database in `MONGODB_URI`)
- `SESSION_SECRET` — random secret string (32+ bytes hex)
- `NODE_ENV` — `development` locally, `production` on Vercel

Generate a strong `SESSION_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 3. Creating the First Administrator (One-Time Setup)

There is no public administrator registration endpoint or page. Run the setup script locally:

```bash
# PowerShell
$env:MONGODB_URI="mongodb+srv://..."
node scripts/create-admin.js
```

You will be prompted for:
- **Admin Name**
- **Admin Email**
- **Admin Password** (hidden input, minimum 8 characters, hashed with `crypto.scrypt`)

The script refuses to run again if an administrator account already exists (pass `--allow-additional` only if intentionally adding another admin).

## 4. Safe JSON → MongoDB Migration

Original files (`src/data/activities.json` and `src/data/team.json`) are **never deleted or modified**.

### Step A — Dry Run (Default)

```bash
$env:MONGODB_URI="mongodb+srv://..."
node scripts/migrate-json-to-mongo.js --dry-run
```

Inspect the JSON report showing `inserted`, `skippedExisting`, `skippedAdminModified`, `skippedDeleted`, and `rejected` counts.

### Step B — Execute Migration (After Approval)

```bash
$env:MONGODB_URI="mongodb+srv://..."
node scripts/migrate-json-to-mongo.js --apply
```

Before writing, `--apply` automatically saves timestamped backups to:
`backups/migration-<timestamp>/` (gitignored):
- `activities.source.json`
- `team.source.json`
- `activities.db.backup.json` (if existing DB records exist)
- `team.db.backup.json` (if existing DB records exist)

### Step C — Verify Imported Records

- Confirm counts match the report in MongoDB Atlas (`activities` and `team` collections).
- Verify public endpoints return the expected records:
  - `GET /api/activities`
  - `GET /api/activities/<id>`
  - `GET /api/team`
  - `GET /api/team/<id>`
- Note: Records edited via the admin dashboard are marked `adminModified: true` and are **never overwritten** by repeated migrations.
- Note: Records deleted via the admin dashboard are soft-deleted and recorded in `migration_tombstones`, so repeated migrations **never resurrect** them.

### Step D — Recovery & Rollback

If a migration error occurs:
1. Inspect the error message in the report and the backup files in `backups/migration-<timestamp>/`.
2. To roll back inserted records from the migration (only those not modified by an admin):
   - Delete documents where `migrationMeta.source === 'legacy-json'` and `adminModified === false` in MongoDB Atlas, OR restore from `activities.db.backup.json` / `team.db.backup.json`.
3. Re-run `--dry-run` before retrying `--apply`.

## 5. Running Automated Tests

```bash
node --test tests/api-and-migration.test.js
```

## 6. Vercel Compatibility Notes (No Auto-Deployment)

- `vercel.json` excludes `/api/` from the SPA rewrite rule (`"source": "/((?!api/).*)"`) so API requests always reach Vercel serverless functions.
- All handlers live under `api/` with shared helpers under `api/_lib/` (not exposed as routes by Vercel).
- MongoDB connections are cached across invocations on `globalThis.__amssMongoCache`.
- Production cookies automatically use `HttpOnly`, `Secure`, and `SameSite=Lax`.
