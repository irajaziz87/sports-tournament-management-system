/**
 * Matches & results (all roles).
 *  - admin:  record results (sport-specific form) and edit schedules
 *  - player: "My matches" (?mine=true) filters to own matches / own teams' matches
 * API: GET /api/matches?status=&tournament=&mine=&sort=
 */
import { api } from '../api.js';
import { initPage } from '../layout.js';
import { createList, findRow } from '../list.js';
import { fixtureHtml, bindFixtureActions } from '../components.js';
import { $, $$, emptyHtml, options, getParam } from '../ui.js';

const mine = getParam('mine') === 'true';
const { user } = await initPage({
  roles: ['admin', 'player', 'viewer'],
  active: (u) => (u.role === 'player' && mine ? 'my-matches' : 'matches'),
  title: mine ? 'My Matches' : 'Matches & Results',
});
const isAdmin = user.role === 'admin';

if (user.role === 'player') {
  $('#mineWrap').classList.remove('hidden');
  $('#mineToggle').checked = mine;
  if (mine) {
    $('#pageTitle').textContent = 'My Matches';
    $('#pageSubtitle').textContent = 'Your matches and your teams\' matches.';
  }
}
if (isAdmin) $('#pageSubtitle').textContent = 'Record results and manage the schedule. Every result is saved in one transaction.';

// Tournament filter (ongoing + completed tournaments have matches)
try {
  const { data } = await api.get('/tournaments', { limit: 100, sort: '-startDate' });
  $('#tournamentFilter').innerHTML = options(data.filter((t) => t.fixturesGenerated !== false).map((t) => ({ value: t._id, label: t.name })), getParam('tournament') || '', 'All tournaments');
} catch {
  $('#tournamentFilter').innerHTML = options([], '', 'All tournaments');
}

let status = getParam('status') ?? 'scheduled';
const SORT = { scheduled: 'scheduledAt', completed: '-scheduledAt', '': 'scheduledAt' };

const container = $('#matchList');
const list = createList({
  endpoint: '/matches',
  container,
  paginationEl: $('#pagination'),
  filtersEl: $('#filters'),
  sort: SORT[status],
  limit: 15,
  extraParams: () => ({ status }),
  render(rows) {
    container.innerHTML = rows.length
      ? rows.map((m) => fixtureHtml(m, { showTournament: true, admin: isAdmin })).join('')
      : `<div class="card">${emptyHtml(status === 'completed' ? 'No results yet' : 'No matches scheduled', 'Matches appear when an admin generates fixtures for a tournament.', 'calendar')}</div>`;
  },
});

function setStatus(next) {
  status = next;
  $$('#statusTabs button').forEach((b) => b.classList.toggle('active', b.dataset.status === next));
  list.setSort(SORT[next]);
}
$$('#statusTabs button').forEach((b) => b.addEventListener('click', () => setStatus(b.dataset.status)));
$$('#statusTabs button').forEach((b) => b.classList.toggle('active', b.dataset.status === status));

if (isAdmin) bindFixtureActions(container, (id) => findRow(list, id), () => list.load());
list.load();
