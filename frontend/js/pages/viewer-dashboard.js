/**
 * Viewer dashboard: ongoing tournaments, upcoming matches, latest results, top players.
 */
import { api } from '../api.js';
import { initPage } from '../layout.js';
import { fixtureHtml, tournamentCard } from '../components.js';
import { $, esc, entity, fmtPct, loadInto, emptyHtml, applyWidths } from '../ui.js';

const { user } = await initPage({ roles: ['viewer'], active: 'dashboard', title: 'Dashboard' });
$('#greeting').textContent = `Hi, ${user.name.split(' ')[0]}`;

const ongoing = $('#ongoingTournaments');
loadInto(ongoing, async () => {
  const { data } = await api.get('/tournaments', { status: 'ongoing', sort: 'startDate', limit: 3 });
  ongoing.innerHTML = data.length
    ? `<div class="grid grid-cards">${data.map((t) => tournamentCard(t)).join('')}</div>`
    : `<div class="card">${emptyHtml('No tournaments in progress', '', 'trophy')}</div>`;
  applyWidths(ongoing);
});

const upcoming = $('#upcomingMatches');
loadInto(upcoming, async () => {
  const { data } = await api.get('/matches', { status: 'scheduled', sort: 'scheduledAt', limit: 5 });
  upcoming.innerHTML = data.length ? data.map((m) => fixtureHtml(m, { showTournament: true })).join('') : emptyHtml('No upcoming matches', '', 'calendar');
});

const results = $('#latestResults');
loadInto(results, async () => {
  const { data } = await api.get('/matches', { status: 'completed', sort: '-scheduledAt', limit: 5 });
  results.innerHTML = data.length ? data.map((m) => fixtureHtml(m, { showTournament: true })).join('') : emptyHtml('No results yet');
});

const top = $('#topPlayers');
loadInto(top, async () => {
  const { data } = await api.get('/stats/rankings/players', { limit: 8 });
  top.innerHTML = data.length
    ? `<ul class="list">${data.map((r, i) => `<li class="list-item">
        <span class="pos${i === 0 ? ' top' : ''}">${i + 1}</span>
        ${entity(r.player, { sub: esc(r.sport?.name || r.sport || '') })}
        <span class="meta"><strong>${r.wins}</strong> wins<br>${fmtPct(r.winPct)}</span></li>`).join('')}</ul>`
    : emptyHtml('No rankings yet', '', 'chart');
});
