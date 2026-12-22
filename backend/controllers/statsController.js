/**
 * Statistics & rankings - /api/stats
 * Almost everything here is an AGGREGATION PIPELINE ($match, $group, $lookup, $unwind,
 * $facet, $project, $sort) so the numbers are computed by MongoDB, not by JavaScript loops.
 */
const { Sport, Player, Team, Tournament, Registration, Match, Result, Activity } = require('../models');
const { toObjectId } = require('../utils/query');

const PLAYED = { resultType: { $in: ['normal', 'walkover'] } }; // byes / abandoned matches do not count

/** GET /api/stats/public  (home page counters) */
async function publicStats(req, res) {
  const [sports, players, teams, tournaments, matchesPlayed] = await Promise.all([
    Sport.countDocuments({ status: 'active' }),
    Player.countDocuments({ status: 'active' }),
    Team.countDocuments({ status: 'active' }),
    Tournament.countDocuments({ status: { $ne: 'cancelled' } }),
    Result.countDocuments(PLAYED),
  ]);
  res.json({ success: true, data: { sports, players, teams, tournaments, matchesPlayed } });
}

/** GET /api/stats/dashboard  (admin) */
async function dashboard(req, res) {
  const participantPopulate = [
    { path: 'participantA', select: 'name profilePicture logo' },
    { path: 'participantB', select: 'name profilePicture logo' },
  ];

  const [
    counts, tournamentsByStatus, registrationsPerTournament, popularSports,
    upcomingMatches, recentRegistrations, recentActivities,
  ] = await Promise.all([
    // 1. headline numbers (one countDocuments per collection, run in parallel)
    Promise.all([
      Player.countDocuments(), Team.countDocuments(), Tournament.countDocuments(), Sport.countDocuments(),
      Match.countDocuments({ isBye: { $ne: true } }), Match.countDocuments({ status: 'completed', isBye: { $ne: true } }),
      Registration.countDocuments({ status: 'pending' }),
    ]).then(([players, teams, tournaments, sports, matches, completedMatches, pendingRegistrations]) => ({
      players, teams, tournaments, sports, matches, completedMatches, pendingRegistrations,
    })),

    // 2. tournaments per status: $group
    Tournament.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),

    // 3. approved vs pending entries per tournament: $group with $cond, then $lookup the name
    Registration.aggregate([
      { $match: { status: { $in: ['approved', 'pending'] } } },
      {
        $group: {
          _id: '$tournament',
          approved: { $sum: { $cond: [{ $eq: ['$status', 'approved'] }, 1, 0] } },
          pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
        },
      },
      { $lookup: { from: 'tournaments', localField: '_id', foreignField: '_id', as: 't', pipeline: [{ $project: { name: 1, startDate: 1 } }] } },
      { $unwind: '$t' },
      { $sort: { 't.startDate': -1 } },
      { $limit: 8 },
      { $project: { _id: 0, tournament: '$_id', name: '$t.name', approved: 1, pending: 1 } },
    ]),

    // 4. most popular sports = approved registrations, joined registrations -> tournaments -> sports
    Registration.aggregate([
      { $match: { status: 'approved' } },
      { $lookup: { from: 'tournaments', localField: 'tournament', foreignField: '_id', as: 't', pipeline: [{ $project: { sport: 1 } }] } },
      { $unwind: '$t' },
      { $group: { _id: '$t.sport', registrations: { $sum: 1 } } },
      { $lookup: { from: 'sports', localField: '_id', foreignField: '_id', as: 's', pipeline: [{ $project: { name: 1 } }] } },
      { $unwind: '$s' },
      { $sort: { registrations: -1, 's.name': 1 } },
      { $project: { _id: 0, sport: '$_id', name: '$s.name', registrations: 1 } },
    ]),

    // 5. next matches - uses the compound index { status, scheduledAt }
    Match.find({ status: 'scheduled', isBye: { $ne: true } })
      .sort({ scheduledAt: 1 }).limit(5)
      .populate(participantPopulate).populate('tournament', 'name').populate('sport', 'name scoringType scoringConfig')
      .lean(),

    // 6. newest registrations - uses the index { status, createdAt }
    Registration.find().sort({ createdAt: -1 }).limit(5)
      .populate('tournament', 'name').populate('player', 'name profilePicture').populate('team', 'name logo')
      .lean(),

    // 7. activity feed from the CAPPED collection, newest first ($natural = insertion order)
    Activity.find({ action: { $ne: 'login' } }).sort({ $natural: -1 }).limit(8).lean(),
  ]);

  res.json({
    success: true,
    data: { counts, tournamentsByStatus, registrationsPerTournament, popularSports, upcomingMatches, recentRegistrations, recentActivities },
  });
}

/**
 * Rankings computed from the RESULTS collection (not from the cached stats), so they can
 * be checked against player.stats:
 *   $match results of this participant type
 *   $project both sides into an array -> $unwind (one document per side)
 *   $group per participant: played, wins, draws -> losses, win %
 *   $lookup the player/team (+ sport), optional sport filter, $sort, $limit
 */
function rankingPipeline({ participantModel, collection, as, fields, sportId, limit }) {
  return [
    { $match: { participantModel, ...PLAYED } },
    {
      $project: {
        sides: [
          { id: '$participantA', win: { $eq: ['$winner', '$participantA'] }, draw: '$isDraw' },
          { id: '$participantB', win: { $eq: ['$winner', '$participantB'] }, draw: '$isDraw' },
        ],
      },
    },
    { $unwind: '$sides' },
    {
      $group: {
        _id: '$sides.id',
        played: { $sum: 1 },
        wins: { $sum: { $cond: ['$sides.win', 1, 0] } },
        draws: { $sum: { $cond: ['$sides.draw', 1, 0] } },
      },
    },
    {
      $addFields: {
        losses: { $subtract: ['$played', { $add: ['$wins', '$draws'] }] },
        winPct: { $round: [{ $multiply: [{ $divide: ['$wins', '$played'] }, 100] }, 1] },
      },
    },
    { $lookup: { from: collection, localField: '_id', foreignField: '_id', as, pipeline: [{ $project: fields }] } },
    { $unwind: `$${as}` },
    ...(sportId ? [{ $match: { [`${as}.sport`]: sportId } }] : []),
    { $lookup: { from: 'sports', localField: `${as}.sport`, foreignField: '_id', as: 'sport', pipeline: [{ $project: { name: 1 } }] } },
    { $unwind: '$sport' },
    { $sort: { wins: -1, winPct: -1, played: -1, [`${as}.name`]: 1 } },
    { $limit: limit },
    { $project: { _id: 0, [as]: 1, sport: 1, played: 1, wins: 1, losses: 1, draws: 1, winPct: 1 } },
  ];
}

function rankingOptions(query) {
  return {
    sportId: query.sport ? toObjectId(query.sport, 'sport') : null,
    limit: Math.min(50, Math.max(1, parseInt(query.limit, 10) || 10)),
  };
}

/** GET /api/stats/rankings/players  (public) ?sport=&limit= */
async function playerRankings(req, res) {
  const data = await Result.aggregate(rankingPipeline({
    participantModel: 'Player', collection: 'players', as: 'player',
    fields: { name: 1, profilePicture: 1, city: 1, sport: 1 }, ...rankingOptions(req.query),
  }));
  data.forEach((row, i) => { row.rank = i + 1; });
  res.json({ success: true, data });
}

/** GET /api/stats/rankings/teams  (public) ?sport=&limit= */
async function teamRankings(req, res) {
  const data = await Result.aggregate(rankingPipeline({
    participantModel: 'Team', collection: 'teams', as: 'team',
    fields: { name: 1, logo: 1, sport: 1 }, ...rankingOptions(req.query),
  }));
  data.forEach((row, i) => { row.rank = i + 1; });
  res.json({ success: true, data });
}

module.exports = { publicStats, dashboard, playerRankings, teamRankings };
