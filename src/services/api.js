/**
 * Reusable frontend API client for AMSS public and admin endpoints.
 *
 * Security notes:
 * - Authentication relies on HttpOnly server-set cookies (credentials: 'same-origin').
 * - No auth tokens or passwords are stored in localStorage or sessionStorage.
 * - CSRF token is kept strictly in module memory and attached to state-changing requests.
 */

let csrfTokenInMemory = null;

export function setCsrfToken(token) {
  csrfTokenInMemory = token || null;
}

export function clearCsrfToken() {
  csrfTokenInMemory = null;
}

export function getCsrfToken() {
  return csrfTokenInMemory;
}

export class ApiError extends Error {
  constructor(message, status = 500, code = 'API_ERROR', details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = {
    Accept: 'application/json',
    ...(options.headers || {}),
  };

  let body = options.body;
  if (body !== undefined && body !== null && typeof body !== 'string') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  // Attach CSRF token for state-changing requests
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && csrfTokenInMemory) {
    headers['X-CSRF-Token'] = csrfTokenInMemory;
  }

  let response;
  try {
    response = await fetch(path, {
      ...options,
      method,
      headers,
      body,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(
      'Unable to reach the server. Please check your internet connection and try again.',
      0,
      'NETWORK_ERROR'
    );
  }

  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      payload = await response.json();
    } catch {
      throw new ApiError(
        'Received an invalid JSON response from the server.',
        response.status,
        'INVALID_RESPONSE'
      );
    }
  } else {
    const text = await response.text().catch(() => '');
    if (!response.ok) {
      throw new ApiError(
        text || `Request failed with status ${response.status}.`,
        response.status,
        'HTTP_ERROR'
      );
    }
    throw new ApiError(
      'Received an unexpected response format from the server.',
      response.status,
      'INVALID_RESPONSE'
    );
  }

  if (!response.ok || payload?.success === false) {
    const message = payload?.error?.message || payload?.message || `Request failed with status ${response.status}.`;
    const code = payload?.error?.code || 'API_ERROR';
    const details = payload?.error?.details || null;
    throw new ApiError(message, response.status, code, details);
  }

  return payload;
}

// ── Public API ───────────────────────────────────────────────────────────────

export async function fetchActivities() {
  const res = await request('/api/activities');
  if (!Array.isArray(res.data)) {
    throw new ApiError('Invalid activities data received from server.', 500, 'INVALID_RESPONSE');
  }
  return res.data;
}

export async function fetchActivityById(id) {
  const res = await request(`/api/activities/${encodeURIComponent(id)}`);
  if (!res.data || typeof res.data !== 'object') {
    throw new ApiError('Invalid activity data received from server.', 500, 'INVALID_RESPONSE');
  }
  return res.data;
}

export async function fetchTeamMembers() {
  const res = await request('/api/team');
  if (!Array.isArray(res.data)) {
    throw new ApiError('Invalid team data received from server.', 500, 'INVALID_RESPONSE');
  }
  return res.data;
}

export async function fetchTeamMemberById(id) {
  const res = await request(`/api/team/${encodeURIComponent(id)}`);
  if (!res.data || typeof res.data !== 'object') {
    throw new ApiError('Invalid team member data received from server.', 500, 'INVALID_RESPONSE');
  }
  return res.data;
}

// ── Auth API ─────────────────────────────────────────────────────────────────

export async function fetchSession() {
  const res = await request('/api/auth/me');
  if (res.data?.csrfToken) {
    setCsrfToken(res.data.csrfToken);
  }
  return res.data;
}

export async function loginAdmin(email, password) {
  const res = await request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  if (res.data?.csrfToken) {
    setCsrfToken(res.data.csrfToken);
  }
  return res.data;
}

export async function logoutAdmin() {
  const res = await request('/api/auth/logout', {
    method: 'POST',
  });
  clearCsrfToken();
  return res.data;
}

// ── Admin API ────────────────────────────────────────────────────────────────

export async function fetchAdminOverview() {
  const res = await request('/api/admin/overview');
  return res.data;
}

export async function createActivity(data) {
  const res = await request('/api/activities', {
    method: 'POST',
    body: data,
  });
  return res.data;
}

export async function updateActivity(id, data) {
  const res = await request(`/api/activities/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: data,
  });
  return res.data;
}

export async function deleteActivity(id) {
  const res = await request(`/api/activities/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return res.data;
}

export async function createTeamMember(data) {
  const res = await request('/api/team', {
    method: 'POST',
    body: data,
  });
  return res.data;
}

export async function updateTeamMember(id, data) {
  const res = await request(`/api/team/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: data,
  });
  return res.data;
}

export async function deleteTeamMember(id) {
  const res = await request(`/api/team/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return res.data;
}

// ── Cloudinary Signed Upload API ─────────────────────────────────────────────

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i;

export async function requestCloudinarySignature(folder = 'activities') {
  const res = await request('/api/admin/cloudinary-sign', {
    method: 'POST',
    body: { folder },
  });
  return res.data;
}

export async function uploadImageToCloudinary(file, folder = 'activities') {
  const hasImageMime = Boolean(file?.type && file.type.startsWith('image/'));
  const hasImageExt = Boolean(file?.name && IMAGE_EXT_REGEX.test(file.name));
  if (!file || (!hasImageMime && !hasImageExt)) {
    throw new ApiError('Please select a valid image file (JPG, PNG, WebP, HEIC, etc.).', 400, 'INVALID_FILE');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new ApiError('Image must be smaller than 10 MB.', 400, 'FILE_TOO_LARGE');
  }

  const sig = await requestCloudinarySignature(folder);

  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', sig.apiKey);
  formData.append('timestamp', String(sig.timestamp));
  formData.append('signature', sig.signature);
  formData.append('folder', sig.folder);

  let uploadRes;
  try {
    uploadRes = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(sig.cloudName)}/image/upload`,
      {
        method: 'POST',
        body: formData,
      }
    );
  } catch {
    throw new ApiError('Network error while uploading image to Cloudinary.', 0, 'UPLOAD_NETWORK_ERROR');
  }

  const payload = await uploadRes.json().catch(() => null);
  if (!uploadRes.ok || !payload?.secure_url) {
    throw new ApiError(
      payload?.error?.message || 'Cloudinary image upload failed.',
      uploadRes.status || 500,
      'UPLOAD_FAILED'
    );
  }

  return payload.secure_url;
}
