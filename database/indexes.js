/**
 * indexes.js - every index of the project + explain() proof that MongoDB uses them.
 *
 * Run (from the project folder):
 *   mongosh "mongodb://127.0.0.1:27017/?replicaSet=rs0" --quiet database/indexes.js
 *
 * Part 1  creates all indexes in the practice database "sports_tournament_lab"
 * Part 2  shows what unique / partial / TTL indexes do (in the practice database)
 * Part 3  explain("executionStats") on the REAL seeded data (read-only):
 *         IXSCAN (index scan) versus COLLSCAN (reading every document)
 *
 * The app's own indexes are created by Mongoose from the schemas in backend/models
 * (same definitions as Part 1). Part 3 lists them from the real database.
 */
const LAB = 'sports_tournament_lab';
const APP = 'sports_tournament_db';
const lab = db.getSiblingDB(LAB);
const app = db.getSiblingDB(APP);
const NINETY_DAYS = 90 * 24 * 60 * 60;

print(`\n=== indexes.js ===\n\n--- Part 1: create indexes (${LAB}) ---`);

const INDEXES = [
  // [collection, keys, options, why]
  ['users', { email: 1 }, { unique: true }, 'login lookup, no duplicate accounts'],
  ['users', { role: 1 }, {}, 'filter users by role'],
  ['sports', { name: 1 }, { unique: true }, 'no duplicate sports'],
  ['sports', { status: 1 }, {}, 'active sports'],
  ['players', { email: 1 }, { unique: true }, 'no duplicate player profiles'],
  ['players', { user: 1 }, { unique: true, partialFilterExpression: { user: { $type: 'objectId' } } }, 'ONE-TO-ONE user link (only when set)'],
  ['players', { sport: 1, status: 1 }, {}, 'COMPOUND: active players of a sport'],
  ['players', { name: 'text', city: 'text' }, { weights: { name: 5, city: 1 }, name: 'player_text' }, 'TEXT search box'],
  ['players', { 'stats.wins': -1 }, {}, 'ranking sort'],
  ['teams', { name: 1, sport: 1 }, { unique: true }, 'COMPOUND UNIQUE: name unique per sport'],
  ['teams', { 'members.player': 1 }, {}, 'MULTIKEY: teams of a player'],
  ['teams', { name: 'text' }, { name: 'team_text' }, 'TEXT search'],
  ['tournaments', { status: 1, startDate: 1 }, {}, 'COMPOUND: upcoming / ongoing by date'],
  ['tournaments', { sport: 1 }, {}, 'filter by sport'],
  ['tournaments', { name: 'text', description: 'text' }, { weights: { name: 5, description: 1 }, name: 'tournament_text' }, 'TEXT search'],
  ['registrations', { tournament: 1, player: 1 }, { unique: true, partialFilterExpression: { player: { $type: 'objectId' } }, name: 'uniq_tournament_player' }, 'PARTIAL UNIQUE: one entry per player'],
  ['registrations', { tournament: 1, team: 1 }, { unique: true, partialFilterExpression: { team: { $type: 'objectId' } }, name: 'uniq_tournament_team' }, 'PARTIAL UNIQUE: one entry per team'],
  ['registrations', { tournament: 1, status: 1 }, {}, 'capacity check / counts'],
  ['registrations', { status: 1, createdAt: -1 }, {}, 'recent / pending registrations'],
  ['matches', { tournament: 1, round: 1, matchNumber: 1 }, {}, 'fixture list & bracket order'],
  ['matches', { status: 1, scheduledAt: 1 }, {}, 'upcoming matches (no in-memory sort)'],
  ['matches', { participantA: 1 }, {}, 'match history (side A)'],
  ['matches', { participantB: 1 }, {}, 'match history (side B)'],
  ['results', { match: 1 }, { unique: true }, 'ONE-TO-ONE, no double scoring'],
  ['results', { tournament: 1 }, {}, 'results of a tournament'],
  ['results', { winner: 1 }, {}, 'most wins'],
  ['results', { participantModel: 1, createdAt: -1 }, {}, 'latest player / team results'],
  ['notifications', { user: 1, isRead: 1, createdAt: -1 }, {}, 'unread badge + newest first'],
  ['notifications', { createdAt: 1 }, { expireAfterSeconds: NINETY_DAYS }, 'TTL: auto-delete after 90 days'],
];

INDEXES.forEach(([coll, keys, options, why]) => {
  const name = lab.getCollection(coll).createIndex(keys, options);
  print(`  ${coll.padEnd(14)} ${name.padEnd(36)} ${why}`);
});
print(`  -> ${INDEXES.length} indexes (+ the automatic _id index on every collection)`);

// ------------------------------------------------------------------
print('\n--- Part 2: what the special indexes enforce ---');
function attempt(label, fn) {
  try {
    fn();
    print(`  ACCEPTED  ${label}`);
  } catch (e) {
    print(`  REJECTED  ${label}  ->  ${e.code === 11000 ? 'E11000 duplicate key' : e.message.split('\n')[0]}`);
  }
}
// a second practice database WITHOUT validators, so these tiny documents only test the indexes
const lab2 = db.getSiblingDB(`${LAB}_indexdemo`);
lab2.dropDatabase();
INDEXES.filter(([c]) => ['users', 'registrations', 'teams', 'notifications'].includes(c))
  .forEach(([c, keys, options]) => lab2.getCollection(c).createIndex(keys, options));

attempt('user ali@x.com', () => lab2.users.insertOne({ email: 'ali@x.com' }));
attempt('second user ali@x.com (UNIQUE)', () => lab2.users.insertOne({ email: 'ali@x.com' }));

const t = ObjectId();
const p = ObjectId();
attempt('player P registers for tournament T', () => lab2.registrations.insertOne({ tournament: t, player: p }));
attempt('player P registers for T again (PARTIAL UNIQUE)', () => lab2.registrations.insertOne({ tournament: t, player: p }));
attempt('team X registers for T (no player field)', () => lab2.registrations.insertOne({ tournament: t, team: ObjectId() }));
attempt('team Y registers for T (no player field either - partial index ignores it)', () => lab2.registrations.insertOne({ tournament: t, team: ObjectId() }));

const football = ObjectId();
attempt('team "Lions" in football', () => lab2.teams.insertOne({ name: 'Lions', sport: football }));
attempt('team "Lions" in basketball (COMPOUND UNIQUE allows)', () => lab2.teams.insertOne({ name: 'Lions', sport: ObjectId() }));
attempt('team "Lions" in football again', () => lab2.teams.insertOne({ name: 'Lions', sport: football }));

const ttl = lab2.notifications.getIndexes().find((i) => i.expireAfterSeconds !== undefined);
print(`  TTL index "${ttl.name}": documents expire ${ttl.expireAfterSeconds / 86400} days after createdAt`);
print('  (MongoDB\'s background TTL monitor runs every 60 seconds and deletes expired notifications)');
lab2.dropDatabase();

// ------------------------------------------------------------------
print(`\n--- Part 3: explain() on the real data (${APP}, read-only) ---`);
if (!app.players.countDocuments()) {
  print('  The app database is empty - run "npm run seed" in backend/ first.\n');
  quit();
}

/** All stage names of the winning plan, e.g. "FETCH > IXSCAN" */
function stagesOf(plan) {
  const out = [];
  (function walk(node) {
    if (!node) return;
    const n = node.queryPlan || node; // newer servers wrap the plan in queryPlan
    if (n.stage) out.push(n.stage + (n.indexName ? `(${n.indexName})` : ''));
    walk(n.inputStage);
    (n.inputStages || []).forEach(walk);
  }(plan));
  return out.join(' > ');
}

function compare(title, cursorFn) {
  const withIndex = cursorFn().explain('executionStats');
  const without = cursorFn().hint({ $natural: 1 }).explain('executionStats'); // force a collection scan
  const s1 = withIndex.executionStats;
  const s2 = without.executionStats;
  print(`\n  ${title}`);
  print(`    with index : ${stagesOf(withIndex.queryPlanner.winningPlan).padEnd(58)} keys ${String(s1.totalKeysExamined).padStart(3)}  docs ${String(s1.totalDocsExamined).padStart(3)}  returned ${s1.nReturned}`);
  print(`    no index   : ${stagesOf(without.queryPlanner.winningPlan).padEnd(58)} keys ${String(s2.totalKeysExamined).padStart(3)}  docs ${String(s2.totalDocsExamined).padStart(3)}  returned ${s2.nReturned}`);
}

const badminton = app.sports.findOne({ name: 'Badminton' })._id;
const hassan = app.players.findOne({ name: 'Hassan Ali' })._id;

compare('1. Login: users.find({ email })                         [unique index email_1]',
  () => app.users.find({ email: 'ali.khan@sports.com' }));
compare('2. Active badminton players: players.find({ sport, status }) [compound sport_1_status_1]',
  () => app.players.find({ sport: badminton, status: 'active' }));
compare('3. Teams of a player: teams.find({ "members.player" })      [multikey members.player_1]',
  () => app.teams.find({ 'members.player': hassan }));
compare('4. Upcoming matches: matches.find({ status }).sort({ scheduledAt }) [compound, no SORT stage]',
  () => app.matches.find({ status: 'scheduled' }).sort({ scheduledAt: 1 }));
compare('5. Pending registrations: registrations.find({ status }).sort({ createdAt: -1 })',
  () => app.registrations.find({ status: 'pending' }).sort({ createdAt: -1 }));

const text = app.players.find({ $text: { $search: 'Lahore' } }).explain('executionStats');
print(`\n  6. Text search: players.find({ $text: { $search: "Lahore" } })   [text index player_text]`);
print(`    with index : ${stagesOf(text.queryPlanner.winningPlan)}   returned ${text.executionStats.nReturned}`);
print('    ($text queries cannot run without a text index - there is no COLLSCAN version)');

const multikey = app.teams.find({ 'members.player': hassan }).explain('queryPlanner');
const ixscan = (function find(n) { const x = n.queryPlan || n; return x.stage === 'IXSCAN' ? x : x.inputStage && find(x.inputStage); }(multikey.queryPlanner.winningPlan));
print(`\n  members.player_1 isMultiKey: ${ixscan?.isMultiKey}  (one index entry per array element)`);

print('\n  How to read this: IXSCAN = MongoDB jumped straight to the matching keys in the index;');
print('  COLLSCAN = it read every document. With 20 players the difference is small, with');
print('  100 000 players the index still reads only the matching handful of documents.');

print('\n--- Indexes that exist in the real app database ---');
app.getCollectionNames().sort().forEach((c) => {
  const names = app.getCollection(c).getIndexes().map((i) => i.name).filter((n) => n !== '_id_');
  print(`  ${c.padEnd(14)} ${names.join(', ') || '(only _id)'}`);
});
print('\nDone. Next: mongosh ... database/aggregation.js\n');
