/**
 * sample-queries.js - CRUD, relationships and transactions in plain mongosh.
 *
 * Run (from the project folder):
 *   mongosh "mongodb://127.0.0.1:27017/?replicaSet=rs0" --quiet database/sample-queries.js
 *
 * Part 1  CRUD           - writes only to the practice database "sports_tournament_lab"
 * Part 2  Relationships  - reads the real seeded data (sports_tournament_db), changes nothing
 * Part 3  Transactions   - commit and rollback, in the practice database
 */
const LAB = 'sports_tournament_lab';
const lab = db.getSiblingDB(LAB);
const app = db.getSiblingDB('sports_tournament_db');
const line = (label, value) => print(`  ${label.padEnd(44)} ${typeof value === 'string' ? value : JSON.stringify(value)}`);

print('\n=== sample-queries.js ===');

// =====================================================================
print(`\n--- Part 1: CRUD (${LAB}) ---`);
// collections.js may have added validators - these documents satisfy them
['sports', 'players'].forEach((c) => lab.getCollection(c).deleteMany({}));

// CREATE
const sport = lab.sports.insertOne({ name: 'Badminton', category: 'Racket', sportType: 'individual', scoringType: 'sets', scoringConfig: { setsToWin: 2, pointsPerSet: 21 }, teamSize: { min: 1, max: 1 }, status: 'active' });
line('insertOne  sports', `_id ${sport.insertedId}`);
const many = lab.players.insertMany([
  { name: 'Ali Khan', email: 'ali@lab.com', age: 24, gender: 'Male', city: 'Lahore', sport: sport.insertedId, status: 'active', stats: { matchesPlayed: 3, wins: 3, losses: 0 } },
  { name: 'Sara Ahmed', email: 'sara@lab.com', age: 22, gender: 'Female', city: 'Karachi', sport: sport.insertedId, status: 'active', stats: { matchesPlayed: 3, wins: 2, losses: 1 } },
  { name: 'Bilal Raza', email: 'bilal@lab.com', age: 27, gender: 'Male', city: 'Lahore', sport: sport.insertedId, status: 'active', stats: { matchesPlayed: 1, wins: 0, losses: 1 } },
  { name: 'Fatima Noor', email: 'fatima@lab.com', age: 19, gender: 'Female', city: 'Multan', sport: sport.insertedId, status: 'inactive', stats: { matchesPlayed: 1, wins: 0, losses: 1 } },
]);
line('insertMany players', `${Object.keys(many.insertedIds).length} documents`);

// READ
line('find({ city: "Lahore" }) names', lab.players.find({ city: 'Lahore' }, { _id: 0, name: 1 }).toArray().map((p) => p.name));
line('find age >= 22, sort age desc, limit 2', lab.players.find({ age: { $gte: 22 } }, { _id: 0, name: 1, age: 1 }).sort({ age: -1 }).limit(2).toArray());
line('find $or (Karachi OR inactive)', lab.players.find({ $or: [{ city: 'Karachi' }, { status: 'inactive' }] }).toArray().map((p) => p.name));
line('find embedded field stats.wins > 1', lab.players.find({ 'stats.wins': { $gt: 1 } }).toArray().map((p) => p.name));
line('findOne({ email: "sara@lab.com" }).name', lab.players.findOne({ email: 'sara@lab.com' }).name);
line('countDocuments({ status: "active" })', lab.players.countDocuments({ status: 'active' }));
line('distinct("city")', lab.players.distinct('city'));

// UPDATE
let r = lab.players.updateOne({ email: 'bilal@lab.com' }, { $set: { city: 'Islamabad' } });
line('updateOne $set city', `matched ${r.matchedCount}, modified ${r.modifiedCount}`);
r = lab.players.updateOne({ email: 'bilal@lab.com' }, { $inc: { 'stats.matchesPlayed': 1, 'stats.wins': 1 } });
line('updateOne $inc stats (like a result)', lab.players.findOne({ email: 'bilal@lab.com' }).stats);
r = lab.players.updateMany({ city: 'Lahore' }, { $set: { status: 'suspended' } });
line('updateMany Lahore -> suspended', `modified ${r.modifiedCount}`);
lab.players.updateOne({ email: 'ali@lab.com' }, { $push: { achievements: 'Lahore Open 2026' } });
lab.players.updateOne({ email: 'ali@lab.com' }, { $addToSet: { achievements: 'Lahore Open 2026' } }); // no duplicate
line('$push then $addToSet (array stays unique)', lab.players.findOne({ email: 'ali@lab.com' }).achievements);
r = lab.sports.updateOne({ name: 'Tennis' }, { $set: { category: 'Racket', sportType: 'individual', scoringType: 'sets' } }, { upsert: true });
line('updateOne with upsert (creates Tennis)', `upserted ${r.upsertedId ?? r.insertedId}`);

// DELETE
r = lab.players.deleteOne({ email: 'fatima@lab.com' });
line('deleteOne Fatima', `deleted ${r.deletedCount}`);
r = lab.players.deleteMany({ status: 'suspended' });
line('deleteMany suspended', `deleted ${r.deletedCount}`);
line('players left', lab.players.find().toArray().map((p) => p.name));

// =====================================================================
print('\n--- Part 2: relationships (sports_tournament_db, read-only) ---');
if (!app.players.countDocuments()) {
  print('  The app database is empty - run "npm run seed" in backend/ first.');
} else {
  // ONE-TO-ONE: users <-> players (both sides store the other's _id)
  const [u] = app.users.aggregate([
    { $match: { email: 'ali.khan@sports.com' } },
    { $lookup: { from: 'players', localField: 'player', foreignField: '_id', as: 'profile' } },
    { $project: { _id: 0, email: 1, role: 1, 'profile.name': 1, 'profile.city': 1, 'profile.user': 1 } },
  ]).toArray();
  print('\n  ONE-TO-ONE  users.player <-> players.user  ($lookup)');
  line('    user + profile', u);

  // ONE-TO-MANY: one sport -> many players (reference in the "many" side)
  print('\n  ONE-TO-MANY  sports -> players  (players.sport holds the reference)');
  app.sports.aggregate([
    { $lookup: { from: 'players', localField: '_id', foreignField: 'sport', as: 'players' } },
    { $project: { _id: 0, name: 1, players: { $size: '$players' } } },
    { $sort: { players: -1 } },
  ]).forEach((s) => line(`    ${s.name}`, `${s.players} players`));

  // MANY-TO-MANY: players <-> teams through the members[] array (multikey index)
  const hassan = app.players.findOne({ name: 'Hassan Ali' });
  print('\n  MANY-TO-MANY  players <-> teams  (teams.members[].player, multikey index)');
  line('    teams of Hassan Ali', app.teams.find({ 'members.player': hassan._id }, { _id: 0, name: 1 }).toArray().map((t) => t.name));
  const [lions] = app.teams.aggregate([
    { $match: { name: 'Lahore Lions' } },
    { $lookup: { from: 'players', localField: 'members.player', foreignField: '_id', as: 'squad' } },
    { $project: { _id: 0, name: 1, squad: '$squad.name' } },
  ]).toArray();
  line('    squad of Lahore Lions', lions.squad);

  // MANY-TO-MANY with data: tournaments <-> players through the registrations JUNCTION collection
  print('\n  JUNCTION COLLECTION  tournaments <-> participants  (registrations, with status / seed / payment)');
  app.registrations.aggregate([
    { $match: { participantType: 'individual' } },
    { $lookup: { from: 'tournaments', localField: 'tournament', foreignField: '_id', as: 't' } },
    { $lookup: { from: 'players', localField: 'player', foreignField: '_id', as: 'p' } },
    { $project: { _id: 0, tournament: { $first: '$t.name' }, player: { $first: '$p.name' }, status: 1, seed: 1 } },
    { $sort: { tournament: 1, seed: 1 } },
    { $limit: 5 },
  ]).forEach((x) => line(`    ${x.tournament}`, `${x.player} - ${x.status}${x.seed ? `, seed ${x.seed}` : ''}`));

  // POLYMORPHIC reference: matches.participantA is a Player OR a Team (participantModel says which)
  print('\n  POLYMORPHIC REFERENCE  matches.participantA/B -> players OR teams  (participantModel)');
  app.matches.aggregate([
    { $match: { status: 'completed' } },
    { $group: { _id: '$participantModel', match: { $first: '$$ROOT' } } },
    { $replaceWith: '$match' },
    { $lookup: { from: 'players', localField: 'participantA', foreignField: '_id', as: 'pa' } },
    { $lookup: { from: 'teams', localField: 'participantA', foreignField: '_id', as: 'ta' } },
    { $lookup: { from: 'players', localField: 'participantB', foreignField: '_id', as: 'pb' } },
    { $lookup: { from: 'teams', localField: 'participantB', foreignField: '_id', as: 'tb' } },
    {
      $project: {
        _id: 0, participantModel: 1,
        a: { $cond: [{ $eq: ['$participantModel', 'Team'] }, { $first: '$ta.name' }, { $first: '$pa.name' }] },
        b: { $cond: [{ $eq: ['$participantModel', 'Team'] }, { $first: '$tb.name' }, { $first: '$pb.name' }] },
      },
    },
  ]).forEach((m) => line(`    participantModel = ${m.participantModel}`, `${m.a} vs ${m.b}`));

  // ONE-TO-ONE: matches <-> results (unique index on results.match)
  const [res] = app.results.aggregate([
    { $lookup: { from: 'matches', localField: 'match', foreignField: '_id', as: 'm' } },
    { $match: { 'm.roundName': 'Final' } },
    { $project: { _id: 0, round: { $first: '$m.roundName' }, sets: 1, notes: 1 } },
  ]).toArray();
  print('\n  ONE-TO-ONE  matches <-> results  (unique index results.match)');
  line('    result of the badminton Final', res);

  // SELF-REFERENCE: matches.nextMatch -> matches. $graphLookup follows the chain recursively.
  const ali = app.players.findOne({ name: 'Ali Khan' });
  const firstMatch = app.matches.find({ stage: 'knockout', round: 1, $or: [{ participantA: ali._id }, { participantB: ali._id }] }).limit(1).toArray()[0];
  if (firstMatch) {
    const [path] = app.matches.aggregate([
      { $match: { _id: firstMatch._id } },
      { $graphLookup: { from: 'matches', startWith: '$nextMatch', connectFromField: 'nextMatch', connectToField: '_id', as: 'path', depthField: 'depth' } },
      { $project: { _id: 0, start: '$roundName', path: { $sortArray: { input: '$path', sortBy: { depth: 1 } } } } },
      { $project: { start: 1, path: '$path.roundName' } },
    ]).toArray();
    print('\n  SELF-REFERENCE  matches.nextMatch -> matches  ($graphLookup walks the bracket)');
    line('    Ali Khan\'s road to the title', [path.start, ...path.path].join(' -> '));
  }

  // EMBEDDED documents: standings inside the tournament, members inside the team
  const [table] = app.tournaments.aggregate([
    { $match: { format: 'league' } },
    { $project: { _id: 0, name: 1, top: { $first: '$standings' }, rows: { $size: '$standings' } } },
  ]).toArray();
  print('\n  EMBEDDED  tournaments.standings[]  (read together with the tournament, no join)');
  line(`    ${table.name}`, `${table.rows} rows, leader has ${table.top.points} points`);
}

// =====================================================================
print(`\n--- Part 3: transactions (${LAB}) ---`);
// collections used inside a transaction must exist first
['registrations', 'notifications', 'activities'].forEach((c) => {
  if (!lab.getCollectionNames().includes(c)) {
    lab.createCollection(c, c === 'activities' ? { capped: true, size: 1024 * 1024, max: 1000 } : {});
  }
});
lab.registrations.deleteMany({}); // start from empty so the counts are easy to follow
lab.notifications.deleteMany({});
const counts = () =>`registrations ${lab.registrations.countDocuments()}, notifications ${lab.notifications.countDocuments()}`;
const tournamentId = ObjectId();
const playerId = ObjectId();
const adminId = ObjectId();
print(`  before:                ${counts()}`);

// A. COMMIT: the registration and the admin notification are saved together
let session = db.getMongo().startSession();
let s = session.getDatabase(LAB);
session.startTransaction({ readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
s.registrations.insertOne({ tournament: tournamentId, participantType: 'individual', player: playerId, status: 'pending' });
s.notifications.insertOne({ user: adminId, type: 'registration', title: 'New registration', message: 'A player registered.', isRead: false });
print(`  inside (not committed): other sessions still see ${counts()}`);
session.commitTransaction();
session.endSession();
print(`  after COMMIT:          ${counts()}   <- both writes saved`);

// B. ROLLBACK: the second write breaks a rule, so the first one is undone too
session = db.getMongo().startSession();
s = session.getDatabase(LAB);
session.startTransaction();
try {
  s.notifications.insertOne({ user: adminId, type: 'approval', title: 'Approved', message: 'Your entry was approved.', isRead: false });
  const approved = 8;
  const max = 8;
  if (approved >= max) throw new Error('Tournament is full (8/8)'); // the capacity check in registrationController
  s.registrations.updateOne({ player: playerId }, { $set: { status: 'approved' } });
  session.commitTransaction();
} catch (e) {
  session.abortTransaction();
  print(`  error "${e.message}" -> abortTransaction()`);
} finally {
  session.endSession();
}
print(`  after ROLLBACK:        ${counts()}   <- the notification written before the error is gone`);
line('  registration status is still', lab.registrations.findOne({ player: playerId }).status);

// C. Capped collections cannot be written inside a transaction (why activities are logged after commit)
session = db.getMongo().startSession();
s = session.getDatabase(LAB);
session.startTransaction();
try {
  s.activities.insertOne({ action: 'created', entityType: 'Tournament', description: 'test' });
  session.commitTransaction();
  print('  capped insert inside a transaction: accepted');
} catch (e) {
  session.abortTransaction();
  print(`  capped insert inside a transaction: REFUSED - "${e.message.replace(/^.*?(is a capped collection)/, 'activities $1').slice(0, 120)}"`);
  print('  -> so the app writes the activity log right AFTER the transaction commits (backend/utils/activity.js)');
} finally {
  session.endSession();
}

print('\nDone. The practice database can be removed with:  db.getSiblingDB("sports_tournament_lab").dropDatabase()\n');
