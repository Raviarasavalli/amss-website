/**
 * MongoDB collection names, serializers, and strict input validators
 * for AMSS Admin, Activities, Team, Sessions, and Migration Tombstones.
 */

import crypto from 'node:crypto';
import { HttpError } from './http.js';

export const COLLECTIONS = {
  ADMINS: 'admins',
  ACTIVITIES: 'activities',
  TEAM: 'team',
  SESSIONS: 'sessions',
  LOGIN_ATTEMPTS: 'login_attempts',
  MIGRATION_TOMBSTONES: 'migration_tombstones',
};

// ── General helpers ──────────────────────────────────────────────────────────

export function sanitizeString(value, maxLength = 2000) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

export function isValidImageSrc(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  // Allow relative public paths (e.g. /images/activities/...)
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.includes('..');
  }
  // Allow http(s) URLs only (explicitly blocks javascript:, data:, vbscript:)
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function slugifyId(input, fallbackPrefix = 'item') {
  const base = sanitizeString(String(input || ''), 80)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (base) return base;
  return `${fallbackPrefix}-${crypto.randomBytes(4).toString('hex')}`;
}

export function normalizeEmail(email) {
  return sanitizeString(String(email || ''), 254).toLowerCase();
}

export function isValidEmail(email) {
  const normalized = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
}

// ── Serializers (never expose internal fields or password hashes) ────────────

export function serializeAdmin(doc) {
  if (!doc) return null;
  return {
    id: doc.id,
    name: doc.name,
    email: doc.email,
    role: doc.role || 'admin',
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null,
  };
}

export function serializeActivity(doc) {
  if (!doc) return null;
  const out = {
    id: doc.id,
    title: doc.title,
    description: doc.description || '',
    date: doc.date || '',
    location: doc.location || '',
    images: Array.isArray(doc.images) ? doc.images : [],
    featured: Boolean(doc.featured),
    displayOrder: typeof doc.displayOrder === 'number' ? doc.displayOrder : 0,
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null,
  };
  if (doc.longDescription !== undefined) out.longDescription = doc.longDescription;
  if (doc.amountSpent !== undefined) out.amountSpent = doc.amountSpent;
  if (doc.beneficiariesCount !== undefined) out.beneficiariesCount = doc.beneficiariesCount;
  if (doc.volunteersCount !== undefined) out.volunteersCount = doc.volunteersCount;
  if (doc.missionImpact !== undefined) out.missionImpact = doc.missionImpact;
  if (doc.category !== undefined && doc.category !== '') out.category = doc.category;
  if (Array.isArray(doc.cases) && doc.cases.length > 0) out.cases = doc.cases;
  return out;
}

export function serializeTeamMember(doc) {
  if (!doc) return null;
  const out = {
    id: doc.id,
    name: doc.name,
    role: doc.role || doc.designation || '',
    designation: doc.designation || doc.role || '',
    bio: doc.bio || '',
    displayOrder: typeof doc.displayOrder === 'number' ? doc.displayOrder : 0,
    status: doc.status || 'active',
    socialLinks: Array.isArray(doc.socialLinks) ? doc.socialLinks : [],
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null,
  };
  if (doc.isFounder !== undefined) out.isFounder = Boolean(doc.isFounder);
  if (doc.badge !== undefined) out.badge = doc.badge;
  if (doc.image !== undefined && doc.image !== '') out.image = doc.image;
  return out;
}

// ── Activity validation ──────────────────────────────────────────────────────

function normalizeImagesList(imagesInput, singleImageInput) {
  let rawList = [];
  if (Array.isArray(imagesInput)) {
    rawList = imagesInput;
  } else if (typeof imagesInput === 'string' && imagesInput.trim()) {
    rawList = imagesInput
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
  } else if (typeof singleImageInput === 'string' && singleImageInput.trim()) {
    rawList = [singleImageInput.trim()];
  }

  const cleaned = [];
  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (!isValidImageSrc(trimmed)) {
      throw new HttpError(
        400,
        'VALIDATION_ERROR',
        `Invalid image path or URL: "${trimmed}". Use a relative path starting with / or an http(s) URL.`
      );
    }
    cleaned.push(trimmed);
  }
  return cleaned;
}

function parseOptionalCount(value, fieldName) {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw new HttpError(400, 'VALIDATION_ERROR', `${fieldName} must be a non-negative number.`);
  }
  return Math.floor(num);
}

export function validateActivityPayload(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid request payload.');
  }

  const errors = [];
  const data = {};

  if (!partial || body.title !== undefined) {
    const title = sanitizeString(body.title, 200);
    if (!title) errors.push('Title is required.');
    else data.title = title;
  }

  if (!partial || body.description !== undefined) {
    const description = sanitizeString(body.description, 1500);
    if (!description) errors.push('Description is required.');
    else data.description = description;
  }

  if (body.longDescription !== undefined) {
    data.longDescription = sanitizeString(body.longDescription, 5000);
  }

  if (!partial || body.date !== undefined) {
    const date = sanitizeString(body.date, 120);
    if (!date) errors.push('Activity date is required.');
    else data.date = date;
  }

  if (!partial || body.location !== undefined) {
    const location = sanitizeString(body.location, 300);
    if (!location) errors.push('Location is required.');
    else data.location = location;
  }

  if (body.amountSpent !== undefined) {
    data.amountSpent = sanitizeString(String(body.amountSpent), 60);
  }

  if (body.beneficiariesCount !== undefined) {
    const count = parseOptionalCount(body.beneficiariesCount, 'Beneficiaries count');
    if (count !== undefined) data.beneficiariesCount = count;
  }

  if (body.volunteersCount !== undefined) {
    const count = parseOptionalCount(body.volunteersCount, 'Volunteers count');
    if (count !== undefined) data.volunteersCount = count;
  }

  if (body.missionImpact !== undefined) {
    data.missionImpact = sanitizeString(body.missionImpact, 2000);
  }

  if (body.category !== undefined) {
    data.category = sanitizeString(body.category, 100);
  }

  if (body.images !== undefined || body.image !== undefined) {
    data.images = normalizeImagesList(body.images, body.image);
  } else if (!partial) {
    data.images = [];
  }

  if (body.featured !== undefined) {
    data.featured = Boolean(body.featured);
  } else if (!partial) {
    data.featured = false;
  }

  if (body.displayOrder !== undefined && body.displayOrder !== '') {
    const order = Number(body.displayOrder);
    if (!Number.isFinite(order)) {
      errors.push('Display order must be a valid number.');
    } else {
      data.displayOrder = Math.floor(order);
    }
  } else if (!partial) {
    data.displayOrder = 0;
  }

  if (Array.isArray(body.cases)) {
    data.cases = body.cases
      .filter((c) => c && typeof c === 'object')
      .map((c) => ({
        name: sanitizeString(c.name, 150),
        condition: sanitizeString(c.condition, 150),
        date: sanitizeString(c.date, 80),
        amount: sanitizeString(c.amount, 50),
        description: sanitizeString(c.description, 1000),
      }));
  }

  if (errors.length > 0) {
    throw new HttpError(400, 'VALIDATION_ERROR', errors.join(' '), { fields: errors });
  }

  return data;
}

// ── Team validation ──────────────────────────────────────────────────────────

function normalizeSocialLinks(rawLinks) {
  if (!Array.isArray(rawLinks)) return [];
  const cleaned = [];
  for (const item of rawLinks) {
    if (!item || typeof item !== 'object') continue;
    const platform = sanitizeString(item.platform, 40).toLowerCase();
    const url = sanitizeString(item.url, 500);
    if (!platform || !url) continue;
    if (
      url.startsWith('https://') ||
      url.startsWith('http://') ||
      url.startsWith('mailto:')
    ) {
      cleaned.push({ platform, url });
    }
  }
  return cleaned;
}

export function validateTeamPayload(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid request payload.');
  }

  const errors = [];
  const data = {};

  if (!partial || body.name !== undefined) {
    const name = sanitizeString(body.name, 150);
    if (!name) errors.push('Member name is required.');
    else data.name = name;
  }

  const hasRoleInput = body.role !== undefined || body.designation !== undefined;
  if (!partial || hasRoleInput) {
    const roleVal = sanitizeString(body.designation ?? body.role ?? '', 120);
    if (!roleVal) errors.push('Designation / role is required.');
    else {
      data.role = roleVal;
      data.designation = roleVal;
    }
  }

  if (body.bio !== undefined || body.description !== undefined) {
    data.bio = sanitizeString(body.bio ?? body.description ?? '', 1200);
  } else if (!partial) {
    data.bio = '';
  }

  if (body.image !== undefined) {
    const img = sanitizeString(body.image, 500);
    if (img && !isValidImageSrc(img)) {
      errors.push('Invalid image path or URL. Use a relative path starting with / or an http(s) URL.');
    } else {
      data.image = img;
    }
  } else if (!partial) {
    data.image = '';
  }

  if (body.badge !== undefined) {
    data.badge = sanitizeString(body.badge, 80);
  }

  if (body.isFounder !== undefined) {
    data.isFounder = Boolean(body.isFounder);
  }

  if (body.status !== undefined) {
    const status = sanitizeString(body.status, 30).toLowerCase();
    data.status = status === 'inactive' ? 'inactive' : 'active';
  } else if (!partial) {
    data.status = 'active';
  }

  if (body.socialLinks !== undefined) {
    data.socialLinks = normalizeSocialLinks(body.socialLinks);
  } else if (!partial) {
    data.socialLinks = [];
  }

  if (body.displayOrder !== undefined && body.displayOrder !== '') {
    const order = Number(body.displayOrder);
    if (!Number.isFinite(order)) {
      errors.push('Display order must be a valid number.');
    } else {
      data.displayOrder = Math.floor(order);
    }
  } else if (!partial) {
    data.displayOrder = 0;
  }

  if (errors.length > 0) {
    throw new HttpError(400, 'VALIDATION_ERROR', errors.join(' '), { fields: errors });
  }

  return data;
}
