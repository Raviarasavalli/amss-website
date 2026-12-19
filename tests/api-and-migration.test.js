import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { setDatabaseOverride, clearDatabaseOverride } from '../api/_lib/db.js';
import { hashPassword, verifyPassword } from '../api/_lib/auth.js';
import { COLLECTIONS, isValidImageSrc } from '../api/_lib/models.js';

import loginHandler from '../api/auth/login.js';
import logoutHandler from '../api/auth/logout.js';
import meHandler from '../api/auth/me.js';
import overviewHandler from '../api/admin/overview.js';
import activitiesIndexHandler from '../api/activities/index.js';
import activitiesIdHandler from '../api/activities/[id].js';
import teamIndexHandler from '../api/team/index.js';
import teamIdHandler from '../api/team/[id].js';
import { runMigration } from '../scripts/migrate-json-to-mongo.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// ── Minimal in-memory Mongo-compatible DB adapter for tests ──────────────────

function matchesFilter(doc, filter = {}) {
  for (const [key, cond] of Object.entries(filter)) {
    const val = key.includes('.')
      ? key.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), doc)
      : doc[key];

    if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
      if ('$ne' in cond && val === cond.$ne) return false;
      if ('$eq' in cond && val !== cond.$eq) return false;
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

function createInMemoryCollection() {
  const docs = [];

  return {
    _docs: docs,
    async createIndex() {
      return 'ok';
    },
    async countDocuments(filter = {}) {
      return docs.filter((d) => matchesFilter(d, filter)).length;
    },
    async findOne(filter = {}) {
      const found = docs.find((d) => matchesFilter(d, filter));
      return found ? { ...found } : null;
    },
    find(filter = {}) {
      let result = docs.filter((d) => matchesFilter(d, filter)).map((d) => ({ ...d }));
      const cursor = {
        sort(spec = {}) {
          const entries = Object.entries(spec);
          result.sort((a, b) => {
            for (const [field, dir] of entries) {
              const av = a[field] ?? '';
              const bv = b[field] ?? '';
              if (av < bv) return dir < 0 ? 1 : -1;
              if (av > bv) return dir < 0 ? -1 : 1;
            }
            return 0;
          });
          return cursor;
        },
        limit(n) {
          result = result.slice(0, n);
          return cursor;
        },
        async toArray() {
          return result;
        },
      };
      return cursor;
    },
    async insertOne(doc) {
      docs.push({ ...doc });
      return { acknowledged: true, insertedId: doc.id || docs.length };
    },
    async updateOne(filter, update, options = {}) {
      let idx = docs.findIndex((d) => matchesFilter(d, filter));
      if (idx === -1) {
        if (!options.upsert) return { matchedCount: 0, modifiedCount: 0 };
        const base = { ...filter };
        docs.push(base);
        idx = docs.length - 1;
      }
      if (update.$set) {
        Object.assign(docs[idx], update.$set);
      }
      if (update.$inc) {
        for (const [k, delta] of Object.entries(update.$inc)) {
          docs[idx][k] = (docs[idx][k] || 0) + delta;
        }
      }
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async deleteOne(filter) {
      const idx = docs.findIndex((d) => matchesFilter(d, filter));
      if (idx === -1) return { deletedCount: 0 };
      docs.splice(idx, 1);
      return { deletedCount: 1 };
    },
  };
}

function createInMemoryDb() {
  const cols = new Map();
  return {
    collection(name) {
      if (!cols.has(name)) cols.set(name, createInMemoryCollection());
      return cols.get(name);
    },
  };
}

// ── Mock req / res helper ────────────────────────────────────────────────────

async function callHandler(handler, { method = 'GET', url = '/', body, headers = {}, query = {} } = {}) {
  const resHeaders = {};
  const res = {
    statusCode: 200,
    bodyRaw: '',
    setHeader(k, v) {
      resHeaders[k.toLowerCase()] = v;
    },
    getHeader(k) {
      return resHeaders[k.toLowerCase()];
    },
    end(chunk = '') {
      this.bodyRaw += String(chunk);
    },
  };

  const req = {
    method,
    url,
    body,
    query,
    headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    socket: { remoteAddress: '127.0.0.1', encrypted: false },
  };

  await handler(req, res);

  let json = null;
  try {
    json = JSON.parse(res.bodyRaw);
  } catch {
    json = null;
  }
  return { status: res.statusCode, headers: resHeaders, json, raw: res.bodyRaw };
}

function extractCookieHeader(resHeaders) {
  const setCookie = resHeaders['set-cookie'];
  if (!setCookie) return '';
  const list = Array.isArray(setCookie) ? setCookie : [setCookie];
  return list.map((c) => c.split(';')[0]).join('; ');
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('AMSS Admin System — Auth, APIs, Security & Migration', () => {
  let db;
  const adminEmail = 'admin@amss.test';
  const adminPassword = 'StrongTestPassword!123';

  beforeEach(async () => {
    process.env.NODE_ENV = 'test';
    db = createInMemoryDb();
    setDatabaseOverride(db);
    await db.collection(COLLECTIONS.ADMINS).insertOne({
      id: 'admin-test-1',
      name: 'Test Admin',
      email: adminEmail,
      passwordHash: hashPassword(adminPassword),
      role: 'admin',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  afterEach(() => {
    clearDatabaseOverride();
  });

  it('hashes and verifies passwords with scrypt safely', () => {
    const hash = hashPassword('MySecretPass#1');
    assert.ok(hash.startsWith('scrypt$'));
    assert.equal(verifyPassword('MySecretPass#1', hash), true);
    assert.equal(verifyPassword('WrongPass#1', hash), false);
    assert.equal(verifyPassword('MySecretPass#1', 'invalid-hash'), false);
  });

  it('blocks unsafe image URLs and allows safe paths/URLs', () => {
    assert.equal(isValidImageSrc('/images/activities/test/cover.jpg'), true);
    assert.equal(isValidImageSrc('https://example.com/photo.jpg'), true);
    assert.equal(isValidImageSrc('javascript:alert(1)'), false);
    assert.equal(isValidImageSrc('data:text/html,<script>'), false);
    assert.equal(isValidImageSrc('/images/../../secret'), false);
  });

  it('authenticates admin, sets HttpOnly cookie, hides passwordHash, and logs out', async () => {
    const loginRes = await callHandler(loginHandler, {
      method: 'POST',
      body: { email: adminEmail, password: adminPassword },
    });

    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.json.success, true);
    assert.equal(loginRes.json.data.authenticated, true);
    assert.equal(loginRes.json.data.admin.email, adminEmail);
    assert.equal(loginRes.json.data.admin.passwordHash, undefined);
    assert.ok(loginRes.json.data.csrfToken);

    const setCookieStr = String(loginRes.headers['set-cookie']);
    assert.ok(setCookieStr.includes('HttpOnly'));
    assert.ok(setCookieStr.includes('SameSite=Lax'));

    const cookieHeader = extractCookieHeader(loginRes.headers);
    const csrfToken = loginRes.json.data.csrfToken;

    const meRes = await callHandler(meHandler, {
      method: 'GET',
      headers: { cookie: cookieHeader },
    });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.data.authenticated, true);
    assert.equal(meRes.json.data.admin.passwordHash, undefined);

    const logoutRes = await callHandler(logoutHandler, {
      method: 'POST',
      headers: { cookie: cookieHeader, 'x-csrf-token': csrfToken },
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutRes.json.data.loggedOut, true);

    const afterLogout = await callHandler(meHandler, {
      method: 'GET',
      headers: { cookie: cookieHeader },
    });
    assert.equal(afterLogout.json.data.authenticated, false);
  });

  it('enforces login rate limiting after 5 failed attempts', async () => {
    for (let i = 0; i < 5; i++) {
      const fail = await callHandler(loginHandler, {
        method: 'POST',
        body: { email: adminEmail, password: 'WrongPassword123' },
      });
      assert.equal(fail.status, 401);
    }

    const blocked = await callHandler(loginHandler, {
      method: 'POST',
      body: { email: adminEmail, password: adminPassword },
    });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.json.error.code, 'TOO_MANY_ATTEMPTS');
    assert.ok(blocked.headers['retry-after']);
  });

  it('rejects unauthenticated access and enforces CSRF protection on mutations', async () => {
    // Unauthenticated overview -> 401
    const unauthOverview = await callHandler(overviewHandler, { method: 'GET' });
    assert.equal(unauthOverview.status, 401);

    // Unauthenticated create -> 401
    const unauthCreate = await callHandler(activitiesIndexHandler, {
      method: 'POST',
      body: {
        title: 'Unauthorized',
        description: 'Should fail',
        date: '2026-01-01',
        location: 'Nowhere',
      },
    });
    assert.equal(unauthCreate.status, 401);

    // Login
    const loginRes = await callHandler(loginHandler, {
      method: 'POST',
      body: { email: adminEmail, password: adminPassword },
    });
    const cookie = extractCookieHeader(loginRes.headers);

    // Missing CSRF token -> 403
    const noCsrf = await callHandler(activitiesIndexHandler, {
      method: 'POST',
      headers: { cookie },
      body: {
        title: 'No CSRF',
        description: 'Should fail',
        date: '2026-01-01',
        location: 'Nowhere',
      },
    });
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.json.error.code, 'CSRF_INVALID');
  });

  it('supports full admin-to-public Activities & Team CRUD cycles', async () => {
    const loginRes = await callHandler(loginHandler, {
      method: 'POST',
      body: { email: adminEmail, password: adminPassword },
    });
    const headers = {
      cookie: extractCookieHeader(loginRes.headers),
      'x-csrf-token': loginRes.json.data.csrfToken,
    };

    // 1. Create Activity
    const createAct = await callHandler(activitiesIndexHandler, {
      method: 'POST',
      headers,
      body: {
        title: 'Winter Blanket Drive',
        description: 'Distributing warm blankets to homeless families.',
        date: 'December 20, 2026',
        location: 'Visakhapatnam',
        images: ['/images/activities/sample/cover.jpg'],
        featured: true,
        displayOrder: 1,
      },
    });
    assert.equal(createAct.status, 201);
    const actId = createAct.json.data.id;

    // Public GET list includes it
    const publicActs = await callHandler(activitiesIndexHandler, { method: 'GET' });
    assert.equal(publicActs.status, 200);
    assert.equal(publicActs.json.data.length, 1);
    assert.equal(publicActs.json.data[0].title, 'Winter Blanket Drive');

    // 2. Update Activity
    const updateAct = await callHandler(activitiesIdHandler, {
      method: 'PUT',
      headers,
      query: { id: actId },
      body: {
        title: 'Winter Blanket Drive (Updated)',
        description: 'Updated description.',
        date: 'December 21, 2026',
        location: 'Visakhapatnam, AP',
        featured: false,
      },
    });
    assert.equal(updateAct.status, 200);
    assert.equal(updateAct.json.data.title, 'Winter Blanket Drive (Updated)');

    // 3. Create Team Member
    const createTeam = await callHandler(teamIndexHandler, {
      method: 'POST',
      headers,
      body: {
        name: 'Kiran Kumar',
        designation: 'Volunteer Lead',
        bio: 'Coordinates food drives.',
        displayOrder: 1,
      },
    });
    assert.equal(createTeam.status, 201);
    const teamId = createTeam.json.data.id;

    // Overview counts reflect both records
    const overview = await callHandler(overviewHandler, { method: 'GET', headers });
    assert.equal(overview.status, 200);
    assert.equal(overview.json.data.counts.totalActivities, 1);
    assert.equal(overview.json.data.counts.totalTeamMembers, 1);

    // 4. Delete Activity & Team Member
    const delAct = await callHandler(activitiesIdHandler, {
      method: 'DELETE',
      headers,
      query: { id: actId },
    });
    assert.equal(delAct.status, 200);

    const delTeam = await callHandler(teamIdHandler, {
      method: 'DELETE',
      headers,
      query: { id: teamId },
    });
    assert.equal(delTeam.status, 200);

    // Confirm removed from public APIs
    const afterDelActs = await callHandler(activitiesIndexHandler, { method: 'GET' });
    assert.equal(afterDelActs.json.data.length, 0);
    const afterDelTeam = await callHandler(teamIndexHandler, { method: 'GET' });
    assert.equal(afterDelTeam.json.data.length, 0);
  });

  it('migrates real JSON files idempotently, preserves admin edits, and respects tombstones', async () => {
    const activitiesData = JSON.parse(
      await fs.readFile(path.join(ROOT_DIR, 'src', 'data', 'activities.json'), 'utf8')
    );
    const teamData = JSON.parse(
      await fs.readFile(path.join(ROOT_DIR, 'src', 'data', 'team.json'), 'utf8')
    );

    // Dry-run makes zero writes
    const dryReport = await runMigration({ db, activitiesData, teamData, dryRun: true });
    assert.equal(dryReport.activities.inserted, activitiesData.length);
    assert.equal(dryReport.team.inserted, teamData.length);
    assert.equal(await db.collection(COLLECTIONS.ACTIVITIES).countDocuments({}), 0);
    assert.equal(await db.collection(COLLECTIONS.TEAM).countDocuments({}), 0);

    // First real run inserts all records
    const applyReport1 = await runMigration({ db, activitiesData, teamData, dryRun: false });
    assert.equal(applyReport1.activities.inserted, activitiesData.length);
    assert.equal(applyReport1.team.inserted, teamData.length);
    assert.equal(applyReport1.activities.rejected, 0);
    assert.equal(applyReport1.team.rejected, 0);

    // Legacy ID with spaces is preserved and fetchable via URL encoding
    const spaceMember = await callHandler(teamIdHandler, {
      method: 'GET',
      url: `/api/team/${encodeURIComponent('A Tejeswara rao')}`,
    });
    assert.equal(spaceMember.status, 200);
    assert.equal(spaceMember.json.data.id, 'A Tejeswara rao');

    // Admin edits one activity and deletes one team member
    const loginRes = await callHandler(loginHandler, {
      method: 'POST',
      body: { email: adminEmail, password: adminPassword },
    });
    const headers = {
      cookie: extractCookieHeader(loginRes.headers),
      'x-csrf-token': loginRes.json.data.csrfToken,
    };

    const firstActId = activitiesData[0].id;
    await callHandler(activitiesIdHandler, {
      method: 'PATCH',
      headers,
      query: { id: firstActId },
      body: { title: 'Admin Customized Title' },
    });

    const firstTeamId = teamData[0].id;
    await callHandler(teamIdHandler, {
      method: 'DELETE',
      headers,
      query: { id: firstTeamId },
    });

    // Repeated migration does NOT duplicate, overwrite admin edit, or resurrect deleted member
    const applyReport2 = await runMigration({ db, activitiesData, teamData, dryRun: false });
    assert.equal(applyReport2.activities.inserted, 0);
    assert.equal(applyReport2.activities.skippedAdminModified, 1);
    assert.equal(applyReport2.activities.skippedExisting, activitiesData.length - 1);
    assert.equal(applyReport2.team.inserted, 0);
    assert.equal(applyReport2.team.skippedDeleted, 1);
    assert.equal(applyReport2.team.skippedExisting, teamData.length - 1);

    const editedAct = await callHandler(activitiesIdHandler, {
      method: 'GET',
      query: { id: firstActId },
    });
    assert.equal(editedAct.json.data.title, 'Admin Customized Title');

    const deletedMember = await callHandler(teamIdHandler, {
      method: 'GET',
      query: { id: firstTeamId },
    });
    assert.equal(deletedMember.status, 404);
  });
});
