/**
 * Admin > Teams: table, add/edit with roster editor (members[] embedded array), view, delete, logo upload.
 * API: GET/POST /api/teams, GET/PATCH/DELETE /api/teams/:id, PATCH /api/teams/:id/image
 */
import { api } from '../api.js';
import { icon } from '../icons.js';
import { initPage } from '../layout.js';
import { createList, findRow } from '../list.js';
import { fillSportSelect, getSports } from '../components.js';
import {
  $, $$, esc, entity, badge, options, formModal, fillForm, nest, openModal, confirmDialog, runAction,
  renderTable, toast, loaderHtml, errorHtml, avatar, DEFAULT_TEAM_LOGO,
} from '../ui.js';

await initPage({ roles: ['admin'], active: 'teams', title: 'Teams' });
await fillSportSelect($('#sportFilter'));

const table = $('#teamTable');

const list = createList({
  endpoint: '/teams',
  container: table,
  paginationEl: $('#pagination'),
  filtersEl: $('#filters'),
  sort: 'name',
  render(rows, res, ctl) {
    renderTable(table, {
      rows,
      sort: ctl.state.sort,
      onSort: (s) => ctl.setSort(s),
      emptyTitle: 'No teams found',
      columns: [
        { label: 'Team', sortKey: 'name', render: (t) => entity(t, { kind: 'Team', sub: esc(t.sport?.name || '') }) },
        { label: 'Captain', render: (t) => esc(t.captain?.name || '—') },
        { label: 'Coach', render: (t) => esc(t.coach?.name || '—') },
        { label: 'Members', num: true, render: (t) => t.memberCount ?? t.members?.length ?? 0 },
        { label: 'W / L / D', sortKey: 'stats.wins', num: true, render: (t) => `<span class="bold">${t.stats?.wins ?? 0}</span> / ${t.stats?.losses ?? 0} / ${t.stats?.draws ?? 0}` },
        { label: 'Titles', num: true, render: (t) => t.stats?.tournamentsWon ?? 0 },
        { label: 'Status', render: (t) => badge(t.status) },
        {
          label: '',
          render: (t) => `<div class="actions">
            <button class="btn btn-ghost btn-icon" data-view="${t._id}" title="View roster" aria-label="View ${esc(t.name)}">${icon('eye')}</button>
            <button class="btn btn-ghost btn-icon" data-edit="${t._id}" title="Edit" aria-label="Edit ${esc(t.name)}">${icon('edit')}</button>
            <button class="btn btn-ghost btn-icon" data-delete="${t._id}" title="Delete" aria-label="Delete ${esc(t.name)}">${icon('trash')}</button>
          </div>`,
        },
      ],
    });
  },
});
list.load();

/* ---------- Roster editor ---------- */
let allPlayers = [];
async function loadPlayers() {
  if (!allPlayers.length) allPlayers = (await api.get('/players', { limit: 100, sort: 'name', status: 'active' })).data;
  return allPlayers;
}

function memberRow(member = {}) {
  const playerId = member.player?._id || member.player || '';
  return `<div class="member-row" data-member>
    <select class="select" data-m="player" aria-label="Player" required>${options(allPlayers.map((p) => ({ value: p._id, label: `${p.name} (${p.sport?.name || '—'})` })), playerId, 'Select player')}</select>
    <input class="input" data-m="position" placeholder="Position" maxlength="30" value="${esc(member.position || '')}" aria-label="Position">
    <input class="input" type="number" data-m="jerseyNumber" min="0" max="99" placeholder="No." value="${member.jerseyNumber ?? ''}" aria-label="Jersey number">
    <button type="button" class="btn btn-ghost btn-icon" data-remove-member aria-label="Remove member">${icon('x')}</button>
  </div>`;
}

function readMembers(form) {
  return $$('[data-member]', form).map((row) => {
    const get = (k) => row.querySelector(`[data-m="${k}"]`).value.trim();
    const m = { player: get('player') };
    if (get('position')) m.position = get('position');
    if (get('jerseyNumber') !== '') m.jerseyNumber = Number(get('jerseyNumber'));
    return m;
  }).filter((m) => m.player);
}

/** Captain must be one of the members: rebuild its options when the roster changes */
function refreshCaptain(form, selected) {
  const ids = readMembers(form).map((m) => m.player);
  const current = selected ?? form.elements.captain.value;
  form.elements.captain.innerHTML = options(allPlayers.filter((p) => ids.includes(p._id)).map((p) => ({ value: p._id, label: p.name })), current, 'No captain');
}

async function openTeamForm(team) {
  let sports = [];
  try {
    [sports] = await Promise.all([getSports(), loadPlayers()]);
  } catch (err) {
    toast(err.isMissingEndpoint ? 'Teams need the sports & players APIs (backend Stage 5).' : err.message, 'error');
    return;
  }
  const members = team?.members?.length ? team.members : [{}];
  formModal({
    title: team ? `Edit ${team.name}` : 'Add team',
    size: 'lg',
    submitText: team ? 'Save changes' : 'Create team',
    fields: `
      <div class="form-grid">
        <div class="field"><label for="t-name" class="required">Team name</label><input class="input" id="t-name" name="name" required maxlength="60"></div>
        <div class="field"><label for="t-sport" class="required">Sport</label><select class="select" id="t-sport" name="sport" required>${options(sports.filter((s) => s.sportType === 'team').map((s) => ({ value: s._id, label: `${s.name} (squad ${s.teamSize?.min}–${s.teamSize?.max})` })), '', 'Select')}</select></div>
        <div class="field"><label for="t-coach">Coach name</label><input class="input" id="t-coach" name="coach.name" maxlength="60"></div>
        <div class="field"><label for="t-cphone">Coach phone</label><input class="input" id="t-cphone" name="coach.phone" pattern="[0-9+\\- ]{7,15}"></div>
        <div class="field"><label for="t-cemail">Coach email</label><input class="input" type="email" id="t-cemail" name="coach.email"></div>
        <div class="field"><label for="t-status">Status</label><select class="select" id="t-status" name="status">${options(['active', 'inactive'], 'active')}</select></div>
        <div class="field span-2">
          <span class="small bold muted">Roster <span class="muted">(embedded <code>members[]</code> - references to players)</span></span>
          <div id="memberRows">${members.map(memberRow).join('')}</div>
          <button type="button" class="btn btn-secondary btn-sm" id="addMemberBtn">${icon('plus')}Add member</button>
        </div>
        <div class="field"><label for="t-captain">Captain</label><select class="select" id="t-captain" name="captain"></select></div>
        <div class="field"><label for="t-logo">Logo</label><input class="input" type="file" id="t-logo" name="image" accept="image/png,image/jpeg,image/webp"></div>
      </div>`,
    onOpen(form) {
      if (team) fillForm(form, { ...team, captain: undefined });
      refreshCaptain(form, team?.captain?._id || team?.captain || '');
      $('#addMemberBtn', form).addEventListener('click', () => {
        $('#memberRows', form).insertAdjacentHTML('beforeend', memberRow());
      });
      form.addEventListener('click', (e) => {
        if (e.target.closest('[data-remove-member]')) {
          e.target.closest('[data-member]').remove();
          refreshCaptain(form);
        }
      });
      form.addEventListener('change', (e) => { if (e.target.dataset.m === 'player') refreshCaptain(form); });
    },
    async onSubmit(values, form) {
      const body = nest(values);
      body.members = readMembers(form);
      body.captain = values.captain || null;
      const res = team ? await api.patch(`/teams/${team._id}`, body) : await api.post('/teams', body);
      const file = form.elements.image.files[0];
      if (file) await api.upload(`/teams/${res.data._id}/image`, file);
      toast(team ? 'Team updated' : 'Team created');
      list.load();
    },
  });
}

async function viewTeam(id) {
  const modal = openModal({ title: 'Team roster', size: 'lg', body: loaderHtml() });
  try {
    const { data: t } = await api.get(`/teams/${id}`);
    modal.body.innerHTML = `
      <div class="profile-head">
        ${avatar(t.logo, { size: 'lg', square: true, fallback: DEFAULT_TEAM_LOGO })}
        <div class="grow"><h2>${esc(t.name)}</h2><p class="muted">${esc(t.sport?.name || '')} · Coach ${esc(t.coach?.name || '—')}</p></div>
        ${badge(t.status)}
      </div>
      <div class="table-wrap mt-3"><table class="table">
        <thead><tr><th>Player</th><th>Position</th><th class="num">No.</th><th></th></tr></thead>
        <tbody>${(t.members || []).map((m) => `<tr>
          <td>${entity(m.player, { sub: esc(m.player?.sport?.name || '') })}</td>
          <td>${esc(m.position || '—')}</td>
          <td class="num">${m.jerseyNumber ?? '—'}</td>
          <td>${String(t.captain?._id || t.captain) === String(m.player?._id) ? '<span class="badge badge-violet">Captain</span>' : ''}</td>
        </tr>`).join('')}</tbody>
      </table></div>`;
  } catch (err) {
    modal.body.innerHTML = errorHtml(err);
  }
}

$('#addTeamBtn').addEventListener('click', () => openTeamForm(null));

table.addEventListener('click', async (e) => {
  const view = e.target.closest('[data-view]');
  const edit = e.target.closest('[data-edit]');
  const del = e.target.closest('[data-delete]');
  if (view) viewTeam(view.dataset.view);
  if (edit) {
    // fetch the full team (members populated) before editing
    try {
      const { data } = await api.get(`/teams/${edit.dataset.edit}`);
      openTeamForm(data);
    } catch {
      openTeamForm(findRow(list, edit.dataset.edit));
    }
  }
  if (del) {
    const t = findRow(list, del.dataset.delete);
    const ok = await confirmDialog({ title: 'Delete team?', message: `Delete <strong>${esc(t.name)}</strong>? Refused while the team is registered in a tournament.`, confirmText: 'Delete', danger: true });
    if (ok && await runAction(del, () => api.del(`/teams/${t._id}`), 'Team deleted')) list.load();
  }
});
