/**
 * Public landing page: live counters, tournaments and sports (no login needed).
 */
import { api } from '../api.js';
import { icon } from '../icons.js';
import { getSession, homeFor } from '../auth.js';
import { toggleTheme } from '../layout.js';
import { $, esc, loadInto, fmtNumber, applyWidths, emptyHtml, capitalize, DEFAULT_SPORT_IMAGE } from '../ui.js';
import { tournamentCard } from '../components.js';

$('#year').textContent = new Date().getFullYear();

// Theme toggle
const themeBtn = $('#themeToggle');
const setThemeIcon = () => { themeBtn.innerHTML = icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'); };
setThemeIcon();
themeBtn.addEventListener('click', () => { toggleTheme(); setThemeIcon(); });

// Logged-in users get a "Dashboard" button instead of Log in / Sign up
getSession().then((session) => {
  if (session) {
    const href = homeFor(session.user.role);
    $('#navAuth').innerHTML = `<a class="btn btn-primary" href="${href}">Go to dashboard</a>`;
    $('#heroActions').innerHTML = `<a class="btn btn-primary btn-lg" href="${href}">Open my dashboard</a><a class="btn btn-secondary btn-lg" href="/pages/tournaments.html">Browse tournaments</a>`;
  } else {
    $('#navAuth').innerHTML = '<a class="btn btn-secondary" href="/pages/login.html">Log in</a> <a class="btn btn-primary" href="/pages/register.html">Sign up</a>';
  }
});

// Feature tiles (static content)
const FEATURES = [
  ['trophy', 'Four formats', 'Knockout brackets with byes, round robin, home-and-away leagues and group stages.', ''],
  ['zap', 'Automatic fixtures', 'One click generates the whole schedule - the circle method for leagues, seeded brackets for knockouts.', 'green'],
  ['database', 'Atomic results', 'Recording a result updates the match, standings, next round and player stats in one transaction.', 'amber'],
  ['chart', 'Live rankings', 'Aggregation pipelines rank players and teams by wins, win rate and titles.', 'violet'],
];
$('#features').innerHTML = FEATURES.map(([ic, title, text, tone]) => `
  <div class="card feature">
    <div class="stat-icon ${tone}">${icon(ic)}</div>
    <h3>${esc(title)}</h3>
    <p>${esc(text)}</p>
  </div>`).join('');

// Live counters (GET /api/stats/public) - hidden until the endpoint exists
api.get('/stats/public').then(({ data }) => {
  const items = [['Sports', data.sports], ['Players', data.players], ['Teams', data.teams], ['Tournaments', data.tournaments], ['Matches played', data.matchesPlayed]];
  $('#heroStats').innerHTML = items.map(([label, value]) => `<div><div class="hero-stat-value">${fmtNumber(value)}</div><div class="hero-stat-label">${label}</div></div>`).join('');
}).catch(() => { $('#heroStats').innerHTML = ''; });

// Tournaments
const tournamentList = $('#tournamentList');
loadInto(tournamentList, async () => {
  const { data } = await api.get('/tournaments', { limit: 6, sort: '-startDate', status: '' });
  tournamentList.innerHTML = data.length
    ? `<div class="grid grid-cards">${data.map((t) => tournamentCard(t)).join('')}</div>`
    : emptyHtml('No tournaments yet', 'Check back soon.', 'trophy');
  applyWidths(tournamentList);
});

// Sports
const sportList = $('#sportList');
loadInto(sportList, async () => {
  const { data } = await api.get('/sports', { limit: 100, sort: 'name', status: 'active' });
  sportList.innerHTML = data.length
    ? `<div class="grid grid-cards">${data.map((s) => `
        <article class="card sport-card">
          <img src="${esc(s.image || DEFAULT_SPORT_IMAGE)}" data-fallback="${DEFAULT_SPORT_IMAGE}" alt="" loading="lazy">
          <div class="sport-card-body">
            <h3>${esc(s.name)}</h3>
            <p>${esc(s.description || '')}</p>
          </div>
          <div class="sport-card-footer">
            <span class="badge plain">${esc(capitalize(s.sportType))}</span>
            <span class="small muted">${esc(capitalize(s.scoringType))} scoring</span>
          </div>
        </article>`).join('')}</div>`
    : emptyHtml('No sports yet');
});
