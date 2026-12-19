/**
 * Reusable MongoDB Atlas connection utility for serverless environments.
 *
 * - Caches the connection promise on globalThis to prevent opening a new
 *   connection on every Vercel serverless invocation.
 * - Handles missing or invalid MONGODB_URI without exposing credentials.
 * - Supports a test-only override hook for automated unit/integration tests.
 */

import { HttpError } from './http.js';

const CACHE_KEY = '__amssMongoCache';

function getCache() {
  if (!globalThis[CACHE_KEY]) {
    globalThis[CACHE_KEY] = {
      client: null,
      db: null,
      promise: null,
      indexesReady: false,
      overrideDb: null,
    };
  }
  return globalThis[CACHE_KEY];
}

/**
 * Used exclusively by automated tests to inject an in-memory DB adapter.
 */
export function setDatabaseOverride(dbInstance) {
  const cache = getCache();
  cache.overrideDb = dbInstance;
}

export function clearDatabaseOverride() {
  const cache = getCache();
  cache.overrideDb = null;
}

async function ensureIndexes(db) {
  const cache = getCache();
  if (cache.indexesReady || !db) return;

  try {
    await Promise.all([
      db.collection('admins').createIndex({ email: 1 }, { unique: true }),
      db.collection('activities').createIndex({ id: 1 }, { unique: true }),
      db.collection('activities').createIndex({ displayOrder: 1, createdAt: -1 }),
      db.collection('team').createIndex({ id: 1 }, { unique: true }),
      db.collection('team').createIndex({ displayOrder: 1, createdAt: 1 }),
      db.collection('sessions').createIndex({ tokenHash: 1 }, { unique: true }),
      db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('login_attempts').createIndex({ key: 1 }, { unique: true }),
      db.collection('login_attempts').createIndex({ resetAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('migration_tombstones').createIndex({ entityType: 1, legacyId: 1 }, { unique: true }),
    ]);
    cache.indexesReady = true;
  } catch (err) {
    // Non-fatal in case user lacks index privileges; log only in non-prod
    if (process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test') {
      console.warn('[AMSS DB] Index creation warning:', err.message);
    }
  }
}

function validateMongoUri(uri) {
  if (!uri || typeof uri !== 'string' || !uri.trim()) {
    throw new HttpError(
      500,
      'DB_CONFIG_ERROR',
      'Database configuration is missing. Please set MONGODB_URI on the server.'
    );
  }
  const trimmed = uri.trim();
  if (!trimmed.startsWith('mongodb://') && !trimmed.startsWith('mongodb+srv://')) {
    throw new HttpError(
      500,
      'DB_CONFIG_ERROR',
      'Database configuration is invalid. MONGODB_URI must use mongodb:// or mongodb+srv://.'
    );
  }
  return trimmed;
}

export async function getDb() {
  const cache = getCache();

  if (cache.overrideDb) {
    return cache.overrideDb;
  }

  if (cache.db) {
    return cache.db;
  }

  const uri = validateMongoUri(process.env.MONGODB_URI);

  if (!cache.promise) {
    cache.promise = (async () => {
      let MongoClient;
      try {
        ({ MongoClient } = await import('mongodb'));
      } catch {
        throw new HttpError(
          500,
          'DB_DRIVER_MISSING',
          'MongoDB driver package is not installed on the server.'
        );
      }

      const client = new MongoClient(uri, {
        maxPoolSize: 5,
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000,
      });

      await client.connect();
      const dbName = process.env.MONGODB_DB_NAME?.trim() || undefined;
      const db = dbName ? client.db(dbName) : client.db();

      cache.client = client;
      cache.db = db;
      await ensureIndexes(db);
      return db;
    })();
  }

  try {
    return await cache.promise;
  } catch (err) {
    cache.promise = null;
    if (err instanceof HttpError) throw err;
    throw new HttpError(
      503,
      'DB_CONNECTION_ERROR',
      'Unable to connect to the database. Please try again shortly.'
    );
  }
}

export async function closeDb() {
  const cache = getCache();
  if (cache.client) {
    await cache.client.close();
  }
  cache.client = null;
  cache.db = null;
  cache.promise = null;
  cache.indexesReady = false;
}
