/**
 * Teams - /api/teams
 * MANY-TO-MANY players <-> teams: members[] is an embedded array of player references,
 * and the same player may be in several teams (multikey index on members.player).
 */
const mongoose = require('mongoose');
const { Team, Sport, Player, Registration, Match } = require('../models');
const ApiError = require('../utils/ApiError');
const { logActivity } = require('../utils/activity');
const { runTransaction } = require('../utils/transaction');
const { removeUpload } = require('../middleware/upload');
const { imageHandler } = require('../utils/images');
const { paging, sorting, pickFilters, paginateWithSearch, pick } = require('../utils/query');
const { ACTIVE_STATUS } = require('../utils/constants');

const FIELDS = ['name', 'sport', 'coach', 'captain', 'members', 'status'];

const DETAIL_POPULATE = [
  { path: 'sport', select: 'name image sportType teamSize' },
  { path: 'captain', select: 'name profilePicture' },
  { path: 'members.player', select: 'name profilePicture city sport status', populate: { path: 'sport', select: 'name' } },
];

/** GET /api/teams  (logged in) - filters: search, sport, status, captain, player (member) */
async function listTeams(req, res) {
  const opts = paging(req.query);
  const filter = pickFilters(req.query, {
    sport: { objectId: true },
    status: { enum: ACTIVE_STATUS },
    captain: { objectId: true },
    player: { objectId: true, field: 'members.player' }, // uses the multikey index
  });
  const result = await paginateWithSearch(Team, filter, req.query.search, ['name'], {
    ...opts,
    sort: sorting(req.query.sort, ['name', 'createdAt', 'stats.wins'], 'name'),
    populate: [{ path: 'sport', select: 'name image sportType teamSize' }, { path: 'captain', select: 'name profilePicture' }],
  });
  result.data.forEach((t) => { t.memberCount = t.members.length; }); // virtual (lean queries skip virtuals)
  res.json({ success: true, ...result });
}

/** GET /api/teams/:id  (logged in) */
async function getTeam(req, res) {
  const team = await Team.findById(req.params.id).populate(DETAIL_POPULATE);
  if (!team) throw new ApiError(404, 'Team not found');
  res.json({ success: true, data: team });
}

/** Business rules that the schema alone cannot check (they need other collections) */
async function checkTeam(body, sportId) {
  const sport = await Sport.findById(sportId);
  if (!sport) throw new ApiError(400, 'Selected sport does not exist');
  if (sport.sportType !== 'team') throw new ApiError(400, `${sport.name} is an individual sport - teams are only for team sports`);

  if (body.members) {
    if (!Array.isArray(body.members)) throw new ApiError(400, 'members must be a list');
    const ids = body.members.map((m) => String(m.player));
    if (ids.some((id) => !mongoose.isValidObjectId(id))) throw new ApiError(400, 'Every member needs a valid player');
    const found = await Player.countDocuments({ _id: { $in: [...new Set(ids)] } });
    if (found !== new Set(ids).size) throw new ApiError(400, 'One or more selected players do not exist');
    if (ids.length > sport.teamSize.max) {
      throw new ApiError(400, `${sport.name} squads can have at most ${sport.teamSize.max} players (you added ${ids.length})`);
    }
  }
  return sport;
}

function cleanBody(raw) {
  const body = pick(raw, FIELDS);
  if (body.captain === '') body.captain = null;
  return body;
}

/** POST /api/teams  (admin) */
async function createTeam(req, res) {
  const body = cleanBody(req.body);
  const sport = await checkTeam(body, body.sport);
  if (await Team.exists({ name: body.name, sport: sport._id })) throw new ApiError(409, `A ${sport.name} team called "${body.name}" already exists`);

  const team = await Team.create(body); // schema checks: unique members, unique jersey numbers, captain is a member
  await logActivity({ actor: req.user, action: 'created', entityType: 'Team', entityId: team._id, description: `Created team "${team.name}"` });
  await team.populate(DETAIL_POPULATE);
  res.status(201).json({ success: true, message: 'Team created', data: team });
}

/** PATCH /api/teams/:id  (admin) */
async function updateTeam(req, res) {
  const team = await Team.findById(req.params.id);
  if (!team) throw new ApiError(404, 'Team not found');
  const body = cleanBody(req.body);

  if (body.sport && String(body.sport) !== String(team.sport) && await Registration.exists({ team: team._id })) {
    throw new ApiError(409, 'Cannot change the sport of a team that has tournament registrations');
  }
  await checkTeam(body, body.sport || team.sport);

  team.set(body);
  await team.save();
  await logActivity({ actor: req.user, action: 'updated', entityType: 'Team', entityId: team._id, description: `Updated team "${team.name}"` });
  await team.populate(DETAIL_POPULATE);
  res.json({ success: true, message: 'Team updated', data: team });
}

/** DELETE /api/teams/:id  (admin) - refused while the team is entered in tournaments or has matches */
async function deleteTeam(req, res) {
  const team = await Team.findById(req.params.id);
  if (!team) throw new ApiError(404, 'Team not found');
  const [active, matches] = await Promise.all([
    Registration.countDocuments({ team: team._id, status: { $in: ['pending', 'approved'] } }),
    Match.countDocuments({ participantModel: 'Team', $or: [{ participantA: team._id }, { participantB: team._id }] }),
  ]);
  if (active || matches) {
    throw new ApiError(409, `Cannot delete ${team.name}: it has ${active} active registration(s) and ${matches} match(es). Set it to inactive instead.`);
  }

  await runTransaction(async (session) => {
    await Registration.deleteMany({ team: team._id }, { session }); // only rejected / withdrawn entries remain
    await Team.deleteOne({ _id: team._id }, { session });
  });
  removeUpload(team.logo);
  await logActivity({ actor: req.user, action: 'deleted', entityType: 'Team', entityId: team._id, description: `Deleted team "${team.name}"` });
  res.json({ success: true, message: 'Team deleted', data: { _id: team._id } });
}

const uploadImage = imageHandler(Team, 'logo', 'Team');

module.exports = { listTeams, getTeam, createTeam, updateTeam, deleteTeam, uploadImage };
