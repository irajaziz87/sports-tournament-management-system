/**
 * Logs an entry in the capped `activities` collection.
 * Called AFTER a transaction commits (capped collections reject transactional writes).
 * Never throws: a failed activity log must not break the main operation.
 */
const Activity = require('../models/Activity');

async function logActivity({ actor, action, entityType, entityId, description }) {
  try {
    await Activity.create({
      actor: actor?._id || actor,
      actorName: actor?.name,
      action,
      entityType,
      entityId,
      description,
    });
  } catch (err) {
    console.warn('Activity log failed:', err.message);
  }
}

module.exports = { logActivity };
