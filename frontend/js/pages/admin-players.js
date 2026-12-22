/**
 * Admin > Players: searchable / sortable / paginated table, add, edit, view, delete, photo upload.
 * API: GET/POST /api/players, GET/PATCH/DELETE /api/players/:id, PATCH /api/players/:id/image
 */
import { api } from '../api.js';
import { icon } from '../icons.js';
import { initPage } from '../layout.js';
import { createList, findRow } from '../list.js';
import { fillSportSelect, getSports } from '../components.js';
import {
  $, esc, entity, badge, fmtDate, fmtPct, options, formModal, fillForm, openModal, confirmDialog,
  runAction, renderTable, toast, getParam, loaderHtml, errorHtml, avatar,
} from '../ui.js';

await initPage({ roles: ['admin'], active: 'players', title: 'Players' });
await fillSportSelect($('#sportFilter'));

const table = $('#playerTable');
const winPct = (s) => (s?.matchesPlayed ? (s.wins / s.matchesPlayed) * 100 : null);

const list = createList({
  endpoint: '/players',
  container: table,
  paginationEl: $('#pagination'),
  filtersEl: $('#filters'),
  sort: 'name',
  render(rows, res, ctl) {
    renderTable(table, {
      rows,
      sort: ctl.state.sort,
      onSort: (s) => ctl.setSort(s),
      emptyTitle: 'No players found',
      emptyText: 'Change the filters or add a new player.',
      columns: [
        { label: 'Player', sortKey: 'name', render: (p) => entity(p, { sub: esc(p.email) }) },
        { label: 'Sport', render: (p) => esc(p.sport?.name || '—') },
        { label: 'Age', sortKey: 'age', num: true, render: (p) => p.age },
        { label: 'Gender', render: (p) => esc(p.gender) },
        { label: 'City', sortKey: 'city', render: (p) => esc(p.city) },
        { label: 'W / L / D', sortKey: 'stats.wins', num: true, render: (p) => `<span class="bold">${p.stats?.wins ?? 0}</span> / ${p.stats?.losses ?? 0} / ${p.stats?.draws ?? 0}` },
        { label: 'Status', render: (p) => badge(p.status) },
        {
          label: '',
          render: (p) => `<div class="actions">
            <button class="btn btn-ghost btn-icon" data-view="${p._id}" title="View" aria-label="View ${esc(p.name)}">${icon('eye')}</button>
            <button class="btn btn-ghost btn-icon" data-edit="${p._id}" title="Edit" aria-label="Edit ${esc(p.name)}">${icon('edit')}</button>
            <button class="btn btn-ghost btn-icon" data-delete="${p._id}" title="Delete" aria-label="Delete ${esc(p.name)}">${icon('trash')}</button>
          </div>`,
        },
      ],
    });
  },
});
list.load();

async function fields() {
  let sports = [];
  try { sports = await getSports(); } catch { /* shown as empty select */ }
  return `
    <div class="form-grid">
      <div class="field"><label for="p-name" class="required">Full name</label><input class="input" id="p-name" name="name" required maxlength="60"></div>
      <div class="field"><label for="p-email" class="required">Email</label><input class="input" type="email" id="p-email" name="email" required></div>
      <div class="field"><label for="p-age" class="required">Age</label><input class="input" type="number" id="p-age" name="age" min="8" max="70" required></div>
      <div class="field"><label for="p-gender" class="required">Gender</label><select class="select" id="p-gender" name="gender" required>${options(['Male', 'Female', 'Other'], '', 'Select')}</select></div>
      <div class="field"><label for="p-city" class="required">City</label><input class="input" id="p-city" name="city" required maxlength="50"></div>
      <div class="field"><label for="p-phone">Phone</label><input class="input" id="p-phone" name="phone" pattern="[0-9+\\- ]{7,15}" placeholder="0300-1234567"></div>
      <div class="field"><label for="p-sport" class="required">Primary sport</label><select class="select" id="p-sport" name="sport" required>${options(sports.map((s) => ({ value: s._id, label: s.name })), '', 'Select')}</select></div>
      <div class="field"><label for="p-status">Status</label><select class="select" id="p-status" name="status">${options(['active', 'inactive', 'suspended'], 'active')}</select></div>
      <div class="field span-2"><label for="p-photo">Profile picture</label><input class="input" type="file" id="p-photo" name="image" accept="image/png,image/jpeg,image/webp"><span class="hint">JPG, PNG or WebP, up to 2 MB.</span></div>
    </div>`;
}

async function openPlayerForm(player) {
  formModal({
    title: player ? `Edit ${player.name}` : 'Add player',
    size: 'lg',
    fields: await fields(),
    submitText: player ? 'Save changes' : 'Create player',
    onOpen(form) { if (player) fillForm(form, player); },
    async onSubmit(values, form) {
      const res = player ? await api.patch(`/players/${player._id}`, values) : await api.post('/players', values);
      const file = form.elements.image.files[0];
      if (file) await api.upload(`/players/${res.data._id}/image`, file);
      toast(player ? 'Player updated' : 'Player created');
      list.load();
    },
  });
}

async function viewPlayer(id) {
  const modal = openModal({ title: 'Player profile', size: 'lg', body: loaderHtml() });
  try {
    const { data: p } = await api.get(`/players/${id}`);
    const s = p.stats || {};
    modal.body.innerHTML = `
      <div class="profile-head">
        ${avatar(p.profilePicture, { size: 'lg' })}
        <div class="grow"><h2>${esc(p.name)}</h2><p class="muted">${esc(p.sport?.name || '')} · ${esc(p.city)}</p></div>
        ${badge(p.status)}
      </div>
      <div class="grid grid-4 mt-3">
        <div class="stat"><div><div class="stat-value">${s.matchesPlayed ?? 0}</div><div class="stat-label">Matches</div></div></div>
        <div class="stat"><div><div class="stat-value">${s.wins ?? 0}</div><div class="stat-label">Wins</div></div></div>
        <div class="stat"><div><div class="stat-value">${fmtPct(winPct(s))}</div><div class="stat-label">Win rate</div></div></div>
        <div class="stat"><div><div class="stat-value">${s.tournamentsWon ?? 0}</div><div class="stat-label">Titles</div></div></div>
      </div>
      <dl class="kv mt-3">
        <dt>Email</dt><dd>${esc(p.email)}</dd>
        <dt>Phone</dt><dd>${esc(p.phone || '—')}</dd>
        <dt>Age / gender</dt><dd>${p.age} · ${esc(p.gender)}</dd>
        <dt>Registered</dt><dd>${fmtDate(p.registrationDate)}</dd>
        <dt>Login account</dt><dd>${p.user ? 'Linked (1:1 with users)' : 'No account'}</dd>
        <dt>Teams</dt><dd>${(p.teams || []).length ? `<div class="member-chips">${p.teams.map((t) => `<span class="chip">${avatar(t.logo, { square: true })}${esc(t.name)}</span>`).join('')}</div>` : '—'}</dd>
      </dl>`;
  } catch (err) {
    modal.body.innerHTML = errorHtml(err);
  }
}

$('#addPlayerBtn').addEventListener('click', () => openPlayerForm(null));

table.addEventListener('click', async (e) => {
  const view = e.target.closest('[data-view]');
  const edit = e.target.closest('[data-edit]');
  const del = e.target.closest('[data-delete]');
  if (view) viewPlayer(view.dataset.view);
  if (edit) openPlayerForm(findRow(list, edit.dataset.edit));
  if (del) {
    const p = findRow(list, del.dataset.delete);
    const ok = await confirmDialog({ title: 'Delete player?', message: `Delete <strong>${esc(p.name)}</strong>? Refused while the player has registrations or matches.`, confirmText: 'Delete', danger: true });
    if (ok && await runAction(del, () => api.del(`/players/${p._id}`), 'Player deleted')) list.load();
  }
});

// Deep link from notifications: /pages/admin/players.html?id=...
if (getParam('id')) viewPlayer(getParam('id'));
