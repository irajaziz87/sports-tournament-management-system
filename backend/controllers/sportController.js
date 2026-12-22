/**
 * Sports catalogue - /api/sports
 * The list is built with an AGGREGATION PIPELINE so each sport carries live counts:
 *   $match -> $sort -> $facet { data: [$skip, $limit, $lookup players, $lookup tournaments, ...], total: [$count] }
 */
const { Sport, Player, Team, Tournament, Match } = require('../models');
const ApiError = require('../utils/ApiError');
const { logActivity } = require('../utils/activity');
const { removeUpload } = require('../middleware/upload');
const { imageHandler } = require('../utils/images');
const { paging, sorting, regexSearch, pickFilters, pick, toObjectId, escapeRegex } = require('../utils/query');
const { ACTIVE_STATUS, SPORT_TYPES, SPORT_CATEGORIES } = require('../utils/constants');

const FIELDS = ['name', 'description', 'category', 'sportType', 'scoringType', 'scoringConfig', 'teamSize', 'status'];

// $lookup with a sub-pipeline that only COUNTS (does not copy the whole player documents)
const countLookup = (from, as) => ({
  $lookup: { from, localField: '_id', foreignField: 'sport', pipeline: [{ $count: 'n' }], as },
});
const COUNT_STAGES = [
  countLookup('players', 'pc'),
  countLookup('teams', 'tm'),
  countLookup('tournaments', 'tc'),
  {
    $addFields: {
      playerCount: { $ifNull: [{ $first: '$pc.n' }, 0] },
      teamCount: { $ifNull: [{ $first: '$tm.n' }, 0] },
      tournamentCount: { $ifNull: [{ $first: '$tc.n' }, 0] },
    },
  },
  { $project: { pc: 0, tm: 0, tc: 0, __v: 0 } },
];

/** GET /api/sports  (public) - filters: status, sportType, category, search */
async function listSports(req, res) {
  const { page, limit, skip } = paging(req.query);
  const filter = pickFilters(req.query, {
    status: { enum: ACTIVE_STATUS },
    sportType: { enum: SPORT_TYPES },
    category: { enum: SPORT_CATEGORIES },
  });
  if (req.query.search) Object.assign(filter, regexSearch(req.query.search, ['name', 'description']));
  const sort = sorting(req.query.sort, ['name', 'category', 'createdAt'], 'name');

  const [result] = await Sport.aggregate([
    { $match: filter },
    { $sort: sort },
    {
      $facet: {
        data: [{ $skip: skip }, { $limit: limit }, ...COUNT_STAGES],
        total: [{ $count: 'n' }],
      },
    },
  ]);
  const total = result.total[0]?.n || 0;
  res.json({ success: true, data: result.data, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } });
}

/** GET /api/sports/:id  (public) */
async function getSport(req, res) {
  const [sport] = await Sport.aggregate([{ $match: { _id: toObjectId(req.params.id) } }, ...COUNT_STAGES]);
  if (!sport) throw new ApiError(404, 'Sport not found');
  res.json({ success: true, data: sport });
}

/** Individual sports always have a "team" of exactly one */
function normalise(body) {
  if (body.sportType === 'individual') body.teamSize = { min: 1, max: 1 };
  return body;
}

/** POST /api/sports  (admin) */
async function createSport(req, res) {
  const body = normalise(pick(req.body, FIELDS));
  if (await Sport.exists({ name: new RegExp(`^${escapeRegex(body.name)}$`, 'i') })) throw new ApiError(409, `The sport "${body.name}" already exists`);
  const sport = await Sport.create(body);
  await logActivity({ actor: req.user, action: 'created', entityType: 'Sport', entityId: sport._id, description: `Added sport "${sport.name}"` });
  res.status(201).json({ success: true, message: 'Sport created', data: sport });
}

/** PATCH /api/sports/:id  (admin) */
async function updateSport(req, res) {
  const sport = await Sport.findById(req.params.id);
  if (!sport) throw new ApiError(404, 'Sport not found');
  const body = normalise(pick(req.body, FIELDS));

  // Changing how a sport is played would break the teams/tournaments/results that already use it
  if (body.sportType && body.sportType !== sport.sportType) {
    const [teams, tournaments] = await Promise.all([Team.countDocuments({ sport: sport._id }), Tournament.countDocuments({ sport: sport._id })]);
    if (teams || tournaments) throw new ApiError(409, `Cannot change individual/team: ${tournaments} tournament(s) and ${teams} team(s) use ${sport.name}`);
  }
  if (body.scoringType && body.scoringType !== sport.scoringType && await Match.exists({ sport: sport._id, status: 'completed' })) {
    throw new ApiError(409, `Cannot change the scoring type: ${sport.name} already has recorded results`);
  }

  sport.set(body);
  await sport.save(); // runs schema validators (enum, min/max, teamSize min <= max)
  await logActivity({ actor: req.user, action: 'updated', entityType: 'Sport', entityId: sport._id, description: `Updated sport "${sport.name}"` });
  res.json({ success: true, message: 'Sport updated', data: sport });
}

/** DELETE /api/sports/:id  (admin) - refused while anything references the sport */
async function deleteSport(req, res) {
  const sport = await Sport.findById(req.params.id);
  if (!sport) throw new ApiError(404, 'Sport not found');
  const [players, teams, tournaments] = await Promise.all([
    Player.countDocuments({ sport: sport._id }),
    Team.countDocuments({ sport: sport._id }),
    Tournament.countDocuments({ sport: sport._id }),
  ]);
  if (players || teams || tournaments) {
    throw new ApiError(409, `Cannot delete ${sport.name}: it is used by ${players} player(s), ${teams} team(s) and ${tournaments} tournament(s). Set it to inactive instead.`);
  }
  await sport.deleteOne();
  removeUpload(sport.image);
  await logActivity({ actor: req.user, action: 'deleted', entityType: 'Sport', entityId: sport._id, description: `Deleted sport "${sport.name}"` });
  res.json({ success: true, message: 'Sport deleted', data: { _id: sport._id } });
}

const uploadImage = imageHandler(Sport, 'image', 'Sport');

module.exports = { listSports, getSport, createSport, updateSport, deleteSport, uploadImage };
