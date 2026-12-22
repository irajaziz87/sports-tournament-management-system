/**
 * Registrations - the JUNCTION collection of the many-to-many relationship
 * tournaments <-> participants (players or teams).
 *
 * Register / approve / reject / withdraw each run in a TRANSACTION: the capacity check,
 * the registration write and the notifications either all happen or none of them do.
 * Duplicate entries are also stopped by the UNIQUE PARTIAL INDEXES
 * { tournament, player } and { tournament, team } - even if two requests race.
 */
const mongoose = require('mongoose');
const { Registration, Tournament, Player, Team, Sport } = require('../models');
const ApiError = require('../utils/ApiError');
const { logActivity } = require('../utils/activity');
const { runTransaction } = require('../utils/transaction');
const { paging, sorting, pickFilters, paginate } = require('../utils/query');
const { REGISTRATION_STATUS, SPORT_TYPES } = require('../utils/constants');
const { notifyAdmins, notifyParticipants } = require('../services/notificationService');

const participantPopulate = (isAdmin) => [
  { path: 'player', select: `name profilePicture city sport${isAdmin ? ' email phone' : ''}`, populate: { path: 'sport', select: 'name' } },
  { path: 'team', select: 'name logo sport captain members', populate: { path: 'captain', select: 'name' } },
];
const TOURNAMENT_POPULATE = {
  path: 'tournament',
  select: 'name status startDate registrationDeadline entryFee participantType fixturesGenerated sport',
  populate: { path: 'sport', select: 'name' },
};

const modelOf = (reg) => (reg.participantType === 'team' ? 'Team' : 'Player');
const participantId = (reg) => reg.player?._id || reg.player || reg.team?._id || reg.team;

/** Seeded entries first (1, 2, 3 ...), unseeded after them in sign-up order */
function seedOrder(list) {
  return list.sort((a, b) => (a.seed ?? Infinity) - (b.seed ?? Infinity) || new Date(a.createdAt) - new Date(b.createdAt));
}

/** GET /api/tournaments/:id/registrations  (logged in) - non-admins only see approved entries */
async function listForTournament(req, res) {
  const tournament = await Tournament.exists({ _id: req.params.id });
  if (!tournament) throw new ApiError(404, 'Tournament not found');
  const isAdmin = req.user.role === 'admin';

  const filter = { tournament: tournament._id };
  if (!isAdmin) filter.status = 'approved';
  else Object.assign(filter, pickFilters(req.query, { status: { enum: REGISTRATION_STATUS } }));

  const bySeed = req.query.sort === 'seed';
  const result = await paginate(Registration, filter, {
    ...paging(req.query, 50),
    sort: bySeed ? { seed: 1, createdAt: 1 } : sorting(req.query.sort, ['createdAt', 'status'], '-createdAt'),
    populate: participantPopulate(isAdmin),
  });
  if (bySeed) seedOrder(result.data);
  res.json({ success: true, ...result });
}

/** GET /api/registrations  (logged in) - admin: all; player: own entries + entries of their teams */
async function listRegistrations(req, res) {
  const isAdmin = req.user.role === 'admin';
  const filter = pickFilters(req.query, {
    status: { enum: REGISTRATION_STATUS },
    tournament: { objectId: true },
    participantType: { enum: SPORT_TYPES },
  });
  if (!isAdmin) {
    const or = [{ registeredBy: req.user._id }];
    if (req.user.player) {
      const teams = await Team.find({ 'members.player': req.user.player }, '_id').lean();
      or.push({ player: req.user.player }, { team: { $in: teams.map((t) => t._id) } });
    }
    filter.$or = or;
  }
  const result = await paginate(Registration, filter, {
    ...paging(req.query),
    sort: sorting(req.query.sort, ['createdAt', 'status', 'seed'], '-createdAt'),
    populate: [TOURNAMENT_POPULATE, ...participantPopulate(isAdmin), { path: 'reviewedBy', select: 'name' }],
  });
  res.json({ success: true, ...result });
}

/**
 * POST /api/tournaments/:id/register  (player)
 *   individual tournament: body {}            - registers the logged-in player
 *   team tournament:       body { team: id }  - the player must be the team's captain
 */
async function register(req, res) {
  if (!req.user.player) throw new ApiError(400, 'Your account has no player profile');

  const { registration, tournament, name } = await runTransaction(async (session) => {
    const t = await Tournament.findById(req.params.id).session(session);
    if (!t) throw new ApiError(404, 'Tournament not found');
    if (t.status !== 'registration_open') throw new ApiError(400, 'Registration is not open for this tournament');
    if (new Date() > t.registrationDeadline) throw new ApiError(400, 'The registration deadline has passed');

    const approved = await Registration.countDocuments({ tournament: t._id, status: 'approved' }).session(session);
    if (approved >= t.maxParticipants) throw new ApiError(409, `${t.name} is full (${t.maxParticipants} participants)`);

    let key;
    let participantName;
    if (t.participantType === 'individual') {
      const player = await Player.findById(req.user.player).session(session);
      if (!player || player.status !== 'active') throw new ApiError(403, 'Only active players can register');
      if (String(player.sport) !== String(t.sport)) throw new ApiError(400, 'This tournament is for a different sport than your player profile');
      key = { player: player._id };
      participantName = player.name;
    } else {
      if (!mongoose.isValidObjectId(req.body.team)) throw new ApiError(400, 'Please choose your team');
      const [team, sport] = await Promise.all([Team.findById(req.body.team).session(session), Sport.findById(t.sport).session(session)]);
      if (!team) throw new ApiError(404, 'Team not found');
      if (String(team.captain) !== String(req.user.player)) throw new ApiError(403, 'Only the team captain can register the team');
      if (String(team.sport) !== String(t.sport)) throw new ApiError(400, `${team.name} is not a ${sport.name} team`);
      if (team.status !== 'active') throw new ApiError(400, `${team.name} is inactive`);
      const size = team.members.length;
      if (size < sport.teamSize.min || size > sport.teamSize.max) {
        throw new ApiError(400, `${sport.name} squads need ${sport.teamSize.min}-${sport.teamSize.max} players; ${team.name} has ${size}`);
      }
      // a player may not play for two teams in the same tournament
      const otherRegs = await Registration.find({ tournament: t._id, team: { $ne: team._id }, status: { $in: ['pending', 'approved'] } }, 'team').session(session).lean();
      const clash = await Team.findOne({ _id: { $in: otherRegs.map((r) => r.team) }, 'members.player': { $in: team.members.map((m) => m.player) } }, 'name').session(session);
      if (clash) throw new ApiError(409, `Some players of ${team.name} are already entered with ${clash.name}`);
      key = { team: team._id };
      participantName = team.name;
    }

    let reg = await Registration.findOne({ tournament: t._id, ...key }).session(session);
    if (reg && reg.status === 'withdrawn') {
      // the unique index allows only one entry per participant - a withdrawn entry is re-opened
      reg.set({ status: 'pending', registeredBy: req.user._id, remarks: undefined, reviewedBy: undefined, reviewedAt: undefined });
      await reg.save({ session });
    } else if (reg) {
      throw new ApiError(409, reg.status === 'rejected'
        ? `This registration was rejected${reg.remarks ? `: ${reg.remarks}` : ''}. Contact the organiser.`
        : 'You are already registered for this tournament');
    } else {
      [reg] = await Registration.create([{
        tournament: t._id, participantType: t.participantType, ...key, registeredBy: req.user._id,
        paymentStatus: t.entryFee ? 'unpaid' : 'waived',
      }], { session });
    }

    await notifyAdmins({
      type: 'registration', title: 'New registration',
      message: `${participantName} registered for ${t.name} and is waiting for approval.`,
      link: `/pages/admin/registrations.html?tournament=${t._id}`, tournament: t._id,
    }, session);
    return { registration: reg, tournament: t, name: participantName };
  });

  await logActivity({ actor: req.user, action: 'registered', entityType: 'Registration', entityId: registration._id, description: `${name} registered for "${tournament.name}"` });
  res.status(201).json({ success: true, message: 'Registration submitted - waiting for approval', data: registration });
}

async function loadForReview(id, session) {
  const reg = await Registration.findById(id).session(session);
  if (!reg) throw new ApiError(404, 'Registration not found');
  const t = await Tournament.findById(reg.tournament).session(session);
  if (!t) throw new ApiError(404, 'Tournament not found');
  return { reg, t };
}

/** PATCH /api/registrations/:id/approve  (admin) - capacity is re-checked inside the transaction */
async function approve(req, res) {
  const { reg, t } = await runTransaction(async (session) => {
    const loaded = await loadForReview(req.params.id, session);
    const { reg: r, t: tour } = loaded;
    if (r.status === 'approved') throw new ApiError(409, 'This registration is already approved');
    if (r.status === 'withdrawn') throw new ApiError(409, 'The participant withdrew this registration');
    if (tour.fixturesGenerated) throw new ApiError(409, 'Fixtures are already generated - no new participants can be added');
    if (['completed', 'cancelled'].includes(tour.status)) throw new ApiError(409, `The tournament is ${tour.status}`);

    const approved = await Registration.countDocuments({ tournament: tour._id, status: 'approved' }).session(session);
    if (approved >= tour.maxParticipants) throw new ApiError(409, `Tournament is full (${approved}/${tour.maxParticipants})`);

    r.set({ status: 'approved', reviewedBy: req.user._id, reviewedAt: new Date() });
    await r.save({ session });
    await notifyParticipants(modelOf(r), [participantId(r)], {
      type: 'approval', title: 'Registration approved',
      message: `Your registration for ${tour.name} has been approved.`,
      link: `/pages/tournament.html?id=${tour._id}`, tournament: tour._id,
    }, session);
    return loaded;
  });

  await reg.populate(participantPopulate(true));
  await logActivity({ actor: req.user, action: 'approved', entityType: 'Registration', entityId: reg._id, description: `Approved ${(reg.player || reg.team)?.name} for "${t.name}"` });
  res.json({ success: true, message: 'Registration approved', data: reg });
}

/** PATCH /api/registrations/:id/reject  (admin) - body { remarks } */
async function reject(req, res) {
  const { reg, t } = await runTransaction(async (session) => {
    const loaded = await loadForReview(req.params.id, session);
    const { reg: r, t: tour } = loaded;
    if (!['pending', 'approved'].includes(r.status)) throw new ApiError(409, `Cannot reject a ${r.status} registration`);
    if (r.status === 'approved' && tour.fixturesGenerated) throw new ApiError(409, 'Fixtures are already generated - this participant is in the draw');

    r.set({ status: 'rejected', remarks: req.body.remarks, reviewedBy: req.user._id, reviewedAt: new Date() });
    await r.save({ session });
    await notifyParticipants(modelOf(r), [participantId(r)], {
      type: 'rejection', title: 'Registration rejected',
      message: `Your registration for ${tour.name} was rejected${req.body.remarks ? `: ${req.body.remarks}` : '.'}`,
      link: `/pages/tournament.html?id=${tour._id}`, tournament: tour._id,
    }, session);
    return loaded;
  });

  await reg.populate(participantPopulate(true));
  await logActivity({ actor: req.user, action: 'rejected', entityType: 'Registration', entityId: reg._id, description: `Rejected ${(reg.player || reg.team)?.name} for "${t.name}"` });
  res.json({ success: true, message: 'Registration rejected', data: reg });
}

/** PATCH /api/registrations/:id/withdraw  (the player, or the captain of the team) */
async function withdraw(req, res) {
  const { reg, t } = await runTransaction(async (session) => {
    const loaded = await loadForReview(req.params.id, session);
    const { reg: r, t: tour } = loaded;

    let owner = String(r.registeredBy) === String(req.user._id) || (r.player && String(r.player) === String(req.user.player));
    if (!owner && r.team) {
      owner = Boolean(await Team.exists({ _id: r.team, captain: req.user.player }).session(session));
    }
    if (!owner) throw new ApiError(403, 'You can only withdraw your own registration');
    if (!['pending', 'approved'].includes(r.status)) throw new ApiError(409, `Cannot withdraw a ${r.status} registration`);
    if (tour.fixturesGenerated || !['upcoming', 'registration_open'].includes(tour.status) || tour.startDate <= new Date()) {
      throw new ApiError(409, 'The tournament has already started - contact the organiser');
    }

    const wasApproved = r.status === 'approved';
    r.status = 'withdrawn';
    await r.save({ session });
    if (wasApproved) {
      await notifyAdmins({
        type: 'registration', title: 'Registration withdrawn',
        message: `An approved participant withdrew from ${tour.name}. A place is free again.`,
        link: `/pages/admin/registrations.html?tournament=${tour._id}`, tournament: tour._id,
      }, session);
    }
    return loaded;
  });

  await logActivity({ actor: req.user, action: 'updated', entityType: 'Registration', entityId: reg._id, description: `${req.user.name} withdrew from "${t.name}"` });
  res.json({ success: true, message: 'Registration withdrawn', data: reg });
}

/** PATCH /api/registrations/:id  (admin) - { seed, paymentStatus } */
async function updateRegistration(req, res) {
  const reg = await Registration.findById(req.params.id);
  if (!reg) throw new ApiError(404, 'Registration not found');
  const { seed, paymentStatus } = req.body;

  if (seed !== undefined && seed !== reg.seed) {
    const t = await Tournament.findById(reg.tournament, 'fixturesGenerated');
    if (t.fixturesGenerated) throw new ApiError(409, 'Seeds cannot change after fixtures are generated');
    if (seed !== null && await Registration.exists({ tournament: reg.tournament, seed, _id: { $ne: reg._id } })) {
      throw new ApiError(409, `Seed ${seed} is already used in this tournament`);
    }
    reg.seed = seed === null ? undefined : seed;
  }
  if (paymentStatus !== undefined) reg.paymentStatus = paymentStatus;
  await reg.save();
  await reg.populate(participantPopulate(true));
  res.json({ success: true, message: 'Registration updated', data: reg });
}

module.exports = { listForTournament, listRegistrations, register, approve, reject, withdraw, updateRegistration };
