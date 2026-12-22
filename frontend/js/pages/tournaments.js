/**
 * Tournaments list (all roles). Admins can create tournaments here.
 * API: GET /api/tournaments (search / sport / status / format / sort / page)
 */
import { initPage } from '../layout.js';
import { createList } from '../list.js';
import { fillSportSelect, tournamentCard } from '../components.js';
import { $, emptyHtml, applyWidths, getParam } from '../ui.js';
import { openTournamentForm } from '../tournament-form.js';

const { user } = await initPage({ roles: ['admin', 'player', 'viewer'], active: 'tournaments', title: 'Tournaments' });
const isAdmin = user.role === 'admin';

await fillSportSelect($('#sportFilter'), { selected: getParam('sport') || '' });
if (getParam('status')) $('#statusFilter').value = getParam('status');
if (user.role === 'player') $('#pageSubtitle').textContent = 'Find a tournament that is open for registration and sign up.';

const grid = $('#tournamentGrid');
const list = createList({
  endpoint: '/tournaments',
  container: grid,
  paginationEl: $('#pagination'),
  filtersEl: $('#filters'),
  sort: '-startDate',
  limit: 9,
  render(rows) {
    grid.innerHTML = rows.length
      ? `<div class="grid grid-cards">${rows.map((t) => tournamentCard(t, {
        action: t.status === 'registration_open' && user.role === 'player'
          ? `<a class="btn btn-primary btn-sm" href="/pages/tournament.html?id=${t._id}#register">Register</a>`
          : '',
      })).join('')}</div>`
      : emptyHtml('No tournaments found', isAdmin ? 'Change the filters or create a new tournament.' : 'Change the filters and try again.', 'trophy');
    applyWidths(grid);
  },
});

$('#sortSelect').addEventListener('change', (e) => list.setSort(e.target.value));
list.load();

if (isAdmin) {
  const btn = $('#newTournamentBtn');
  btn.classList.remove('hidden');
  const create = () => openTournamentForm(null, (t) => { window.location.href = `/pages/tournament.html?id=${t._id}`; });
  btn.addEventListener('click', create);
  if (getParam('new')) create();
}
