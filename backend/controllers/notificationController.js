/**
 * Notifications - /api/notifications  (always the logged-in user's own)
 * Uses the compound index { user, isRead, createdAt }. Old notifications are removed
 * automatically by the TTL index after 90 days.
 */
const { Notification } = require('../models');
const ApiError = require('../utils/ApiError');
const { paging, paginate } = require('../utils/query');

/** GET /api/notifications  ?unread=true&type= */
async function listNotifications(req, res) {
  const filter = { user: req.user._id };
  if (req.query.unread === 'true') filter.isRead = false;
  if (req.query.type) filter.type = req.query.type;
  const [result, unread] = await Promise.all([
    paginate(Notification, filter, { ...paging(req.query, 20), sort: { createdAt: -1, _id: -1 }, populate: { path: 'tournament', select: 'name' } }),
    Notification.countDocuments({ user: req.user._id, isRead: false }),
  ]);
  res.json({ success: true, ...result, unread });
}

/** PATCH /api/notifications/:id/read */
async function markRead(req, res) {
  // filter by user too: nobody can touch another user's notification
  const n = await Notification.findOneAndUpdate({ _id: req.params.id, user: req.user._id }, { $set: { isRead: true } }, { returnDocument: 'after' });
  if (!n) throw new ApiError(404, 'Notification not found');
  const unread = await Notification.countDocuments({ user: req.user._id, isRead: false });
  res.json({ success: true, message: 'Marked as read', data: n, unread });
}

/** PATCH /api/notifications/read-all */
async function markAllRead(req, res) {
  const { modifiedCount } = await Notification.updateMany({ user: req.user._id, isRead: false }, { $set: { isRead: true } });
  res.json({ success: true, message: `${modifiedCount} notification(s) marked as read`, data: { modified: modifiedCount }, unread: 0 });
}

/** DELETE /api/notifications/:id */
async function deleteNotification(req, res) {
  const n = await Notification.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  if (!n) throw new ApiError(404, 'Notification not found');
  res.json({ success: true, message: 'Notification deleted', data: { _id: n._id } });
}

module.exports = { listNotifications, markRead, markAllRead, deleteNotification };
