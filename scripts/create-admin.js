#!/usr/bin/env node
/**
 * One-time secure first-administrator setup script.
 *
 * Requirements:
 * - No hardcoded passwords in source code.
 * - Reads MONGODB_URI from environment (never from VITE_ variables).
 * - Reads ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD from environment OR interactive prompt.
 * - Hashes password using scrypt before storing in MongoDB.
 * - Prevents accidental duplicate initial administrator creation.
 * - Never exposed as a public HTTP endpoint.
 *
 * Usage:
 *   node scripts/create-admin.js
 */

import crypto from 'node:crypto';
import readline from 'node:readline';
import { getDb, closeDb } from '../api/_lib/db.js';
import { hashPassword } from '../api/_lib/auth.js';
import { COLLECTIONS, normalizeEmail, isValidEmail, sanitizeString } from '../api/_lib/models.js';

function prompt(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    if (hidden && process.stdin.isTTY) {
      const origWrite = rl._writeToOutput;
      rl._writeToOutput = function writeMuted(str) {
        if (str.includes(question)) {
          origWrite.call(rl, str);
        } else {
          origWrite.call(rl, '*');
        }
      };
    }

    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

async function main() {
  if (!process.env.MONGODB_URI) {
    console.error('Error: MONGODB_URI environment variable is required.');
    console.error('Set it locally in your shell before running this script.');
    process.exit(1);
  }

  const db = await getDb();
  const adminsCol = db.collection(COLLECTIONS.ADMINS);

  const existingCount = await adminsCol.countDocuments({});
  const allowAdditional = process.argv.includes('--allow-additional');
  if (existingCount > 0 && !allowAdditional) {
    console.error(
      `Aborted: ${existingCount} administrator account(s) already exist. ` +
        'To prevent accidental duplicate setup, this script exits when an admin is present.'
    );
    process.exit(1);
  }

  const name = sanitizeString(
    process.env.ADMIN_NAME || (await prompt('Admin Name: ')),
    120
  );
  const email = normalizeEmail(
    process.env.ADMIN_EMAIL || (await prompt('Admin Email: '))
  );
  const password =
    process.env.ADMIN_PASSWORD || (await prompt('Admin Password (min 8 chars): ', { hidden: true }));

  if (!name) {
    console.error('Error: Admin name is required.');
    process.exit(1);
  }
  if (!isValidEmail(email)) {
    console.error('Error: A valid email address is required.');
    process.exit(1);
  }
  if (!password || password.length < 8) {
    console.error('Error: Password must be at least 8 characters long.');
    process.exit(1);
  }

  const duplicate = await adminsCol.findOne({ email });
  if (duplicate) {
    console.error(`Error: An administrator with email "${email}" already exists.`);
    process.exit(1);
  }

  const now = new Date().toISOString();
  const adminDoc = {
    id: `admin-${crypto.randomBytes(6).toString('hex')}`,
    name,
    email,
    passwordHash: hashPassword(password),
    role: 'admin',
    createdAt: now,
    updatedAt: now,
  };

  await adminsCol.insertOne(adminDoc);
  console.log(`Success: Administrator "${email}" created with id "${adminDoc.id}".`);
}

main()
  .catch((err) => {
    console.error('Failed to create administrator:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb().catch(() => {});
  });
