/**
 * Player > My registrations (GET /api/registrations returns only the player's own entries).
 * Withdraw: PATCH /api/registrations/:id/withdraw
 */
import { api } from '../api.js';
import { initPage } from '../layout.js';
import { createList, findRow } from '../list.js';
import { $, esc, badge, fmtDate, fmtMoney, renderTable, confirmDialog, runAction, capitalize } from '../ui.js';

await initPage({ roles: ['player'], active: 'my-registrations', title: 'My Registrations' });

const table = $('#registrationTable');
const list = createList({
  endpoint: '/registrations',
  container: table,
  paginationEl: $('#pagination'),
  filtersEl: $('#filters'),
  sort: '-createdAt',
  render(rows) {
    renderTable(table, {
      rows,
      emptyTitle: 'No registrations yet',
      emptyText: 'Open tournaments are listed on the Tournaments page.',
      columns: [
        {
          label: 'Tournament',
          render: (r) => `<a class="bold" href="/pages/tournament.html?id=${r.tournament?._id}">${esc(r.tournament?.name || '—')}</a>
            <div class="xs muted">${esc(r.tournament?.sport?.name || '')} · starts ${fmtDate(r.tournament?.startDate)}</div>`,
        },
        { label: 'Entry', render: (r) => (r.team ? `Team · ${esc(r.team.name)}` : 'Individual') },
        { label: 'Tournament status', render: (r) => esc(capitalize(r.tournament?.status || '')) },
        { label: 'Fee', render: (r) => `${fmtMoney(r.tournament?.entryFee)} ${badge(r.paymentStatus)}` },
        { label: 'Status', render: (r) => badge(r.status) + (r.remarks ? `<div class="xs muted">${esc(r.remarks)}</div>` : '') },
        {
          label: '',
          render: (r) => (['pending', 'approved'].includes(r.status) && ['upcoming', 'registration_open'].includes(r.tournament?.status)
            ? `<div class="actions"><button class="btn btn-secondary btn-sm" data-withdraw="${r._id}">Withdraw</button></div>` : ''),
        },
      ],
    });
  },
});
list.load();

table.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-withdraw]');
  if (!btn) return;
  const reg = findRow(list, btn.dataset.withdraw);
  const ok = await confirmDialog({ title: 'Withdraw?', message: `Withdraw from <strong>${esc(reg.tournament?.name)}</strong>?`, confirmText: 'Withdraw', danger: true });
  if (ok && await runAction(btn, () => api.patch(`/registrations/${reg._id}/withdraw`), 'Registration withdrawn')) list.load();
});
