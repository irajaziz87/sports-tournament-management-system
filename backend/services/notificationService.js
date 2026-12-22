/**
 * Creates notifications. Every function accepts an optional MongoDB session so the
 * notifications are written INSIDE the caller's transaction (all-or-nothing).
 */
const { User, Player, Team, Notification } = require('../models');

/** Inserts one notification per user (duplicates and empty ids removed) */
async function notifyUsers(userIds, { type, title, message, link, tournament }, session) {
  const unique = [...new Set(userIds.filter(Boolean).map(String))];
  if (!unique.length) return;
  await Notification.insertMany(
    unique.map((user) => ({ user, type, title, message, link, tournament })),
    { session }
  );
}

async function notifyAdmins(payload, session) {
  const admins = await User.find({ role: 'admin', isActive: true }, '_id').session(session || null).lean();
  await notifyUsers(admins.map((a) => a._id), payload, session);
}

/**
 * Finds the login accounts behind participants.
 *   Player -> the player's own user account (if it has one)
 *   Team   -> accounts of the captain and every member
 * Returns a Map: participantId (string) -> [userId, ...]
 */
async function usersOfParticipants(participantModel, ids, session) {
  const map = new Map(ids.filter(Boolean).map((id) => [String(id), []]));
  if (!map.size) return map;

  if (participantModel === 'Player') {
    const players = await Player.find({ _id: { $in: [...map.keys()] } }, 'user').session(session || null).lean();
    players.forEach((p) => { if (p.user) map.get(String(p._id)).push(p.user); });
    return map;
  }

  const teams = await Team.find({ _id: { $in: [...map.keys()] } }, 'captain members.player').session(session || null).lean();
  const playerIds = teams.flatMap((t) => [t.captain, ...t.members.map((m) => m.player)]).filter(Boolean);
  const players = await Player.find({ _id: { $in: playerIds } }, 'user').session(session || null).lean();
  const userOfPlayer = new Map(players.map((p) => [String(p._id), p.user]));
  teams.forEach((t) => {
    const users = [t.captain, ...t.members.map((m) => m.player)].map((p) => userOfPlayer.get(String(p))).filter(Boolean);
    map.set(String(t._id), users);
  });
  return map;
}

/** Notifies everyone behind the given participants */
async function notifyParticipants(participantModel, ids, payload, session) {
  const map = await usersOfParticipants(participantModel, ids, session);
  await notifyUsers([...map.values()].flat(), payload, session);
}

module.exports = { notifyUsers, notifyAdmins, usersOfParticipants, notifyParticipants };
