/**
 * notifications collection - per-user messages.
 * ONE-TO-MANY: one user has many notifications.
 * TTL INDEX: MongoDB automatically deletes notifications 90 days after creation.
 */
const mongoose = require('mongoose');
const { NOTIFICATION_TYPES } = require('../utils/constants');

const NINETY_DAYS = 90 * 24 * 60 * 60;

const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: [true, 'User is required'] },
    type: {
      type: String,
      required: true,
      enum: { values: NOTIFICATION_TYPES, message: 'Invalid notification type: {VALUE}' },
    },
    title: { type: String, required: [true, 'Title is required'], trim: true, maxlength: 100 },
    message: { type: String, required: [true, 'Message is required'], trim: true, maxlength: 500 },
    link: { type: String, trim: true },
    tournament: { type: mongoose.Schema.Types.ObjectId, ref: 'Tournament' },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// COMPOUND INDEX: unread badge count + newest-first list for one user
notificationSchema.index({ user: 1, isRead: 1, createdAt: -1 });
// TTL INDEX: background thread removes documents older than 90 days
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: NINETY_DAYS });

notificationSchema.set('toJSON', { versionKey: false });

module.exports = mongoose.model('Notification', notificationSchema);
