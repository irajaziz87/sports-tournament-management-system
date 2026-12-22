/**
 * API client - every request to the Express backend goes through here.
 *  - adds the JWT (Authorization: Bearer ...) automatically
 *  - turns error responses into ApiError exceptions with the server's message
 *  - on 401 (expired / invalid token) logs the user out and goes to the login page
 *
 * Only the JWT token is stored in the browser (localStorage). All data lives in MongoDB.
 */
const TOKEN_KEY = 'stms_token';

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }

  /** true when the backend route does not exist yet (built in a later stage) */
  get isMissingEndpoint() {
    return this.status === 404 && /^Route not found/.test(this.message);
  }
}

/** Which backend stage builds each API area - used for "available after Stage N" messages */
export function stageFor(path) {
  if (/^\/(sports|players|teams)/.test(path)) return 5;
  if (/^\/tournaments\/[^/]+\/(generate-fixtures|matches)/.test(path)) return 7;
  if (/^\/matches\/[^/]+\/result/.test(path)) return 8;
  if (/^\/(tournaments|registrations)/.test(path)) return 6;
  if (/^\/matches/.test(path)) return 7;
  if (/^\/(stats|reports|notifications)/.test(path)) return 9;
  return null;
}

function buildUrl(path, params) {
  const url = new URL(`/api${path}`, window.location.origin);
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
  });
  return url;
}

async function request(method, path, { params, body, raw = false } = {}) {
  const headers = {};
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;

  let payload;
  if (body instanceof FormData) {
    payload = body; // browser sets multipart boundary
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(buildUrl(path, params), { method, headers, body: payload });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Is the backend running (npm run dev)?');
  }

  if (raw && res.ok) return res;

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new ApiError(res.status, data.message || `Request failed (${res.status})`, data.details);
    error.path = path;
    const onAuthPage = /\/(login|register)\.html$/.test(window.location.pathname);
    if (res.status === 401 && token && !onAuthPage) {
      tokenStore.clear();
      window.location.href = `/pages/login.html?expired=1&next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    }
    throw error;
  }
  return data;
}

export const api = {
  get: (path, params) => request('GET', path, { params }),
  post: (path, body) => request('POST', path, { body }),
  patch: (path, body) => request('PATCH', path, { body }),
  put: (path, body) => request('PUT', path, { body }),
  del: (path) => request('DELETE', path),
  upload: (path, file, field = 'image') => {
    const form = new FormData();
    form.append(field, file);
    return request('PATCH', path, { body: form });
  },
  /** Downloads a file (e.g. CSV report) with the auth header and saves it */
  download: async (path, params, filename) => {
    const res = await request('GET', path, { params, raw: true });
    const blob = await res.blob();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
  },
};
