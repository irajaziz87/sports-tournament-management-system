/**
 * Fixtures & matches - /api/matches and /api/tournaments/:id/matches
 * Results are recorded through POST /api/matches/:id/result (see services/resultService.js).
 */
const { Match, Tournament, Registration, Team } = require('../models');
const ApiError = require('../utils/ApiError');
const { logActivity } = require('../utils/activity');
const { runTransaction } = require('../utils/transaction');
const { paging, sorting, pickFilters, paginate, toObjectId } = require('../utils/query');
const { MATCH_STATUS } = require('../utils/constants');
const { generateFixtures } = require('../services/fixtureService');
const { recordResult, updateProgress } = require('../services/resultService');
const { notifyParticipants } = require('../services/notificationService');

// refPath populate: participantA/B are Players or Teams depending on participantModel
const MATCH_POPULATE = [
  { path: 'participantA', select: 'name profilePicture logo city' },
  { path: 'participantB', select: 'name profilePicture logo city' },
  { path: 'result' },
  { path: 'sport', select: 'name scoringType scoringConfig' },
];
const LIST_POPULATE = [...MATCH_POPULATE, { path: 'tournament', select: 'name status format participantType' }];

/** POST /api/tournaments/:id/generate-fixtures  (admin) - body { stage: 'knockout' } for group stage -> knockout */
async function generate(req, res) {
  const stage = req.body?.stage;
  const { matches, participants } = await generateFixtures(req.params.id, { stage });
  const tournament = await Tournament.findById(req.params.id, 'name');
  const playable = matches.filter((m) => !m.isBye).length;
  const byes = matches.length - playable;
  await logActivity({
    actor: req.user, action: 'generated', entityType: 'Tournament', entityId: tournament._id,
    description: `Generated ${stage === 'knockout' ? 'the knockout stage' : `${playable} fixtures`} for "${tournament.name}"`,
  });
  res.status(201).json({
    success: true,
    message: `${playable} match(es) created for ${participants.length} participants${byes ? ` (${byes} bye${byes > 1 ? 's' : ''})` : ''}`,
    data: { matches: matches.length, byes, participants: participants.length },
  });
}

/** GET /api/tournaments/:id/matches  (public) - full fixture list / bracket, in order */
async function listForTournament(req, res) {
  if (!(await Tournament.exists({ _id: req.params.id }))) throw new ApiError(404, 'Tournament not found');
  const matches = await Match.find({ tournament: req.params.id })
    .sort({ round: 1, matchNumber: 1 }) // uses the compound index { tournament, round, matchNumber }
    .populate(MATCH_POPULATE)
    .lean();
  res.json({ success: true, data: matches });
}

/** Ids of the logged-in player and every team they play for */
async function myParticipantIds(user) {
  if (!user.player) return [];
  const teams = await Team.find({ 'members.player': user.player }, '_id').lean();
  return [user.player, ...teams.map((t) => t._id)];
}

/**
 * GET /api/matches  (logged in)
 * filters: tournament, status, from, to (scheduledAt range), mine=true, participant
 */
async function listMatches(req, res) {
  const filter = pickFilters(req.query, { tournament: { objectId: true }, status: { enum: MATCH_STATUS } });
  filter.isBye = { $ne: true }; // byes are not real matches

  if (req.query.from || req.query.to) {
    filter.scheduledAt = {};
    if (req.query.from) filter.scheduledAt.$gte = new Date(req.query.from);
    if (req.query.to) filter.scheduledAt.$lte = new Date(req.query.to);
    if (Object.values(filter.scheduledAt).some((d) => Number.isNaN(d.getTime()))) throw new ApiError(400, 'from / to must be valid dates');
  }

  let ids = null;
  if (req.query.mine === 'true') ids = await myParticipantIds(req.user);
  if (req.query.participant) ids = [toObjectId(req.query.participant, 'participant')];
  if (ids) filter.$or = [{ participantA: { $in: ids } }, { participantB: { $in: ids } }]; // two single-field indexes

  const result = await paginate(Match, filter, {
    ...paging(req.query),
    sort: sorting(req.query.sort, ['scheduledAt', 'round', 'matchNumber', 'createdAt'], 'scheduledAt'),
    populate: LIST_POPULATE,
  });
  res.json({ success: true, ...result });
}

/** GET /api/matches/:id  (logged in) */
async function getMatch(req, res) {
  const match = await Match.findById(req.params.id).populate(LIST_POPULATE).populate({ path: 'nextMatch', select: 'round roundName matchNumber' });
  if (!match) throw new ApiError(404, 'Match not found');
  res.json({ success: true, data: match });
}

/**
 * POST /api/matches  (admin) - an extra fixture in a league / round robin / group tournament
 * (for example a replay). Knockout brackets are only created by generate-fixtures.
 */
async function createMatch(req, res) {
  const { tournament: tournamentId, participantA, participantB, scheduledAt, venue, round, roundName, group } = req.body;
  const tournament = await Tournament.findById(tournamentId);
  if (!tournament) throw new ApiError(404, 'Tournament not found');
  if (tournament.format === 'knockout') throw new ApiError(400, 'Knockout matches come from the bracket - use Generate fixtures');
  if (!tournament.fixturesGenerated) throw new ApiError(400, 'Generate the fixtures first; extra matches can be added afterwards');
  if (['completed', 'cancelled'].includes(tournament.status)) throw new ApiError(400, `The tournament is ${tournament.status}`);
  if (String(participantA) === String(participantB)) throw new ApiError(400, 'A participant cannot play against itself');

  const key = tournament.participantType === 'team' ? 'team' : 'player';
  const approved = await Registration.countDocuments({ tournament: tournament._id, status: 'approved', [key]: { $in: [participantA, participantB] } });
  if (approved !== 2) throw new ApiError(400, 'Both participants must be approved entrants of this tournament');

  const last = await Match.findOne({ tournament: tournament._id }).sort({ matchNumber: -1 }).lean();
  const match = await Match.create({
    tournament: tournament._id,
    sport: tournament.sport,
    participantModel: tournament.participantType === 'team' ? 'Team' : 'Player',
    participantA,
    participantB,
    round: round || last?.round || 1,
    roundName: roundName || 'Extra match',
    stage: tournament.format === 'group_stage' ? 'group' : 'league',
    group: group || null,
    matchNumber: (last?.matchNumber || 0) + 1,
    scheduledAt,
    venue,
  });
  await logActivity({ actor: req.user, action: 'created', entityType: 'Match', entityId: match._id, description: `Added a match to "${tournament.name}"` });
  await match.populate(LIST_POPULATE);
  res.status(201).json({ success: true, message: 'Match created', data: match });
}

/** PATCH /api/matches/:id  (admin) - { scheduledAt, venue, status }. A new date is sent to the players. */
async function updateMatch(req, res) {
  const { scheduledAt, venue, status } = req.body;
  const match = await runTransaction(async (session) => {
    const m = await Match.findById(req.params.id).session(session);
    if (!m) throw new ApiError(404, 'Match not found');
    if (m.status === 'completed') throw new ApiError(409, 'This match is completed - its result cannot be changed here');
    if (status === 'completed') throw new ApiError(400, 'Record a result to complete a match');

    const rescheduled = scheduledAt && new Date(scheduledAt).getTime() !== new Date(m.scheduledAt).getTime();
    if (scheduledAt !== undefined) m.scheduledAt = scheduledAt;
    if (venue !== undefined) m.venue = venue;
    if (status !== undefined) {
      if (status === 'cancelled' && m.stage === 'knockout') throw new ApiError(400, 'A knockout match cannot be cancelled - record a walkover instead');
      m.status = status;
    }
    await m.save({ session });

    const t = await Tournament.findById(m.tournament, 'name').session(session);
    if (rescheduled || ['postponed', 'cancelled'].includes(status)) {
      const when = new Date(m.scheduledAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
      await notifyParticipants(m.participantModel, [m.participantA, m.participantB], {
        type: 'match',
        title: status === 'cancelled' ? 'Match cancelled' : status === 'postponed' ? 'Match postponed' : 'Match rescheduled',
        message: status === 'cancelled' ? `Your match in ${t.name} was cancelled.` : `Your match in ${t.name} is now on ${when}${m.venue ? ` at ${m.venue}` : ''}.`,
        link: `/pages/tournament.html?id=${t._id}#fixtures`, tournament: t._id,
      }, session);
    }
    // cancelling the last open league match can finish the tournament
    if (status === 'cancelled') await updateProgress(m.tournament, session);
    return m;
  });

  await logActivity({ actor: req.user, action: 'updated', entityType: 'Match', entityId: match._id, description: `Updated match #${match.matchNumber}` });
  await match.populate(LIST_POPULATE);
  res.json({ success: true, message: 'Match updated', data: match });
}

/** DELETE /api/matches/:id  (admin) - only extra matches without a result */
async function deleteMatch(req, res) {
  const match = await Match.findById(req.params.id);
  if (!match) throw new ApiError(404, 'Match not found');
  if (match.result) throw new ApiError(409, 'This match has a result and cannot be deleted');
  if (match.stage === 'knockout') throw new ApiError(409, 'Bracket matches cannot be deleted - they are linked to the next round');
  await match.deleteOne();
  await logActivity({ actor: req.user, action: 'deleted', entityType: 'Match', entityId: match._id, description: `Deleted match #${match.matchNumber}` });
  res.json({ success: true, message: 'Match deleted', data: { _id: match._id } });
}

/** POST /api/matches/:id/result  (admin) */
async function saveResult(req, res) {
  const { result, match, tournament, completed, championName } = await recordResult(req.params.id, req.body || {}, req.user);
  await logActivity({ actor: req.user, action: 'completed', entityType: 'Result', entityId: result._id, description: `Recorded result: ${result.notes} (${tournament.name})` });
  if (completed || championName) {
    await logActivity({ actor: req.user, action: 'completed', entityType: 'Tournament', entityId: tournament._id, description: championName ? `${championName} won "${tournament.name}"` : `"${tournament.name}" is complete` });
  }
  await result.populate([{ path: 'winner', select: 'name' }, { path: 'participantA', select: 'name' }, { path: 'participantB', select: 'name' }]);
  let message = `Result saved - ${result.notes}`;
  if (championName) message += `. Champion: ${championName}!`;
  res.status(201).json({ success: true, message, data: { result, match: { _id: match._id, status: match.status }, tournament: { _id: tournament._id, status: tournament.status, winner: tournament.winner } } });
}

module.exports = { generate, listForTournament, listMatches, getMatch, createMatch, updateMatch, deleteMatch, saveResult };
