/**
 * Session helpers: who is logged in, role-based page guards, logout.
 * The user object is always loaded fresh from GET /api/auth/me (MongoDB),
 * so a role change or deactivated account takes effect on the next page load.
 */
import { api, tokenStore } from './api.js';

const HOME = {
  admin: '/pages/admin/dashboard.html',
  player: '/pages/player/dashboard.html',
  viewer: '/pages/viewer/dashboard.html',
};

export const homeFor = (role) => HOME[role] || '/index.html';

export function isLoggedIn() {
  return Boolean(tokenStore.get());
}

/** Returns { user, unreadNotifications } or null for guests */
export async function getSession() {
  if (!isLoggedIn()) return null;
  try {
    const { user, unreadNotifications } = await api.get('/auth/me');
    return { user, unreadNotifications };
  } catch {
    tokenStore.clear();
    return null;
  }
}

/**
 * Page guard. Redirects guests to login and wrong roles to their own dashboard.
 *   const { user } = await requireAuth(['admin']);
 */
export async function requireAuth(roles) {
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  if (!isLoggedIn()) {
    window.location.replace(`/pages/login.html?next=${next}`);
    return new Promise(() => {}); // stop the page script
  }
  const session = await getSession();
  if (!session) {
    window.location.replace(`/pages/login.html?expired=1&next=${next}`);
    return new Promise(() => {});
  }
  if (roles && !roles.includes(session.user.role)) {
    window.location.replace(homeFor(session.user.role));
    return new Promise(() => {});
  }
  return session;
}

export function saveLogin(token) {
  tokenStore.set(token);
}

export function logout() {
  tokenStore.clear();
  window.location.href = '/pages/login.html?loggedOut=1';
}
