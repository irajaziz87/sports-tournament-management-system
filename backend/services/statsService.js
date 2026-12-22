/**
 * Keeps the CACHED stats embedded in players / teams (stats.wins, stats.matchesPlayed, ...)
 * in step with the results. Every function takes the caller's transaction session, so
 * a result and the stats it changes are committed together.
 *
 * sign = +1 adds a result / title / entry, sign = -1 removes it again (used by cascade deletes).
 * One bulkWrite() sends all the $inc updates to MongoDB in a single round trip.
 */
const { Player, Team } = require('../models');

const modelFor = (participantModel) => (participantModel === 'Team' ? Team : Player);

/** Win / loss / draw counters for both sides of one result. Byes and abandoned matches do not count. */
async function applyResultStats(result, sign, session) {
  if (!['normal', 'walkover'].includes(result.resultType)) return;
  const sides = [result.participantA, result.participantB].filter(Boolean);
  const ops = sides.map((id) => {
    let outcome = 'losses';
    if (result.isDraw) outcome = 'draws';
    else if (String(result.winner) === String(id)) outcome = 'wins';
    return { updateOne: { filter: { _id: id }, update: { $inc: { 'stats.matchesPlayed': sign, [`stats.${outcome}`]: sign } } } };
  });
  if (ops.length) await modelFor(result.participantModel).bulkWrite(ops, { session });
}

/** stats.tournamentsPlayed - counted when the tournament's fixtures are generated */
async function applyTournamentEntries(participantModel, ids, sign, session) {
  if (!ids.length) return;
  await modelFor(participantModel).updateMany({ _id: { $in: ids } }, { $inc: { 'stats.tournamentsPlayed': sign } }, { session });
}

/** stats.tournamentsWon - the champion */
async function applyTitle(participantModel, id, sign, session) {
  if (!id) return;
  await modelFor(participantModel).updateOne({ _id: id }, { $inc: { 'stats.tournamentsWon': sign } }, { session });
}

module.exports = { applyResultStats, applyTournamentEntries, applyTitle };
