/**
 * Shared HTTP helpers for AMSS serverless API handlers.
 * Compatible with Vercel Node.js functions and local Node HTTP servers.
 */

export class HttpError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function setSecurityHeaders(res, { cacheControl = 'no-store' } = {}) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cache-Control', cacheControl);
}

export function sendJson(res, status, payload, extraHeaders = {}) {
  setSecurityHeaders(res, {
    cacheControl: extraHeaders['Cache-Control'] || 'no-store',
  });
  Object.entries(extraHeaders).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      res.setHeader(key, value);
    }
  });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.statusCode = status;
  res.end(JSON.stringify(payload));
}

export function sendSuccess(res, data, status = 200, meta = null, extraHeaders = {}) {
  const payload = { success: true, data };
  if (meta) payload.meta = meta;
  sendJson(res, status, payload, extraHeaders);
}

export function sendError(res, status, code, message, details = null, extraHeaders = {}) {
  const error = { code, message };
  if (details) error.details = details;
  sendJson(res, status, { success: false, error }, extraHeaders);
}

export function handleApiError(res, err) {
  if (err instanceof HttpError) {
    const extraHeaders = {};
    if (err.details?.retryAfterSeconds) {
      extraHeaders['Retry-After'] = String(err.details.retryAfterSeconds);
    }
    return sendError(res, err.status, err.code, err.message, err.details, extraHeaders);
  }

  // Never leak stack traces, database URIs, or credentials to clients
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd && process.env.NODE_ENV !== 'test') {
    console.error('[AMSS API Error]', err);
  }

  return sendError(
    res,
    500,
    'INTERNAL_SERVER_ERROR',
    'An unexpected server error occurred. Please try again later.'
  );
}

export function assertMethod(req, allowedMethods) {
  const method = (req.method || 'GET').toUpperCase();
  if (!allowedMethods.includes(method)) {
    throw new HttpError(
      405,
      'METHOD_NOT_ALLOWED',
      `Method ${method} is not allowed. Allowed: ${allowedMethods.join(', ')}.`
    );
  }
  return method;
}

export async function readJsonBody(req, maxBytes = 1048576) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body;
    }
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body);
    if (!raw.trim()) return {};
    try {
      return JSON.parse(raw);
    } catch {
      throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
    }
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds allowed size.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.'));
      }
    });
    req.on('error', () => {
      reject(new HttpError(400, 'READ_ERROR', 'Failed to read request body.'));
    });
  });
}

export function parseCookies(req) {
  const header = req.headers?.cookie;
  const cookies = {};
  if (!header) return cookies;

  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  });
  return cookies;
}

export function buildSetCookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  if (options.maxAge !== undefined) parts.push(`Max-Age=${Math.floor(options.maxAge)}`);
  if (options.expires) parts.push(`Expires=${options.expires.toUTCString()}`);
  parts.push(`Path=${options.path || '/'}`);
  if (options.httpOnly !== false) parts.push('HttpOnly');
  if (options.secure) parts.push('Secure');
  if (options.sameSite) parts.push(`SameSite=${options.sameSite}`);
  return parts.join('; ');
}

export function appendSetCookie(res, cookieStr) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieStr]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieStr]);
  }
}

export function getClientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function getRouteId(req) {
  if (req.query?.id) {
    const raw = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id;
    try {
      return decodeURIComponent(String(raw)).trim();
    } catch {
      return String(raw).trim();
    }
  }
  if (req.url) {
    const urlPath = req.url.split('?')[0];
    const parts = urlPath.split('/').filter(Boolean);
    const last = parts[parts.length - 1];
    if (last && last !== 'activities' && last !== 'team') {
      try {
        return decodeURIComponent(last).trim();
      } catch {
        return last.trim();
      }
    }
  }
  return '';
}

export function isHttpsRequest(req) {
  const proto = req.headers?.['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim() === 'https';
  }
  return Boolean(req.socket?.encrypted);
}
