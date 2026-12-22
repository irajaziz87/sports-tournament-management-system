/**
 * Admin dashboard - one request: GET /api/stats/dashboard
 * (the backend builds it with $facet / $group aggregation pipelines).
 */
import { api } from '../api.js';
import { icon } from '../icons.js';
import { initPage } from '../layout.js';
import { barChart } from '../charts.js';
import { fixtureHtml } from '../components.js';
import { $, esc, loadInto, emptyHtml, fmtNumber, fmtRelative, badge, entity, renderTable } from '../ui.js';

const { user } = await initPage({ roles: ['admin'], active: 'dashboard', title: 'Dashboard' });
$('#greeting').textContent = `Welcome back, ${user.name.split(' ')[0]}`;

const tiles = $('#statTiles');
const stats = await loadInto(tiles, async () => (await api.get('/stats/dashboard')).data);

if (!stats) {
  // Same "coming soon" message in every widget until Stage 9 builds the endpoint
  ['#registrationsChart', '#sportsChart', '#upcomingMatches', '#activityFeed', '#recentRegistrations'].forEach((sel) => {
    $(sel).innerHTML = emptyHtml('Waiting for data', 'Filled by <code>GET /api/stats/dashboard</code>.', 'chart');
  });
  tiles.classList.remove('grid', 'grid-4');
} else {
  renderDashboard(stats);
}

function tile(label, value, iconName, tone, href) {
  return `<a class="stat" href="${href}"><div class="stat-icon ${tone}">${icon(iconName)}</div><div><div class="stat-value">${fmtNumber(value)}</div><div class="stat-label">${esc(label)}</div></div></a>`;
}

function renderDashboard(data) {
  const c = data.counts || {};
  tiles.innerHTML = [
    tile('Players', c.players, 'user', '', '/pages/admin/players.html'),
    tile('Teams', c.teams, 'shield', 'green', '/pages/admin/teams.html'),
    tile('Tournaments', c.tournaments, 'trophy', 'amber', '/pages/tournaments.html'),
    tile('Pending registrations', c.pendingRegistrations, 'clipboard', 'red', '/pages/admin/registrations.html?status=pending'),
  ].join('');

  barChart($('#registrationsChart'), {
    data: (data.registrationsPerTournament || []).map((r) => ({ label: r.name, approved: r.approved, pending: r.pending })),
    series: [{ key: 'approved', label: 'Approved' }, { key: 'pending', label: 'Pending' }],
    emptyText: 'No registrations yet',
  });
  barChart($('#sportsChart'), {
    data: (data.popularSports || []).map((s) => ({ label: s.name, registrations: s.registrations })),
    series: [{ key: 'registrations', label: 'Registrations' }],
    emptyText: 'No registrations yet',
  });

  const upcoming = data.upcomingMatches || [];
  $('#upcomingMatches').innerHTML = upcoming.length
    ? upcoming.map((m) => fixtureHtml(m, { showTournament: true })).join('')
    : emptyHtml('No upcoming matches', 'Generate fixtures for a tournament to schedule matches.', 'calendar');

  const activities = data.recentActivities || [];
  $('#activityFeed').innerHTML = activities.length
    ? activities.map((a) => `<div class="activity"><span class="activity-dot"></span><div><div>${esc(a.description)}</div><time>${esc(a.actorName || 'System')} · ${fmtRelative(a.createdAt)}</time></div></div>`).join('')
    : emptyHtml('No activity yet');

  renderTable($('#recentRegistrations'), {
    rows: data.recentRegistrations || [],
    emptyTitle: 'No registrations yet',
    columns: [
      { label: 'Participant', render: (r) => (r.team ? entity(r.team, { kind: 'Team' }) : entity(r.player)) },
      { label: 'Tournament', render: (r) => (r.tournament ? `<a href="/pages/tournament.html?id=${r.tournament._id}">${esc(r.tournament.name)}</a>` : '—') },
      { label: 'Status', render: (r) => badge(r.status) },
      { label: 'Registered', render: (r) => `<span class="muted">${fmtRelative(r.createdAt)}</span>` },
    ],
  });
}

