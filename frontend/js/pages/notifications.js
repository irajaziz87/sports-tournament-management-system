/**
 * Notifications (all roles): list, mark read, mark all read, delete.
 * API: GET /api/notifications, PATCH /:id/read, PATCH /read-all, DELETE /:id
 */
import { api } from '../api.js';
import { icon } from '../icons.js';
import { initPage, setUnreadCount } from '../layout.js';
import { createList, findRow } from '../list.js';
import { $, esc, emptyHtml, fmtRelative, runAction } from '../ui.js';

await initPage({ roles: ['admin', 'player', 'viewer'], active: 'notifications', title: 'Notifications' });

const TYPE_ICONS = { registration: 'clipboard', approval: 'checkCircle', rejection: 'x', match: 'calendar', result: 'trophy', system: 'info' };
const container = $('#notificationList');

const list = createList({
  endpoint: '/notifications',
  container,
  paginationEl: $('#pagination'),
  filtersEl: $('#filters'),
  sort: '-createdAt',
  limit: 15,
  render(rows, res) {
    if (typeof res.unread === 'number') setUnreadCount(res.unread);
    container.innerHTML = rows.length ? rows.map((n) => {
      const link = n.link || (n.tournament ? `/pages/tournament.html?id=${n.tournament._id || n.tournament}` : '');
      return `<div class="notif${n.isRead ? '' : ' unread'}">
        <div class="notif-icon">${icon(TYPE_ICONS[n.type] || 'bell')}</div>
        <div class="notif-body">
          <div class="notif-title">${esc(n.title)}</div>
          <div class="notif-msg">${esc(n.message)}</div>
          <div class="notif-time">${fmtRelative(n.createdAt)}${link ? ` · <a href="${esc(link)}" data-open="${n._id}">Open</a>` : ''}</div>
        </div>
        <div class="row">
          ${n.isRead ? '' : `<button class="btn btn-ghost btn-sm" data-read="${n._id}">Mark read</button>`}
          <button class="btn btn-ghost btn-icon" data-delete="${n._id}" aria-label="Delete notification" title="Delete">${icon('trash')}</button>
        </div>
      </div>`;
    }).join('') : emptyHtml('You are all caught up', 'New notifications will appear here.', 'bell');
  },
});
list.load();

container.addEventListener('click', async (e) => {
  const read = e.target.closest('[data-read]');
  const del = e.target.closest('[data-delete]');
  const open = e.target.closest('[data-open]');
  if (read && await runAction(read, () => api.patch(`/notifications/${read.dataset.read}/read`))) list.load();
  if (del && await runAction(del, () => api.del(`/notifications/${del.dataset.delete}`), 'Notification deleted')) list.load();
  if (open && !findRow(list, open.dataset.open)?.isRead) {
    // mark as read in the background before following the link
    api.patch(`/notifications/${open.dataset.open}/read`).catch(() => {});
  }
});

$('#readAllBtn').addEventListener('click', async (e) => {
  if (await runAction(e.currentTarget, () => api.patch('/notifications/read-all'), 'All notifications marked as read')) {
    setUnreadCount(0);
    list.load();
  }
});
