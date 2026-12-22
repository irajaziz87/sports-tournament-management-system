/**
 * Rankings (all roles): top players / teams, overall or per sport.
 * API: GET /api/stats/rankings/players | /teams ?sport=&limit=10
 */
import { api } from '../api.js';
import { initPage } from '../layout.js';
import { barChart } from '../charts.js';
import { fillSportSelect } from '../components.js';
import { $, $$, esc, entity, avatar, fmtPct, loadInto, renderTable, emptyHtml, DEFAULT_TEAM_LOGO } from '../ui.js';

const { user } = await initPage({ roles: ['admin', 'player', 'viewer'], active: 'rankings', title: 'Rankings' });
await fillSportSelect($('#sportFilter'));

let kind = 'players';

async function load() {
  const isTeam = kind === 'teams';
  $('#tableTitle').textContent = isTeam ? 'Top teams' : 'Top players';
  const tableEl = $('#rankingTable');
  const rows = await loadInto(tableEl, async () => (await api.get(`/stats/rankings/${kind}`, { sport: $('#sportFilter').value, limit: 10 })).data);

  if (!rows) {
    $('#podium').innerHTML = '';
    $('#winsChart').innerHTML = emptyHtml('Waiting for data', 'Filled by the rankings aggregation (Stage 9).', 'chart');
    return;
  }
  const who = (r) => (isTeam ? r.team : r.player);
  const myId = user.player?._id;

  // Podium for the top 3
  const top = rows.slice(0, 3);
  $('#podium').innerHTML = top.length ? `<div class="podium">${[top[1], top[0], top[2]].filter(Boolean).map((r) => {
    const rank = rows.indexOf(r) + 1;
    const e = who(r) || {};
    return `<div class="card podium-place${rank === 1 ? ' first' : ''}">
      <div class="podium-rank">${rank}</div>
      ${avatar(isTeam ? e.logo : e.profilePicture, { size: rank === 1 ? 'xl' : 'lg', square: isTeam, fallback: isTeam ? DEFAULT_TEAM_LOGO : undefined })}
      <div class="bold">${esc(e.name || '—')}</div>
      <div class="small muted">${esc(r.sport?.name || r.sport || '')}</div>
      <div class="podium-value">${r.wins} wins</div>
      <div class="small muted">${fmtPct(r.winPct)} win rate · ${r.played} played</div>
    </div>`;
  }).join('')}</div>` : '';

  renderTable(tableEl, {
    rows,
    emptyTitle: 'No results recorded yet',
    columns: [
      { label: '#', render: (r) => `<span class="pos${rows.indexOf(r) === 0 ? ' top' : ''}">${rows.indexOf(r) + 1}</span>` },
      { label: isTeam ? 'Team' : 'Player', render: (r) => entity(who(r), { kind: isTeam ? 'Team' : 'Player', sub: esc(r.sport?.name || r.sport || '') }) },
      { label: 'Played', num: true, render: (r) => r.played },
      { label: 'W', num: true, render: (r) => `<span class="bold">${r.wins}</span>` },
      { label: 'D', num: true, render: (r) => r.draws ?? 0 },
      { label: 'L', num: true, render: (r) => r.losses },
      { label: 'Win %', num: true, render: (r) => fmtPct(r.winPct) },
    ],
  });
  // highlight the logged-in player's row
  if (!isTeam && myId) {
    const idx = rows.findIndex((r) => String(r.player?._id) === String(myId));
    if (idx >= 0) tableEl.querySelectorAll('tbody tr')[idx]?.classList.add('highlight');
  }

  barChart($('#winsChart'), {
    data: rows.map((r) => ({ label: who(r)?.name || '—', wins: r.wins })),
    series: [{ key: 'wins', label: 'Wins' }],
    emptyText: 'No wins recorded yet',
  });
}

$$('#kindTabs button').forEach((btn) => btn.addEventListener('click', () => {
  kind = btn.dataset.kind;
  $$('#kindTabs button').forEach((b) => b.classList.toggle('active', b === btn));
  load();
}));
$('#sportFilter').addEventListener('change', load);
load();
