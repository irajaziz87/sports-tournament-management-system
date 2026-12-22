/**
 * Player dashboard: own stats (embedded player.stats), upcoming matches, latest results,
 * registrations and tournaments open for registration.
 */
import { api } from '../api.js';
import { icon } from '../icons.js';
import { initPage } from '../layout.js';
import { fixtureHtml } from '../components.js';
import { $, esc, badge, fmtDate, fmtPct, loadInto, emptyHtml, fmtMoney } from '../ui.js';

const { user } = await initPage({ roles: ['player'], active: 'dashboard', title: 'Dashboard' });
const player = user.player && typeof user.player === 'object' ? user.player : null;

$('#greeting').textContent = `Hi, ${user.name.split(' ')[0]}`;
if (player?.sport?.name) $('#subtitle').textContent = `${player.sport.name} player · ${player.city}`;

// Stat tiles - from the cached stats embedded in the player document
const s = player?.stats || {};
const winPct = s.matchesPlayed ? (s.wins / s.matchesPlayed) * 100 : null;
$('#statTiles').innerHTML = [
  ['Matches played', s.matchesPlayed ?? 0, 'swords', ''],
  ['Wins', `${s.wins ?? 0}`, 'checkCircle', 'green'],
  ['Win rate', fmtPct(winPct), 'chart', 'violet'],
  ['Tournaments won', s.tournamentsWon ?? 0, 'trophy', 'amber'],
].map(([label, value, ic, tone]) => `<div class="stat"><div class="stat-icon ${tone}">${icon(ic)}</div><div><div class="stat-value">${esc(value)}</div><div class="stat-label">${esc(label)}</div></div></div>`).join('');

const upcoming = $('#upcomingMatches');
loadInto(upcoming, async () => {
  const { data } = await api.get('/matches', { mine: 'true', status: 'scheduled', sort: 'scheduledAt', limit: 5 });
  upcoming.innerHTML = data.length ? data.map((m) => fixtureHtml(m, { showTournament: true })).join('') : emptyHtml('No upcoming matches', 'Register for a tournament to get on the fixture list.', 'calendar');
});

const results = $('#recentResults');
loadInto(results, async () => {
  const { data } = await api.get('/matches', { mine: 'true', status: 'completed', sort: '-scheduledAt', limit: 5 });
  results.innerHTML = data.length ? data.map((m) => fixtureHtml(m, { showTournament: true })).join('') : emptyHtml('No results yet');
});

const regs = $('#myRegistrations');
loadInto(regs, async () => {
  const { data } = await api.get('/registrations', { limit: 5, sort: '-createdAt' });
  regs.innerHTML = data.length
    ? `<ul class="list">${data.map((r) => `<li class="list-item">
        <div class="grow"><a class="bold" href="/pages/tournament.html?id=${r.tournament?._id}">${esc(r.tournament?.name || 'Tournament')}</a>
        <div class="xs muted">${r.team ? `With ${esc(r.team.name)} · ` : ''}${fmtDate(r.createdAt)}</div></div>
        ${badge(r.status)}</li>`).join('')}</ul>`
    : emptyHtml('No registrations yet', '', 'clipboard');
});

const open = $('#openTournaments');
loadInto(open, async () => {
  const { data } = await api.get('/tournaments', { status: 'registration_open', sort: 'registrationDeadline', limit: 4 });
  open.innerHTML = data.length
    ? `<ul class="list">${data.map((t) => `<li class="list-item">
        <div class="grow"><a class="bold" href="/pages/tournament.html?id=${t._id}">${esc(t.name)}</a>
        <div class="xs muted">${esc(t.sport?.name || '')} · closes ${fmtDate(t.registrationDeadline)} · ${fmtMoney(t.entryFee)}</div></div>
        <a class="btn btn-primary btn-sm" href="/pages/tournament.html?id=${t._id}#register">Join</a></li>`).join('')}</ul>`
    : emptyHtml('Nothing open right now', 'New tournaments will appear here.', 'trophy');
});
