/**
 * Admin > Reports: JSON preview + CSV download.
 * API: GET /api/reports/:type?tournament=  (add format=csv to download)
 */
import { api } from '../api.js';
import { icon } from '../icons.js';
import { initPage } from '../layout.js';
import { $, $$, esc, options, loadInto, renderTable, emptyHtml, runAction, capitalize } from '../ui.js';

await initPage({ roles: ['admin'], active: 'reports', title: 'Reports' });

const REPORTS = [
  { type: 'players', title: 'Players', icon: 'user', desc: 'Every player with sport, city and win / loss record.' },
  { type: 'teams', title: 'Teams', icon: 'shield', desc: 'Teams with captain, coach, squad size and results.' },
  { type: 'tournaments', title: 'Tournaments', icon: 'trophy', desc: 'Status, format, dates, capacity and champion.' },
  { type: 'registrations', title: 'Registrations', icon: 'clipboard', desc: 'Entries per tournament with status and payment.' },
  { type: 'results', title: 'Match results', icon: 'swords', desc: 'Completed matches with scores and winners.' },
];

let current = null;

$('#reportCards').innerHTML = REPORTS.map((r) => `
  <button type="button" class="card report-card text-left" data-report="${r.type}">
    <div class="stat-icon">${icon(r.icon)}</div>
    <h3>${esc(r.title)}</h3>
    <p>${esc(r.desc)}</p>
  </button>`).join('');

try {
  const { data } = await api.get('/tournaments', { limit: 100, sort: '-startDate' });
  $('#tournamentFilter').innerHTML = options(data.map((t) => ({ value: t._id, label: t.name })), '', 'All tournaments');
} catch {
  $('#tournamentFilter').innerHTML = options([], '', 'All tournaments');
}

/** Turns a key like "stats.wins" or "registrationDeadline" into a readable header */
const header = (key) => capitalize(key.replace(/\./g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'));

async function preview() {
  if (!current) return;
  const report = REPORTS.find((r) => r.type === current);
  $('#reportTitle').textContent = `${report.title} report`;
  $('#reportDesc').textContent = report.desc;
  $('#exportBtn').disabled = true;
  const tableEl = $('#reportTable');
  await loadInto(tableEl, async () => {
    const { data } = await api.get(`/reports/${current}`, { tournament: $('#tournamentFilter').value });
    if (!data.length) {
      tableEl.innerHTML = emptyHtml('This report is empty');
      return;
    }
    const keys = Object.keys(data[0]);
    renderTable(tableEl, {
      rows: data.slice(0, 50),
      columns: keys.map((k) => ({ label: header(k), render: (row) => esc(row[k] ?? '') })),
    });
    if (data.length > 50) tableEl.insertAdjacentHTML('beforeend', `<p class="small muted card-footer">Showing the first 50 of ${data.length} rows - the CSV contains all of them.</p>`);
    $('#exportBtn').disabled = false;
  });
}

$$('[data-report]').forEach((card) => card.addEventListener('click', () => {
  current = card.dataset.report;
  $$('[data-report]').forEach((c) => c.classList.toggle('active', c === card));
  preview();
}));
$('#tournamentFilter').addEventListener('change', preview);

$('#exportBtn').addEventListener('click', (e) => {
  const date = new Date().toISOString().slice(0, 10);
  runAction(e.currentTarget, () => api.download(`/reports/${current}`, { format: 'csv', tournament: $('#tournamentFilter').value }, `${current}-report-${date}.csv`), 'CSV downloaded');
});
