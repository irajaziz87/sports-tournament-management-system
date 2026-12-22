/**
 * Tournaments - /api/tournaments
 * Shows: text-index search, $group aggregation for registration counts,
 * populate through refPath (winner, standings.participant) and a cascading delete
 * that runs as ONE transaction.
 */
const { Tournament, Sport, Registration, Match, Result, Notification, Team } = require('../models');
const ApiError = require('../utils/ApiError');
const { logActivity } = require('../utils/activity');
const { runTransaction } = require('../utils/transaction');
const { removeUpload } = require('../middleware/upload');
const { imageHandler } = require('../utils/images');
const { paging, sorting, pickFilters, paginateWithSearch, pick } = require('../utils/query');
const { TOURNAMENT_STATUS, TOURNAMENT_FORMATS, SPORT_TYPES } = require('../utils/constants');
const { notifyParticipants } = require('../services/notificationService');
const stats = require('../services/statsService');

const FIELDS = ['name', 'sport', 'description', 'location', 'startDate', 'endDate', 'registrationDeadline', 'maxParticipants', 'format', 'entryFee', 'status', 'settings'];
// settings that decide how fixtures are built: locked once fixtures exist
const LOCKED_SETTINGS = ['pointsForWin', 'pointsForDraw', 'pointsForLoss', 'legs', 'groupCount', 'qualifiersPerGroup', 'thirdPlaceMatch'];

/** Allowed status changes (anything else is refused with 400) */
const TRANSITIONS = {
  upcoming: ['registration_open', 'ongoing', 'cancelled'],
  registration_open: ['upcoming', 'ongoing', 'cancelled'],
  ongoing: ['completed', 'cancelled'],
  completed: ['ongoing'],
  cancelled: ['upcoming', 'registration_open'],
};

/** { tournamentId: { approved, pending } } with ONE aggregation ($match -> $group) */
async function registrationCounts(tournamentIds) {
  const rows = await Registration.aggregate([
    { $match: { tournament: { $in: tournamentIds }, status: { $in: ['approved', 'pending'] } } },
    {
      $group: {
        _id: '$tournament',
        approved: { $sum: { $cond: [{ $eq: ['$status', 'approved'] }, 1, 0] } },
        pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), { approved: r.approved, pending: r.pending }]));
}

/** GET /api/tournaments  (public) - filters: search, sport, status, format, participantType */
async function listTournaments(req, res) {
  const opts = paging(req.query);
  const filter = pickFilters(req.query, {
    sport: { objectId: true },
    status: { enum: TOURNAMENT_STATUS },
    format: { enum: TOURNAMENT_FORMATS },
    participantType: { enum: SPORT_TYPES },
  });
  const result = await paginateWithSearch(Tournament, filter, req.query.search, ['name', 'location.city', 'location.venue'], {
    ...opts,
    sort: sorting(req.query.sort, ['startDate', 'name', 'registrationDeadline', 'createdAt', 'entryFee'], '-startDate'),
    select: '-standings', // the table can be large; the list does not need it
    populate: [{ path: 'sport', select: 'name image sportType' }, { path: 'winner', select: 'name profilePicture logo' }],
  });
  const counts = await registrationCounts(result.data.map((t) => t._id));
  result.data.forEach((t) => {
    const c = counts.get(String(t._id)) || { approved: 0, pending: 0 };
    t.approvedCount = c.approved;
    t.pendingCount = c.pending;
  });
  res.json({ success: true, ...result });
}

/** The logged-in player's own entry: as an individual, or through one of their teams */
async function findMyRegistration(tournament, user) {
  if (!user || !user.player) return null;
  const or = [{ player: user.player }];
  if (tournament.participantType === 'team') {
    const teams = await Team.find({ 'members.player': user.player }, '_id').lean();
    or.push({ team: { $in: teams.map((t) => t._id) } });
  }
  return Registration.findOne({ tournament: tournament._id, $or: or }).sort({ createdAt: -1 }).populate('team', 'name logo').lean();
}

/** GET /api/tournaments/:id  (public; logged-in players also get myRegistration) */
async function getTournament(req, res) {
  const tournament = await Tournament.findById(req.params.id)
    .populate('sport', 'name image sportType scoringType scoringConfig teamSize')
    .populate('winner', 'name profilePicture logo')
    .populate('standings.participant', 'name profilePicture logo city')
    .populate('createdBy', 'name');
  if (!tournament) throw new ApiError(404, 'Tournament not found');

  const counts = (await registrationCounts([tournament._id])).get(String(tournament._id)) || { approved: 0, pending: 0 };
  const myRegistration = await findMyRegistration(tournament, req.user);
  res.json({ success: true, data: { ...tournament.toJSON(), counts, myRegistration } });
}

/** Checks a status change; throws 400 with a clear reason when it is not allowed */
function checkTransition(tournament, next) {
  if (next === tournament.status) return;
  if (!(TRANSITIONS[tournament.status] || []).includes(next)) {
    throw new ApiError(400, `Cannot change status from "${tournament.status}" to "${next}"`);
  }
  if (next === 'registration_open') {
    if (tournament.fixturesGenerated) throw new ApiError(400, 'Fixtures are already generated - registration cannot reopen');
    if (tournament.registrationDeadline < new Date()) throw new ApiError(400, 'The registration deadline has passed - move the deadline first');
  }
}

async function requireSport(id) {
  const sport = await Sport.findById(id);
  if (!sport) throw new ApiError(400, 'Selected sport does not exist');
  if (sport.status !== 'active') throw new ApiError(400, `${sport.name} is inactive`);
  return sport;
}

/** POST /api/tournaments  (admin) - participantType comes from the sport (individual / team) */
async function createTournament(req, res) {
  const body = pick(req.body, FIELDS);
  const sport = await requireSport(body.sport);
  if (body.status && !['upcoming', 'registration_open'].includes(body.status)) {
    throw new ApiError(400, 'A new tournament starts as "upcoming" or "registration_open"');
  }
  const tournament = await Tournament.create({ ...body, participantType: sport.sportType, createdBy: req.user._id });
  await logActivity({ actor: req.user, action: 'created', entityType: 'Tournament', entityId: tournament._id, description: `Created tournament "${tournament.name}"` });
  await tournament.populate('sport', 'name image sportType');
  res.status(201).json({ success: true, message: 'Tournament created', data: tournament });
}

/** PATCH /api/tournaments/:id  (admin) */
async function updateTournament(req, res) {
  const tournament = await Tournament.findById(req.params.id);
  if (!tournament) throw new ApiError(404, 'Tournament not found');
  const body = pick(req.body, FIELDS);

  if (body.status) checkTransition(tournament, body.status);

  const sportChanged = body.sport && String(body.sport) !== String(tournament.sport);
  const formatChanged = body.format && body.format !== tournament.format;
  if (tournament.fixturesGenerated) {
    if (sportChanged || formatChanged) throw new ApiError(409, 'Sport and format cannot change after fixtures are generated');
    const changed = LOCKED_SETTINGS.filter((k) => body.settings?.[k] !== undefined && body.settings[k] !== tournament.settings[k]);
    if (changed.length) throw new ApiError(409, `These settings are locked after fixtures are generated: ${changed.join(', ')}`);
  }
  if (sportChanged) {
    if (await Registration.exists({ tournament: tournament._id })) throw new ApiError(409, 'Cannot change the sport: participants have already registered');
    const sport = await requireSport(body.sport);
    body.participantType = sport.sportType;
  }
  if (body.maxParticipants !== undefined) {
    const approved = await Registration.countDocuments({ tournament: tournament._id, status: 'approved' });
    if (body.maxParticipants < approved) throw new ApiError(400, `Max participants cannot be below the ${approved} already approved`);
  }

  // merge embedded objects instead of replacing them (so unsent settings keep their values)
  if (body.settings) body.settings = { ...tournament.settings.toObject(), ...body.settings };
  if (body.location) body.location = { ...tournament.toObject().location, ...body.location };

  tournament.set(body);
  await tournament.save(); // schema validates: deadline <= start <= end, enums, min/max
  await logActivity({ actor: req.user, action: 'updated', entityType: 'Tournament', entityId: tournament._id, description: `Updated tournament "${tournament.name}"` });
  await tournament.populate('sport', 'name image sportType');
  res.json({ success: true, message: 'Tournament updated', data: tournament });
}

/** PATCH /api/tournaments/:id/status  (admin) - notifies approved participants (transaction) */
async function changeStatus(req, res) {
  const tournament = await Tournament.findById(req.params.id);
  if (!tournament) throw new ApiError(404, 'Tournament not found');
  const { status } = req.body;
  checkTransition(tournament, status);
  const previous = tournament.status;

  await runTransaction(async (session) => {
    tournament.status = status;
    await tournament.save({ session });
    if (['ongoing', 'completed', 'cancelled'].includes(status) && status !== previous) {
      const regs = await Registration.find({ tournament: tournament._id, status: 'approved' }, 'player team').session(session).lean();
      const ids = regs.map((r) => r.player || r.team);
      const text = { ongoing: 'has started', completed: 'is finished', cancelled: 'has been cancelled' }[status];
      await notifyParticipants(tournament.participantType === 'team' ? 'Team' : 'Player', ids, {
        type: 'system', title: `Tournament ${status}`, message: `${tournament.name} ${text}.`,
        link: `/pages/tournament.html?id=${tournament._id}`, tournament: tournament._id,
      }, session);
    }
  });

  await logActivity({ actor: req.user, action: 'updated', entityType: 'Tournament', entityId: tournament._id, description: `Changed "${tournament.name}" from ${previous} to ${status}` });
  res.json({ success: true, message: `Status changed to ${status}`, data: tournament });
}

/**
 * DELETE /api/tournaments/:id  (admin)
 * CASCADE in ONE transaction: results, matches, registrations, notifications and the tournament.
 * The cached player/team stats that came from this tournament are subtracted again,
 * so the rankings stay correct.
 */
async function deleteTournament(req, res) {
  const tournament = await Tournament.findById(req.params.id);
  if (!tournament) throw new ApiError(404, 'Tournament not found');
  const model = tournament.participantType === 'team' ? 'Team' : 'Player';

  const removed = await runTransaction(async (session) => {
    const results = await Result.find({ tournament: tournament._id }).session(session).lean();
    for (const r of results) await stats.applyResultStats(r, -1, session);
    if (tournament.fixturesGenerated) {
      const regs = await Registration.find({ tournament: tournament._id, status: 'approved' }, 'player team').session(session).lean();
      await stats.applyTournamentEntries(model, regs.map((r) => r.player || r.team), -1, session);
    }
    if (tournament.winner) await stats.applyTitle(tournament.winnerModel || model, tournament.winner, -1, session);

    const counts = {
      results: (await Result.deleteMany({ tournament: tournament._id }, { session })).deletedCount,
      matches: (await Match.deleteMany({ tournament: tournament._id }, { session })).deletedCount,
      registrations: (await Registration.deleteMany({ tournament: tournament._id }, { session })).deletedCount,
      notifications: (await Notification.deleteMany({ tournament: tournament._id }, { session })).deletedCount,
    };
    await Tournament.deleteOne({ _id: tournament._id }, { session });
    return counts;
  });

  removeUpload(tournament.banner);
  await logActivity({ actor: req.user, action: 'deleted', entityType: 'Tournament', entityId: tournament._id, description: `Deleted tournament "${tournament.name}" (${removed.matches} matches, ${removed.registrations} registrations)` });
  res.json({ success: true, message: 'Tournament deleted', data: { _id: tournament._id, removed } });
}

const uploadImage = imageHandler(Tournament, 'banner', 'Tournament');

module.exports = {
  listTournaments, getTournament, createTournament, updateTournament, changeStatus, deleteTournament, uploadImage, TRANSITIONS,
};
