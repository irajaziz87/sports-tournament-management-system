/**
 * aggregation.js - the aggregation pipelines of the project, run on the real data (READ-ONLY).
 *
 * Run (from the project folder, after `npm run seed` in backend/):
 *   mongosh "mongodb://127.0.0.1:27017/?replicaSet=rs0" --quiet database/aggregation.js
 *
 * An aggregation pipeline is a list of STAGES; documents flow through them like water
 * through filters:  $match (filter) -> $group (summarise) -> $lookup (join) -> $sort -> ...
 * The same pipelines are used by the API in backend/controllers/statsController.js,
 * sportController.js, tournamentController.js and reportController.js.
 */
const app = db.getSiblingDB('sports_tournament_db');
if (!app.results.countDocuments()) {
  print('\nThe app database has no results - run "npm run seed" in backend/ first.\n');
  quit();
}

/** Prints rows as a simple text table */
function table(title, stages, rows, columns) {
  print(`\n${title}`);
  print(`  stages: ${stages}`);
  print(`  ${columns.map(([label, , w]) => label.padEnd(w)).join(' ')}`);
  print(`  ${columns.map(([, , w]) => '-'.repeat(w)).join(' ')}`);
  rows.forEach((r) => print(`  ${columns.map(([, get, w]) => String(get(r) ?? '').slice(0, w).padEnd(w)).join(' ')}`));
  if (!rows.length) print('  (no rows)');
}

const PLAYED = { resultType: { $in: ['normal', 'walkover'] } }; // byes / abandoned do not count
// turns one result into two "side" documents: { id, win, draw, for, against }
const SIDES = {
  $project: {
    tournament: 1,
    sides: [
      { id: '$participantA', win: { $eq: ['$winner', '$participantA'] }, draw: '$isDraw', for: '$scoreA', against: '$scoreB' },
      { id: '$participantB', win: { $eq: ['$winner', '$participantB'] }, draw: '$isDraw', for: '$scoreB', against: '$scoreA' },
    ],
  },
};

print('\n=== aggregation.js (sports_tournament_db) ===');

// 1 ---------------------------------------------------------------
table('1. Top 10 players by wins',
  '$match -> $group by winner -> $sort -> $limit -> $lookup players -> $unwind -> $project',
  app.results.aggregate([
    { $match: { participantModel: 'Player', winner: { $ne: null }, ...PLAYED } },
    { $group: { _id: '$winner', wins: { $sum: 1 } } },
    { $sort: { wins: -1, _id: 1 } },
    { $limit: 10 },
    { $lookup: { from: 'players', localField: '_id', foreignField: '_id', as: 'player' } },
    { $unwind: '$player' },
    { $project: { _id: 0, name: '$player.name', city: '$player.city', wins: 1 } },
  ]).toArray(),
  [['Player', (r) => r.name, 18], ['City', (r) => r.city, 12], ['Wins', (r) => r.wins, 5]]);

// 2 ---------------------------------------------------------------
table('2. Total matches per player',
  '$match -> $project [A, B] -> $unwind -> $group $sum -> $lookup -> $sort',
  app.results.aggregate([
    { $match: { participantModel: 'Player', ...PLAYED } },
    { $project: { sides: ['$participantA', '$participantB'] } },
    { $unwind: '$sides' },
    { $group: { _id: '$sides', matches: { $sum: 1 } } },
    { $lookup: { from: 'players', localField: '_id', foreignField: '_id', as: 'p', pipeline: [{ $project: { name: 1 } }] } },
    { $unwind: '$p' },
    { $sort: { matches: -1, 'p.name': 1 } },
  ]).toArray(),
  [['Player', (r) => r.p.name, 18], ['Matches', (r) => r.matches, 7]]);

// 3 ---------------------------------------------------------------
table('3. Most successful teams (wins + titles)',
  '$match Team results -> $group wins -> $lookup tournaments won (sub-pipeline $count) -> $lookup teams',
  app.results.aggregate([
    { $match: { participantModel: 'Team', winner: { $ne: null }, ...PLAYED } },
    { $group: { _id: '$winner', wins: { $sum: 1 } } },
    { $lookup: { from: 'tournaments', localField: '_id', foreignField: 'winner', as: 'titles', pipeline: [{ $count: 'n' }] } },
    { $lookup: { from: 'teams', localField: '_id', foreignField: '_id', as: 'team', pipeline: [{ $project: { name: 1 } }] } },
    { $unwind: '$team' },
    { $project: { _id: 0, team: '$team.name', wins: 1, titles: { $ifNull: [{ $first: '$titles.n' }, 0] } } },
    { $sort: { titles: -1, wins: -1 } },
  ]).toArray(),
  [['Team', (r) => r.team, 20], ['Wins', (r) => r.wins, 5], ['Titles', (r) => r.titles, 6]]);

// 4 ---------------------------------------------------------------
table('4. Team win percentage',
  '$match -> $project sides -> $unwind -> $group played/wins/draws -> $addFields winPct -> $lookup -> $sort',
  app.results.aggregate([
    { $match: { participantModel: 'Team', ...PLAYED } },
    SIDES,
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
    { $lookup: { from: 'teams', localField: '_id', foreignField: '_id', as: 't', pipeline: [{ $project: { name: 1 } }] } },
    { $unwind: '$t' },
    { $sort: { winPct: -1, wins: -1 } },
  ]).toArray(),
  [['Team', (r) => r.t.name, 20], ['P', (r) => r.played, 3], ['W', (r) => r.wins, 3], ['D', (r) => r.draws, 3], ['L', (r) => r.losses, 3], ['Win %', (r) => r.winPct, 6]]);

// 5 ---------------------------------------------------------------
table('5. Registrations per tournament (approved / pending / rejected)',
  '$group by tournament with $sum + $cond -> $lookup tournaments -> $unwind -> $sort',
  app.registrations.aggregate([
    {
      $group: {
        _id: '$tournament',
        approved: { $sum: { $cond: [{ $eq: ['$status', 'approved'] }, 1, 0] } },
        pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
        rejected: { $sum: { $cond: [{ $eq: ['$status', 'rejected'] }, 1, 0] } },
        total: { $sum: 1 },
      },
    },
    { $lookup: { from: 'tournaments', localField: '_id', foreignField: '_id', as: 't', pipeline: [{ $project: { name: 1, maxParticipants: 1 } }] } },
    { $unwind: '$t' },
    { $sort: { total: -1 } },
  ]).toArray(),
  [['Tournament', (r) => r.t.name, 36], ['Approved', (r) => `${r.approved}/${r.t.maxParticipants}`, 8], ['Pending', (r) => r.pending, 7], ['Rejected', (r) => r.rejected, 8]]);

// 6 ---------------------------------------------------------------
const league = app.tournaments.findOne({ format: 'league' });
if (league) {
  const s = league.settings;
  table(`6. Standings of "${league.name}" computed from results (compare with the embedded tournaments.standings)`,
    '$match tournament -> $project sides -> $unwind -> $group W/D/L/points ($switch) -> $addFields diff -> $sort -> $lookup',
    app.results.aggregate([
      { $match: { tournament: league._id, ...PLAYED } },
      SIDES,
      { $unwind: '$sides' },
      {
        $group: {
          _id: '$sides.id',
          played: { $sum: 1 },
          won: { $sum: { $cond: ['$sides.win', 1, 0] } },
          drawn: { $sum: { $cond: ['$sides.draw', 1, 0] } },
          scoreFor: { $sum: '$sides.for' },
          scoreAgainst: { $sum: '$sides.against' },
          points: {
            $sum: {
              $switch: {
                branches: [{ case: '$sides.win', then: s.pointsForWin }, { case: '$sides.draw', then: s.pointsForDraw }],
                default: s.pointsForLoss,
              },
            },
          },
        },
      },
      { $addFields: { lost: { $subtract: ['$played', { $add: ['$won', '$drawn'] }] }, diff: { $subtract: ['$scoreFor', '$scoreAgainst'] } } },
      { $sort: { points: -1, diff: -1, scoreFor: -1 } },
      { $lookup: { from: 'teams', localField: '_id', foreignField: '_id', as: 't', pipeline: [{ $project: { name: 1 } }] } },
      { $unwind: '$t' },
    ]).toArray(),
    [['Team', (r) => r.t.name, 20], ['P', (r) => r.played, 3], ['W', (r) => r.won, 3], ['D', (r) => r.drawn, 3], ['L', (r) => r.lost, 3], ['GF', (r) => r.scoreFor, 3], ['GA', (r) => r.scoreAgainst, 3], ['GD', (r) => r.diff, 4], ['Pts', (r) => r.points, 4]]);
  const embedded = app.tournaments.aggregate([
    { $match: { _id: league._id } },
    { $unwind: '$standings' },
    { $lookup: { from: 'teams', localField: 'standings.participant', foreignField: '_id', as: 't' } },
    { $project: { _id: 0, name: { $first: '$t.name' }, points: '$standings.points' } },
  ]).toArray();
  print(`  embedded standings (kept up to date by the result transaction): ${embedded.map((r) => `${r.name} ${r.points}`).join(', ')}`);
}

// 7 ---------------------------------------------------------------
table('7. Most popular sports (approved registrations)',
  '$match approved -> $lookup tournaments -> $unwind -> $group by sport -> $lookup sports -> $sort',
  app.registrations.aggregate([
    { $match: { status: 'approved' } },
    { $lookup: { from: 'tournaments', localField: 'tournament', foreignField: '_id', as: 't', pipeline: [{ $project: { sport: 1 } }] } },
    { $unwind: '$t' },
    { $group: { _id: '$t.sport', registrations: { $sum: 1 }, tournaments: { $addToSet: '$tournament' } } },
    { $lookup: { from: 'sports', localField: '_id', foreignField: '_id', as: 's', pipeline: [{ $project: { name: 1 } }] } },
    { $unwind: '$s' },
    { $project: { _id: 0, sport: '$s.name', registrations: 1, tournaments: { $size: '$tournaments' } } },
    { $sort: { registrations: -1 } },
  ]).toArray(),
  [['Sport', (r) => r.sport, 14], ['Registrations', (r) => r.registrations, 13], ['Tournaments', (r) => r.tournaments, 11]]);

// 8 ---------------------------------------------------------------
table('8. Player performance (badminton players)',
  '$match -> $lookup results with a $expr sub-pipeline (either side) -> $addFields counts, win %, average score -> $project -> $sort',
  app.players.aggregate([
    { $lookup: { from: 'sports', localField: 'sport', foreignField: '_id', as: 's' } },
    { $match: { 's.name': 'Badminton' } },
    {
      $lookup: {
        from: 'results',
        let: { pid: '$_id' },
        pipeline: [
          { $match: { $expr: { $in: ['$$pid', ['$participantA', '$participantB']] }, ...PLAYED } },
          { $project: { won: { $eq: ['$winner', '$$pid'] }, scored: { $cond: [{ $eq: ['$participantA', '$$pid'] }, '$scoreA', '$scoreB'] } } },
        ],
        as: 'games',
      },
    },
    {
      $addFields: {
        played: { $size: '$games' },
        wins: { $size: { $filter: { input: '$games', cond: '$$this.won' } } },
        avgSetsWon: { $round: [{ $ifNull: [{ $avg: '$games.scored' }, 0] }, 2] },
      },
    },
    { $addFields: { winPct: { $cond: [{ $gt: ['$played', 0] }, { $round: [{ $multiply: [{ $divide: ['$wins', '$played'] }, 100] }, 1] }, 0] } } },
    { $project: { _id: 0, name: 1, played: 1, wins: 1, winPct: 1, avgSetsWon: 1 } },
    { $sort: { winPct: -1, played: -1, name: 1 } },
  ]).toArray(),
  [['Player', (r) => r.name, 18], ['Played', (r) => r.played, 6], ['Wins', (r) => r.wins, 5], ['Win %', (r) => r.winPct, 6], ['Avg sets won', (r) => r.avgSetsWon, 12]]);

// + ---------------------------------------------------------------
const [dash] = app.tournaments.aggregate([
  {
    $facet: { // several independent pipelines over the same input, in ONE round trip
      byStatus: [{ $group: { _id: '$status', n: { $sum: 1 } } }, { $sort: { n: -1 } }],
      byFormat: [{ $group: { _id: '$format', n: { $sum: 1 } } }],
      capacity: [{ $group: { _id: null, places: { $sum: '$maxParticipants' }, avgFee: { $avg: '$entryFee' } } }],
    },
  },
]).toArray();
print('\n+ Dashboard counters with $facet (3 summaries in one query)');
print('  stages: $facet { byStatus: [$group, $sort], byFormat: [$group], capacity: [$group $sum $avg] }');
print(`  by status : ${dash.byStatus.map((x) => `${x._id} ${x.n}`).join(', ')}`);
print(`  by format : ${dash.byFormat.map((x) => `${x._id} ${x.n}`).join(', ')}`);
print(`  places    : ${dash.capacity[0].places} in total, average entry fee Rs ${Math.round(dash.capacity[0].avgFee)}`);

const page = 2;
const limit = 5;
const [paged] = app.players.aggregate([
  { $match: { status: 'active' } },
  { $sort: { name: 1 } },
  { $facet: { data: [{ $skip: (page - 1) * limit }, { $limit: limit }, { $project: { _id: 0, name: 1 } }], total: [{ $count: 'n' }] } },
]).toArray();
print(`\n+ Pagination with $facet (page ${page}, ${limit} per page) - used by GET /api/sports`);
print('  stages: $match -> $sort -> $facet { data: [$skip, $limit], total: [$count] }');
print(`  total ${paged.total[0].n} players, ${Math.ceil(paged.total[0].n / limit)} pages; page ${page}: ${paged.data.map((p) => p.name).join(', ')}`);

print('\nDone. Next: mongosh ... database/sample-queries.js\n');
