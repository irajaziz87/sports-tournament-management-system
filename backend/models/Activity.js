/**
 * activities collection - CAPPED collection for the dashboard "Recent activity" feed.
 * Capped = fixed size (1 MB / max 1000 docs); MongoDB keeps insertion order and
 * automatically overwrites the oldest documents when full.
 *
 * NOTE: MongoDB does not allow writes to capped collections inside a transaction,
 * so activities are logged right AFTER a transaction commits (see utils/activity.js).
 */
const mongoose = require('mongoose');
const { ENTITY_TYPES } = require('../utils/constants');

const activitySchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    actorName: { type: String, trim: true },
    action: { type: String, required: true, enum: ['created', 'updated', 'deleted', 'registered', 'approved', 'rejected', 'generated', 'completed', 'login'] },
    entityType: { type: String, required: true, enum: ENTITY_TYPES },
    entityId: { type: mongoose.Schema.Types.ObjectId },
    description: { type: String, required: true, trim: true, maxlength: 300 },
    createdAt: { type: Date, default: Date.now },
  },
  {
    capped: { size: 1024 * 1024, max: 1000 },
    versionKey: false,
  }
);

module.exports = mongoose.model('Activity', activitySchema);
