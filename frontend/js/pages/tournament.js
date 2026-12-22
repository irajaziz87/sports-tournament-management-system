/**
 * Tournament details (all roles).
 *  - everyone: overview, participants, fixtures & results, standings or bracket
 *  - player:   register (individual, or one of the teams they captain) / withdraw
 *  - admin:    edit, change status, generate fixtures, record results, review registrations, delete
 * API: GET /tournaments/:id, /tournaments/:id/matches, /tournaments/:id/registrations, ...
 */
import { api } from '../api.js';
import { icon } from '../icons.js';
import { initPage } from '../layout.js';
import {
  $, $$, esc, badge, entity, fmtDate, fmtMoney, FORMAT_LABELS, DEFAULT_BANNER, getParam, loadInto,
  errorHtml, emptyHtml, applyWidths, initTabs, confirmDialog, runAction, renderTable, fmtRelative,
  formModal, options, toast, capitalize,
} from '../ui.js';
import { fixturesByRound, bracketHtml, standingsHtml, bindFixtureActions } from '../components.js';
import { openTournamentForm } from '../tournament-form.js';
import { approveRegistration, rejectRegistration, editRegistration } from '../registration-actions.js';

const { user } = await initPage({ roles: ['admin', 'player', 'viewer'], active: 'tournaments', title: 'Tournament' });
const isAdmin = user.role === 'admin';
const id = getParam('id');
const root = $('#tournamentRoot');

let tournament = null;
let matches = null; // loaded lazily for fixtures / bracket tabs
let activateTab = null;
let currentTab = 'overview';
let fixtureActionsBound = false;
let regStatus = '';
let regRows = [];

if (!id) {
  root.innerHTML = emptyHtml('No tournament selected', '<a href="/pages/tournaments.html">Back to tournaments</a>', 'trophy');
} else {
  await loadTournament();
}

async function loadTournament() {
  const ok = await loadInto(root, async () => {
    const res = await api.get(`/tournaments/${id}`);
    tournament = { ...res.data, counts: res.data.counts || res.counts, myRegistration: res.data.myRegistration ?? res.myRegistration ?? null };
    return true;
  });
  if (!ok) return;
  document.title = `${tournament.name} · SportsHub`;
  renderHeader();
  renderOverview();
  renderMyRegistration();
  $('#tournamentBody').classList.remove('hidden');
  const isKnockout = tournament.format === 'knockout';
  $('#tableTab').textContent = isKnockout ? 'Bracket' : tournament.format === 'group_stage' ? 'Groups & bracket' : 'Standings';
  if (isAdmin) $('#registrationsTab').classList.remove('hidden');
  if (!activateTab) activateTab = initTabs($('#tabsRoot'), onTab);
  const wanted = window.location.hash.replace('#', '');
  activateTab(['participants', 'fixtures', 'table', 'registrations'].includes(wanted) ? wanted : currentTab);
}

function onTab(name) {
  currentTab = name;
  if (name === 'participants') renderParticipants();
  if (name === 'fixtures') renderFixtures();
  if (name === 'table') renderTableTab();
  if (name === 'registrations') renderRegistrations();
}

/* ------------------------------------------------------------------ */
/* Header + actions                                                    */
/* ------------------------------------------------------------------ */
function renderHeader() {
  const t = tournament;
  const canGenerate = isAdmin && !t.fixturesGenerated && ['upcoming', 'registration_open', 'ongoing'].includes(t.status);
  const adminActions = isAdmin ? `
    <div class="page-actions">
      ${canGenerate ? `<button class="btn btn-primary" id="generateBtn">${icon('zap')}Generate fixtures</button>` : ''}
      ${t.format === 'group_stage' && t.fixturesGenerated ? `<button class="btn btn-secondary" id="knockoutBtn">${icon('zap')}Generate knockout stage</button>` : ''}
      <select class="select" id="statusSelect" aria-label="Change status">${options(['upcoming', 'registration_open', 'ongoing', 'completed', 'cancelled'], t.status)}</select>
      <button class="btn btn-secondary" id="editBtn">${icon('edit')}Edit</button>
      <button class="btn btn-danger btn-icon" id="deleteBtn" title="Delete tournament" aria-label="Delete tournament">${icon('trash')}</button>
    </div>` : '';

  root.innerHTML = `
    <div class="t-hero">
      <img src="${esc(t.banner || DEFAULT_BANNER)}" data-fallback="${DEFAULT_BANNER}" alt="">
      <div class="t-hero-content">
        <div>
          <div class="row row-wrap">${badge(t.status)}<span class="badge plain">${esc(FORMAT_LABELS[t.format])}</span><span class="badge plain">${esc(capitalize(t.participantType))}</span></div>
          <h1 class="mt-1">${esc(t.name)}</h1>
          <div class="t-hero-meta">
            <span>${icon('ball')}${esc(t.sport?.name || '')}</span>
            <span>${icon('calendar')}${fmtDate(t.startDate)} – ${fmtDate(t.endDate)}</span>
            <span>${icon('pin')}${esc(t.location?.venue || '')}, ${esc(t.location?.city || '')}</span>
          </div>
        </div>
        ${adminActions}
      </div>
    </div>`;

  if (t.winner) {
    const kind = t.winnerModel || (t.participantType === 'team' ? 'Team' : 'Player');
    $('#championBox').innerHTML = `<div class="champion">${icon('trophy')}<div><div class="small">Champion</div>${entity(t.winner, { kind, size: '' })}</div></div>`;
  } else {
    $('#championBox').innerHTML = '';
  }

  if (!isAdmin) return;
  $('#editBtn').addEventListener('click', () => openTournamentForm(tournament, () => loadTournament()));
  $('#statusSelect').addEventListener('change', async (e) => {
    const next = e.target.value;
    const ok = await confirmDialog({ title: 'Change status?', message: `Change status to <strong>${esc(capitalize(next))}</strong>?`, confirmText: 'Change' });
    if (!ok) { e.target.value = tournament.status; return; }
    const res = await runAction(e.target, () => api.patch(`/tournaments/${id}/status`, { status: next }), 'Status updated');
    if (res) loadTournament(); else e.target.value = tournament.status;
  });
  $('#deleteBtn').addEventListener('click', async (e) => {
    const button = e.currentTarget; // currentTarget is null after an await
    const ok = await confirmDialog({
      title: 'Delete tournament?',
      message: `This permanently deletes <strong>${esc(t.name)}</strong> with all its registrations, matches, results and notifications (one cascading transaction).`,
      confirmText: 'Delete everything',
      danger: true,
    });
    if (ok && await runAction(button, () => api.del(`/tournaments/${id}`), 'Tournament deleted')) {
      window.location.href = '/pages/tournaments.html';
    }
  });
  $('#generateBtn')?.addEventListener('click', async (e) => {
    const button = e.currentTarget; // currentTarget is null after an await
    const ok = await confirmDialog({
      title: 'Generate fixtures?',
      message: `Creates every match for the <strong>${t.counts?.approved ?? 'approved'}</strong> approved participants (${esc(FORMAT_LABELS[t.format])}). The tournament becomes <em>ongoing</em> and registration closes.`,
      confirmText: 'Generate',
    });
    if (ok && await runAction(button, () => api.post(`/tournaments/${id}/generate-fixtures`), 'Fixtures generated')) {
      matches = null;
      currentTab = 'fixtures';
      loadTournament();
    }
  });
  $('#knockoutBtn')?.addEventListener('click', async (e) => {
    const button = e.currentTarget; // currentTarget is null after an await
    const ok = await confirmDialog({ title: 'Generate knockout stage?', message: `The top ${t.settings?.qualifiersPerGroup ?? 2} of each group advance. All group matches must be completed.`, confirmText: 'Generate' });
    if (ok && await runAction(button, () => api.post(`/tournaments/${id}/generate-fixtures`, { stage: 'knockout' }), 'Knockout stage generated')) {
      matches = null;
      loadTournament();
    }
  });
}

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */
function renderOverview() {
  const t = tournament;
  $('#description').textContent = t.description || 'No description provided.';
  $('#detailsList').innerHTML = `
    <dt>Sport</dt><dd>${esc(t.sport?.name || '—')}</dd>
    <dt>Format</dt><dd>${esc(FORMAT_LABELS[t.format])}${t.format === 'league' ? ` · ${t.settings?.legs === 2 ? 'home & away' : 'single leg'}` : ''}</dd>
    <dt>Participants</dt><dd>${t.participantType === 'team' ? 'Teams' : 'Individual players'}</dd>
    <dt>Venue</dt><dd>${esc(t.location?.venue || '')}, ${esc(t.location?.city || '')}</dd>
    <dt>Registration deadline</dt><dd>${fmtDate(t.registrationDeadline)}</dd>
    <dt>Dates</dt><dd>${fmtDate(t.startDate)} – ${fmtDate(t.endDate)}</dd>
    <dt>Entry fee</dt><dd>${fmtMoney(t.entryFee)}</dd>
    ${t.currentRound ? `<dt>Current round</dt><dd>${t.currentRound}</dd>` : ''}`;

  const approved = t.counts?.approved ?? t.approvedCount ?? 0;
  const pct = Math.round((approved / t.maxParticipants) * 100);
  $('#capacityBox').innerHTML = `
    <div class="row row-between"><span class="stat-value">${approved} / ${t.maxParticipants}</span><span class="muted small">${pct}% full</span></div>
    <div class="progress"><div class="progress-bar" data-width="${pct}"></div></div>
    ${t.counts?.pending ? `<span class="small muted">${t.counts.pending} registration(s) waiting for approval</span>` : ''}`;
  applyWidths($('#capacityBox'));

  const s = t.settings || {};
  const rules = [];
  if (t.format !== 'knockout') rules.push(['Win / draw / loss', `${s.pointsForWin ?? 3} / ${s.pointsForDraw ?? 1} / ${s.pointsForLoss ?? 0} pts`]);
  if (t.format === 'group_stage') rules.push(['Groups', `${s.groupCount} groups, top ${s.qualifiersPerGroup} advance`]);
  if (['knockout', 'group_stage'].includes(t.format)) rules.push(['Third-place match', s.thirdPlaceMatch ? 'Yes' : 'No']);
  const cfg = t.sport?.scoringConfig || {};
  if (t.sport?.scoringType === 'sets') rules.push(['Scoring', `Best of ${(cfg.setsToWin || 2) * 2 - 1} ${(cfg.periodLabel || 'set').toLowerCase()}s`]);
  else if (t.sport?.scoringType) rules.push(['Scoring', capitalize(t.sport.scoringType)]);
  rules.push(['Tie-breakers', 'Points, difference, scored, name']);
  $('#rulesList').innerHTML = rules.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
}

/* ------------------------------------------------------------------ */
/* Player registration                                                 */
/* ------------------------------------------------------------------ */
function renderMyRegistration() {
  const box = $('#myRegistrationBox');
  if (user.role !== 'player') { box.innerHTML = ''; return; }
  const t = tournament;
  const reg = t.myRegistration;
  const open = t.status === 'registration_open' && new Date() <= new Date(t.registrationDeadline);

  if (reg && reg.status !== 'withdrawn') {
    const canWithdraw = ['pending', 'approved'].includes(reg.status) && ['upcoming', 'registration_open'].includes(t.status);
    box.innerHTML = `
      <div class="alert ${reg.status === 'approved' ? 'alert-success' : reg.status === 'rejected' ? 'alert-danger' : 'alert-warning'} mt-0">
        ${icon(reg.status === 'approved' ? 'checkCircle' : 'info')}
        <div class="grow">You are registered${reg.team?.name ? ` with <strong>${esc(reg.team.name)}</strong>` : ''} · status <strong>${esc(capitalize(reg.status))}</strong>${reg.remarks ? ` - ${esc(reg.remarks)}` : ''}</div>
        ${canWithdraw ? '<button class="btn btn-secondary btn-sm" id="withdrawBtn">Withdraw</button>' : ''}
      </div><div class="mt-2"></div>`;
    $('#withdrawBtn')?.addEventListener('click', async (e) => {
    const button = e.currentTarget; // currentTarget is null after an await
      const ok = await confirmDialog({ title: 'Withdraw registration?', message: 'You can register again while registration is open.', confirmText: 'Withdraw', danger: true });
      if (ok && await runAction(button, () => api.patch(`/registrations/${reg._id}/withdraw`), 'Registration withdrawn')) loadTournament();
    });
    return;
  }
  if (!open) { box.innerHTML = ''; return; }

  box.innerHTML = `
    <div class="alert mt-0" id="register">
      ${icon('info')}
      <div class="grow">Registration is open until <strong>${fmtDate(t.registrationDeadline)}</strong>.${t.participantType === 'team' ? ' Team tournaments are entered by the team captain.' : ''}</div>
      <button class="btn btn-primary btn-sm" id="registerBtn">Register${t.participantType === 'team' ? ' a team' : ''}</button>
    </div><div class="mt-2"></div>`;
  $('#registerBtn').addEventListener('click', (e) => (t.participantType === 'team' ? registerTeam() : registerSelf(e.currentTarget)));
}

async function registerSelf(button) {
  const ok = await confirmDialog({ title: `Register for ${tournament.name}?`, message: `Entry fee: <strong>${fmtMoney(tournament.entryFee)}</strong>. An admin reviews every registration.`, confirmText: 'Register' });
  if (ok && await runAction(button, () => api.post(`/tournaments/${id}/register`, {}), 'Registration submitted - waiting for approval')) loadTournament();
}

async function registerTeam() {
  let teams = [];
  try {
    const res = await api.get('/teams', { sport: tournament.sport?._id, captain: user.player?._id, limit: 100 });
    teams = res.data.filter((t) => String(t.captain?._id || t.captain) === String(user.player?._id));
  } catch (err) {
    toast(err.message, 'error');
    return;
  }
  if (!teams.length) {
    toast(`You are not the captain of any ${tournament.sport?.name || ''} team.`, 'info');
    return;
  }
  formModal({
    title: `Register a team for ${tournament.name}`,
    size: 'sm',
    submitText: 'Register team',
    fields: `<div class="field"><label for="team" class="required">Team (you are captain)</label><select class="select" id="team" name="team" required>${options(teams.map((t) => ({ value: t._id, label: t.name })), teams[0]._id)}</select></div>`,
    async onSubmit(values) {
      await api.post(`/tournaments/${id}/register`, values);
      toast('Team registered - waiting for approval');
      loadTournament();
    },
  });
}

/* ------------------------------------------------------------------ */
/* Participants                                                        */
/* ------------------------------------------------------------------ */
async function renderParticipants() {
  const panel = $('#participantsPanel');
  await loadInto(panel, async () => {
    const { data } = await api.get(`/tournaments/${id}/registrations`, { status: 'approved', limit: 100, sort: 'seed' });
    const approved = data.filter((r) => r.status === 'approved');
    const kind = tournament.participantType === 'team' ? 'Team' : 'Player';
    panel.innerHTML = approved.length
      ? `<div class="grid grid-3">${approved.map((r) => `<div class="row">${r.seed ? `<span class="pos">${r.seed}</span>` : '<span class="pos">–</span>'}${entity(r.player || r.team, { kind, sub: esc(r.player?.city || (r.team ? 'Team' : '')) })}</div>`).join('')}</div>`
      : emptyHtml('No confirmed participants yet', 'Participants appear here once their registration is approved.', 'users');
  });
}

/* ------------------------------------------------------------------ */
/* Fixtures, bracket, standings                                        */
/* ------------------------------------------------------------------ */
async function loadMatches() {
  if (!matches) matches = (await api.get(`/tournaments/${id}/matches`)).data;
  return matches;
}

async function renderFixtures() {
  const panel = $('#fixturesPanel');
  await loadInto(panel, async () => {
    const list = await loadMatches();
    panel.innerHTML = list.length
      ? fixturesByRound(list, { admin: isAdmin })
      : `<div class="card">${emptyHtml('No fixtures yet', isAdmin ? 'Approve registrations, then click <strong>Generate fixtures</strong>.' : 'Fixtures appear once the organiser generates them.', 'calendar')}</div>`;
    if (isAdmin && !fixtureActionsBound) {
      fixtureActionsBound = true;
      bindFixtureActions(panel, (mid) => matches?.find((m) => m._id === mid), () => { matches = null; loadTournament(); });
    }
  });
}

async function renderTableTab() {
  const panel = $('#tablePanel');
  const t = tournament;
  const kind = t.participantType === 'team' ? 'Team' : 'Player';
  const myId = kind === 'Player' ? user.player?._id : null;

  if (t.format === 'knockout') {
    await loadInto(panel, async () => {
      const list = await loadMatches();
      panel.innerHTML = list.length ? bracketHtml(list) : emptyHtml('Bracket not drawn yet', 'The bracket is created when fixtures are generated.', 'trophy');
    });
    return;
  }

  let html = t.standings?.length
    ? standingsHtml(t.standings, { kind, highlight: myId })
    : emptyHtml('No standings yet', 'The table is created when fixtures are generated and updates after every result.', 'chart');

  if (t.format === 'group_stage') {
    try {
      const knockout = (await loadMatches()).filter((m) => m.stage === 'knockout');
      if (knockout.length) html += `<h3 class="mt-3">Knockout stage</h3><div class="mt-2">${bracketHtml(knockout)}</div>`;
    } catch (err) {
      html += errorHtml(err);
    }
  }
  panel.innerHTML = html;
}

/* ------------------------------------------------------------------ */
/* Registrations (admin)                                               */
/* ------------------------------------------------------------------ */
$$('#regStatusFilter button').forEach((btn) => btn.addEventListener('click', () => {
  regStatus = btn.dataset.status;
  $$('#regStatusFilter button').forEach((b) => b.classList.toggle('active', b === btn));
  renderRegistrations();
}));

async function renderRegistrations() {
  const panel = $('#registrationsPanel');
  await loadInto(panel, async () => {
    const { data } = await api.get(`/tournaments/${id}/registrations`, { status: regStatus, limit: 100, sort: 'seed' });
    regRows = data;
    const kind = tournament.participantType === 'team' ? 'Team' : 'Player';
    renderTable(panel, {
      rows: data,
      emptyTitle: 'No registrations',
      columns: [
        { label: 'Seed', render: (r) => (r.seed ? `<span class="pos">${r.seed}</span>` : '<span class="muted">–</span>') },
        { label: kind, render: (r) => entity(r.player || r.team, { kind, sub: esc(r.player?.email || '') }) },
        { label: 'Status', render: (r) => badge(r.status) + (r.remarks ? `<div class="xs muted">${esc(r.remarks)}</div>` : '') },
        { label: 'Payment', render: (r) => badge(r.paymentStatus) },
        { label: 'Registered', render: (r) => `<span class="muted">${fmtRelative(r.createdAt)}</span>` },
        {
          label: '',
          render: (r) => `<div class="actions">
            ${r.status === 'pending' ? `<button class="btn btn-success btn-sm" data-approve="${r._id}">Approve</button><button class="btn btn-secondary btn-sm" data-reject="${r._id}">Reject</button>` : ''}
            <button class="btn btn-ghost btn-icon" data-edit-reg="${r._id}" title="Seed & payment" aria-label="Seed and payment">${icon('edit')}</button>
          </div>`,
        },
      ],
    });
  });
}

$('#registrationsPanel').addEventListener('click', (e) => {
  const find = (attr) => regRows.find((r) => r._id === e.target.closest(`[${attr}]`)?.getAttribute(attr));
  const refresh = () => { renderRegistrations(); loadTournament(); };
  if (e.target.closest('[data-approve]')) approveRegistration(e.target.closest('[data-approve]'), find('data-approve'), refresh);
  if (e.target.closest('[data-reject]')) rejectRegistration(find('data-reject'), refresh);
  if (e.target.closest('[data-edit-reg]')) editRegistration(find('data-edit-reg'), renderRegistrations);
});
