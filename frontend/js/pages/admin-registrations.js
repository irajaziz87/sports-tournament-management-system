/**
 * Admin > Registrations across all tournaments (pending first by default via ?status=pending).
 * API: GET /api/registrations, PATCH /api/registrations/:id/(approve|reject), PATCH /api/registrations/:id
 */
import { api } from '../api.js';
import { icon } from '../icons.js';
import { initPage } from '../layout.js';
import { createList, findRow } from '../list.js';
import { $, esc, entity, badge, fmtRelative, options, renderTable, getParam, capitalize } from '../ui.js';
import { approveRegistration, rejectRegistration, editRegistration } from '../registration-actions.js';

await initPage({ roles: ['admin'], active: 'registrations', title: 'Registrations' });

if (getParam('status')) $('#statusFilter').value = getParam('status');
try {
  const { data } = await api.get('/tournaments', { limit: 100, sort: '-startDate' });
  $('#tournamentFilter').innerHTML = options(data.map((t) => ({ value: t._id, label: t.name })), getParam('tournament') || '', 'All tournaments');
} catch {
  $('#tournamentFilter').innerHTML = options([], '', 'All tournaments');
}

const table = $('#registrationTable');
const list = createList({
  endpoint: '/registrations',
  container: table,
  paginationEl: $('#pagination'),
  filtersEl: $('#filters'),
  sort: '-createdAt',
  render(rows, res, ctl) {
    renderTable(table, {
      rows,
      sort: ctl.state.sort,
      onSort: (s) => ctl.setSort(s),
      emptyTitle: 'No registrations match these filters',
      columns: [
        {
          label: 'Participant',
          render: (r) => (r.team
            ? entity(r.team, { kind: 'Team', sub: 'Team entry' })
            : entity(r.player, { sub: esc(r.player?.email || '') })),
        },
        { label: 'Tournament', render: (r) => (r.tournament ? `<a href="/pages/tournament.html?id=${r.tournament._id}#registrations">${esc(r.tournament.name)}</a><div class="xs muted">${esc(capitalize(r.tournament.status || ''))}</div>` : '—') },
        { label: 'Seed', num: true, render: (r) => r.seed ?? '—' },
        { label: 'Payment', render: (r) => badge(r.paymentStatus) },
        { label: 'Status', render: (r) => badge(r.status) + (r.remarks ? `<div class="xs muted">${esc(r.remarks)}</div>` : '') },
        { label: 'Registered', sortKey: 'createdAt', render: (r) => `<span class="muted nowrap">${fmtRelative(r.createdAt)}</span>` },
        {
          label: '',
          render: (r) => `<div class="actions">
            ${r.status === 'pending' ? `<button class="btn btn-success btn-sm" data-approve="${r._id}">Approve</button><button class="btn btn-secondary btn-sm" data-reject="${r._id}">Reject</button>` : ''}
            <button class="btn btn-ghost btn-icon" data-edit="${r._id}" title="Seed & payment" aria-label="Seed and payment">${icon('edit')}</button>
          </div>`,
        },
      ],
    });
  },
});
list.load();

table.addEventListener('click', (e) => {
  const approve = e.target.closest('[data-approve]');
  const reject = e.target.closest('[data-reject]');
  const edit = e.target.closest('[data-edit]');
  if (approve) approveRegistration(approve, findRow(list, approve.dataset.approve), () => list.load());
  if (reject) rejectRegistration(findRow(list, reject.dataset.reject), () => list.load());
  if (edit) editRegistration(findRow(list, edit.dataset.edit), () => list.load());
});
