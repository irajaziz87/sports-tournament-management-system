/**
 * App shell for logged-in pages: role-based sidebar, topbar (theme toggle,
 * notifications bell, user menu) and the mobile menu.
 *
 *   const { user } = await initPage({ roles: ['admin'], active: 'players', title: 'Players' });
 */
import { icon } from './icons.js';
import { requireAuth, logout, homeFor } from './auth.js';
import { esc, avatar, $ } from './ui.js';

const NAV = {
  admin: [
    { section: 'Overview' },
    { key: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: '/pages/admin/dashboard.html' },
    { section: 'Manage' },
    { key: 'sports', label: 'Sports', icon: 'ball', href: '/pages/admin/sports.html' },
    { key: 'players', label: 'Players', icon: 'user', href: '/pages/admin/players.html' },
    { key: 'teams', label: 'Teams', icon: 'shield', href: '/pages/admin/teams.html' },
    { key: 'tournaments', label: 'Tournaments', icon: 'trophy', href: '/pages/tournaments.html' },
    { key: 'registrations', label: 'Registrations', icon: 'clipboard', href: '/pages/admin/registrations.html' },
    { key: 'matches', label: 'Matches & Results', icon: 'swords', href: '/pages/matches.html' },
    { section: 'Insights' },
    { key: 'rankings', label: 'Rankings', icon: 'chart', href: '/pages/rankings.html' },
    { key: 'reports', label: 'Reports', icon: 'file', href: '/pages/admin/reports.html' },
  ],
  player: [
    { section: 'Menu' },
    { key: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: '/pages/player/dashboard.html' },
    { key: 'tournaments', label: 'Tournaments', icon: 'trophy', href: '/pages/tournaments.html' },
    { key: 'my-registrations', label: 'My Registrations', icon: 'clipboard', href: '/pages/player/registrations.html' },
    { key: 'my-matches', label: 'My Matches', icon: 'swords', href: '/pages/matches.html?mine=true' },
    { key: 'matches', label: 'All Matches', icon: 'calendar', href: '/pages/matches.html' },
    { key: 'rankings', label: 'Rankings', icon: 'chart', href: '/pages/rankings.html' },
  ],
  viewer: [
    { section: 'Menu' },
    { key: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: '/pages/viewer/dashboard.html' },
    { key: 'tournaments', label: 'Tournaments', icon: 'trophy', href: '/pages/tournaments.html' },
    { key: 'matches', label: 'Matches & Results', icon: 'swords', href: '/pages/matches.html' },
    { key: 'rankings', label: 'Rankings', icon: 'chart', href: '/pages/rankings.html' },
  ],
};

const ACCOUNT_NAV = [
  { section: 'Account' },
  { key: 'notifications', label: 'Notifications', icon: 'bell', href: '/pages/notifications.html' },
  { key: 'profile', label: 'My Profile', icon: 'user', href: '/pages/profile.html' },
];

function renderSidebar(user, active) {
  const items = [...NAV[user.role], ...ACCOUNT_NAV];
  const links = items.map((item) => (item.section
    ? `<div class="nav-section">${esc(item.section)}</div>`
    : `<a class="nav-link${item.key === active ? ' active' : ''}" href="${item.href}">${icon(item.icon)}<span>${esc(item.label)}</span></a>`)).join('');

  $('#sidebar').innerHTML = `
    <a class="sidebar-brand" href="${homeFor(user.role)}">
      <img src="/assets/images/favicon.svg" alt="">
      <span>SportsHub<small>Tournament Manager</small></span>
    </a>
    <nav class="sidebar-nav" aria-label="Main">${links}</nav>
    <div class="sidebar-footer">MongoDB · Express · Node.js</div>`;
}

function renderTopbar(user, unread, title) {
  const dark = document.documentElement.dataset.theme === 'dark';
  $('#topbar').innerHTML = `
    <button class="icon-btn menu-toggle" id="menuToggle" aria-label="Open menu">${icon('menu')}</button>
    <div class="topbar-title">${esc(title)}</div>
    <div class="topbar-actions">
      <button class="icon-btn" id="themeToggle" aria-label="Toggle dark mode" title="Toggle dark mode">${icon(dark ? 'sun' : 'moon')}</button>
      <a class="icon-btn" href="/pages/notifications.html" aria-label="Notifications" title="Notifications">
        ${icon('bell')}${unread ? `<span class="dot-count" id="unreadCount">${unread > 99 ? '99+' : unread}</span>` : ''}
      </a>
      <div class="user-menu">
        <button class="user-chip" id="userMenuBtn" aria-haspopup="true" aria-expanded="false">
          ${avatar(user.player?.profilePicture || user.avatar)}
          <span class="user-chip-text"><span class="user-chip-name">${esc(user.name)}</span><span class="user-chip-role">${esc(user.role)}</span></span>
        </button>
        <div class="dropdown hidden" id="userDropdown">
          <a class="dropdown-item" href="/pages/profile.html">${icon('user')}My profile</a>
          <a class="dropdown-item" href="/pages/notifications.html">${icon('bell')}Notifications</a>
          <a class="dropdown-item" href="/index.html">${icon('home')}Public site</a>
          <div class="dropdown-divider"></div>
          <button class="dropdown-item" id="logoutBtn">${icon('logout')}Log out</button>
        </div>
      </div>
    </div>`;

  $('#themeToggle').addEventListener('click', toggleTheme);
  $('#menuToggle').addEventListener('click', () => document.body.classList.toggle('sidebar-open'));
  $('#sidebarBackdrop')?.addEventListener('click', () => document.body.classList.remove('sidebar-open'));

  const menuBtn = $('#userMenuBtn');
  const dropdown = $('#userDropdown');
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = dropdown.classList.toggle('hidden') === false;
    menuBtn.setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('click', () => dropdown.classList.add('hidden'));
  $('#logoutBtn').addEventListener('click', logout);
}

export function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('stms_theme', next);
  const btn = $('#themeToggle');
  if (btn) btn.innerHTML = icon(next === 'dark' ? 'sun' : 'moon');
}

/** Updates the bell counter after reading notifications */
export function setUnreadCount(count) {
  const link = $('a[href="/pages/notifications.html"].icon-btn');
  if (!link) return;
  let dot = $('#unreadCount');
  if (!count) { dot?.remove(); return; }
  if (!dot) {
    dot = document.createElement('span');
    dot.className = 'dot-count';
    dot.id = 'unreadCount';
    link.appendChild(dot);
  }
  dot.textContent = count > 99 ? '99+' : count;
}

/** <button data-icon="plus">Add</button> -> icon placed before the text (keeps SVG out of the HTML files) */
export function insertIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
    el.removeAttribute('data-icon');
  });
}

export async function initPage({ roles, active, title }) {
  const session = await requireAuth(roles);
  document.title = `${title} · SportsHub`;
  renderSidebar(session.user, typeof active === 'function' ? active(session.user) : active);
  renderTopbar(session.user, session.unreadNotifications, title);
  insertIcons();
  document.body.classList.remove('booting');
  return session;
}
