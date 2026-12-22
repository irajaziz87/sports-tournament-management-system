/**
 * Model verification:  npm run verify:models
 * Runs against a separate database "sports_tournament_test" (deleted at the end),
 * so your real data is never touched.
 *  1. Creates all collections + indexes from the Mongoose schemas
 *  2. Inserts one valid document per collection
 *  3. Attempts invalid operations that MUST be rejected (validation / unique indexes)
 *  4. Checks a transaction rollback and the capped-collection rule
 */
const mongoose = require('mongoose');
const { mongoUri } = require('../config/env');
const M = require('../models');

const TEST_DB = 'sports_tournament_test';
let passed = 0;
let failed = 0;

function ok(label) { passed += 1; console.log(`  PASS  ${label}`); }
function bad(label, info) { failed += 1; console.log(`  FAIL  ${label}${info ? ` -> ${info}` : ''}`); }

/** Expects `fn` to throw. kind: 'validation' | 'duplicate' | 'any' */
async function expectReject(label, kind, fn) {
  try {
    await fn();
    bad(label, 'operation was NOT rejected');
  } catch (err) {
    const isValidation = err.name === 'ValidationError';
    const isDuplicate = err.code === 11000;
    const match = kind === 'any' || (kind === 'validation' && isValidation) || (kind === 'duplicate' && isDuplicate);
    if (match) {
      const msg = isDuplicate ? `E11000 duplicate key ${JSON.stringify(err.keyValue)}` : err.message.split('\n')[0];
      ok(`${label}  [${msg.slice(0, 110)}]`);
    } else {
      bad(label, `unexpected error: ${err.message}`);
    }
  }
}

(async () => {
  await mongoose.connect(mongoUri, { dbName: TEST_DB, serverSelectionTimeoutMS: 8000 });
  const db = mongoose.connection.db;
  await db.dropDatabase();
  console.log(`Connected to test database "${TEST_DB}"\n`);

  // ---------- 1. Collections + indexes ----------
  console.log('1) Creating collections and indexes');
  for (const model of Object.values(M)) {
    await model.createCollection();
    await model.syncIndexes();
    const indexes = await model.collection.indexes();
    const names = indexes.map((i) => {
      const flags = [i.unique && 'unique', i.partialFilterExpression && 'partial', i.expireAfterSeconds && `TTL ${i.expireAfterSeconds}s`, i.textIndexVersion && 'text']
        .filter(Boolean).join(',');
      return `${JSON.stringify(i.key)}${flags ? ` (${flags})` : ''}`;
    });
    console.log(`  ${model.collection.collectionName.padEnd(14)} ${indexes.length} indexes: ${names.join('  ')}`);
  }
  const [activityInfo] = await db.listCollections({ name: 'activities' }).toArray();
  activityInfo?.options?.capped ? ok(`activities is CAPPED (size ${activityInfo.options.size} bytes, max ${activityInfo.options.max})`) : bad('activities capped');

  // ---------- 2. Valid documents ----------
  console.log('\n2) Inserting valid documents');
  const badminton = await M.Sport.create({
    name: 'Badminton', category: 'Racket', sportType: 'individual', scoringType: 'sets',
    scoringConfig: { setsToWin: 2, pointsPerSet: 21, periodLabel: 'Set' },
  });
  const football = await M.Sport.create({
    name: 'Football', category: 'Field', sportType: 'team', scoringType: 'goals',
    scoringConfig: { periods: 2, periodLabel: 'Half', allowDraw: true }, teamSize: { min: 7, max: 15 },
  });
  ok('sports: Badminton (individual) + Football (team)');

  const user = await M.User.create({ name: 'Ali Khan', email: 'ALI@test.com', password: 'secret123', role: 'player' });
  const storedUser = await M.User.findById(user._id).select('+password');
  storedUser.password.startsWith('$2') && storedUser.email === 'ali@test.com'
    ? ok('users: password stored as bcrypt hash, email lowercased')
    : bad('users: password hashing');
  (await storedUser.comparePassword('secret123')) ? ok('users: comparePassword() verifies the hash') : bad('comparePassword');

  const p1 = await M.Player.create({ user: user._id, name: 'Ali Khan', email: 'ali@test.com', age: 21, gender: 'Male', city: 'Lahore', sport: badminton._id });
  const p2 = await M.Player.create({ name: 'Sara Ahmed', email: 'sara@test.com', age: 22, gender: 'Female', city: 'Karachi', sport: badminton._id });
  const p3 = await M.Player.create({ name: 'Bilal Raza', email: 'bilal@test.com', age: 24, gender: 'Male', city: 'Lahore', sport: football._id });
  await M.User.updateOne({ _id: user._id }, { player: p1._id });
  ok('players: 3 created, user <-> player 1:1 link set');

  const team = await M.Team.create({
    name: 'Lahore Lions', sport: football._id, coach: { name: 'Coach Imran', phone: '0300-1234567' },
    members: [{ player: p3._id, position: 'Striker', jerseyNumber: 9 }], captain: p3._id,
  });
  ok('teams: created with embedded coach + members[] referencing players');

  const now = Date.now();
  const day = 86400000;
  const tournament = await M.Tournament.create({
    name: 'Spring Badminton Open', sport: badminton._id, participantType: 'individual',
    location: { venue: 'Sports Complex', city: 'Lahore' }, format: 'knockout', maxParticipants: 8,
    registrationDeadline: new Date(now + 5 * day), startDate: new Date(now + 7 * day), endDate: new Date(now + 9 * day),
    status: 'registration_open',
  });
  ok(`tournaments: created (virtual participantModel = ${tournament.participantModel}, registration open = ${tournament.isRegistrationOpen})`);

  await M.Registration.create({ tournament: tournament._id, participantType: 'individual', player: p1._id, status: 'approved' });
  await M.Registration.create({ tournament: tournament._id, participantType: 'individual', player: p2._id, status: 'approved' });
  ok('registrations: 2 players registered');

  const match = await M.Match.create({
    tournament: tournament._id, sport: badminton._id, participantModel: 'Player',
    participantA: p1._id, participantB: p2._id, round: 1, roundName: 'Final', matchNumber: 1, stage: 'knockout',
    scheduledAt: new Date(now + 7 * day), venue: 'Court 1',
  });
  const result = await M.Result.create({
    match: match._id, tournament: tournament._id, participantModel: 'Player',
    participantA: p1._id, participantB: p2._id, scoreA: 2, scoreB: 1,
    sets: [{ setNumber: 1, a: 21, b: 18 }, { setNumber: 2, a: 19, b: 21 }, { setNumber: 3, a: 21, b: 15 }],
    winner: p1._id, loser: p2._id,
  });
  await M.Match.updateOne({ _id: match._id }, { status: 'completed', result: result._id });
  ok('matches + results: match created, result with embedded set scores linked 1:1');

  const populated = await M.Match.findById(match._id).populate('participantA participantB', 'name').populate('result', 'scoreA scoreB');
  populated.participantA?.name === 'Ali Khan' && populated.result?.scoreA === 2
    ? ok(`populate(refPath): ${populated.participantA.name} vs ${populated.participantB.name}, ${populated.result.scoreA}-${populated.result.scoreB}`)
    : bad('refPath populate');

  await M.Notification.create({ user: user._id, type: 'approval', title: 'Approved', message: 'You are in!' });
  await M.Activity.create({ action: 'created', entityType: 'Tournament', entityId: tournament._id, description: 'Test activity' });
  ok('notifications + activities: created');

  // ---------- 3. Invalid operations ----------
  console.log('\n3) Invalid operations (each MUST be rejected)');
  await expectReject('Duplicate user email (unique index)', 'duplicate',
    () => M.User.create({ name: 'Copy', email: 'ali@test.com', password: 'secret123' }));
  await expectReject('Player age 5 (min 8)', 'validation',
    () => M.Player.create({ name: 'Kid', email: 'kid@test.com', age: 5, gender: 'Male', city: 'Lahore', sport: badminton._id }));
  await expectReject('Player gender "Unknown" (enum)', 'validation',
    () => M.Player.create({ name: 'X', email: 'x@test.com', age: 20, gender: 'Unknown', city: 'Lahore', sport: badminton._id }));
  await expectReject('Player missing required fields', 'validation', () => M.Player.create({ name: 'Nobody' }));
  await expectReject('Tournament ends before it starts', 'validation',
    () => M.Tournament.create({ ...tournament.toObject(), _id: undefined, endDate: new Date(now + 1 * day) }));
  await expectReject('Tournament format "swiss" (enum)', 'validation',
    () => M.Tournament.create({ ...tournament.toObject(), _id: undefined, format: 'swiss' }));
  await expectReject('Same player registers twice (unique partial index)', 'duplicate',
    () => M.Registration.create({ tournament: tournament._id, participantType: 'individual', player: p1._id }));
  await expectReject('Team registers for individual tournament', 'validation',
    () => M.Registration.create({ tournament: tournament._id, participantType: 'individual', team: team._id }));
  await expectReject('Same player added to a team twice', 'validation',
    () => M.Team.create({ name: 'Dup FC', sport: football._id, members: [{ player: p3._id }, { player: p3._id }] }));
  await expectReject('Match where a player plays himself', 'validation',
    () => M.Match.create({ tournament: tournament._id, sport: badminton._id, participantModel: 'Player', participantA: p1._id, participantB: p1._id, round: 1, matchNumber: 2 }));
  await expectReject('Second result for the same match (1:1 unique)', 'duplicate',
    () => M.Result.create({ match: match._id, tournament: tournament._id, participantModel: 'Player', participantA: p1._id, participantB: p2._id, winner: p2._id }));
  await expectReject('Result winner who did not play', 'validation',
    () => M.Result.create({ match: new mongoose.Types.ObjectId(), tournament: tournament._id, participantModel: 'Player', participantA: p1._id, participantB: p2._id, winner: p3._id }));

  // ---------- 4. Transactions ----------
  console.log('\n4) Transactions');
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const [reg] = await M.Registration.create([{ tournament: tournament._id, participantType: 'individual', player: p3._id }], { session });
      await M.Notification.create([{ user: user._id, type: 'registration', title: 'New registration', message: 'Bilal registered' }], { session });
      // Simulate a failure after two writes -> both must be rolled back
      if (reg) throw new Error('simulated failure after 2 writes');
    });
  } catch (err) {
    if (!err.message.startsWith('simulated')) throw err;
  }
  const leaked = await M.Registration.countDocuments({ player: p3._id }) + await M.Notification.countDocuments({ type: 'registration' });
  leaked === 0 ? ok('Aborted transaction rolled back registration + notification') : bad('rollback', `${leaked} docs leaked`);

  await expectReject('Writing to capped "activities" inside a transaction', 'any', () =>
    session.withTransaction(async () => {
      await M.Activity.create([{ action: 'created', entityType: 'Team', description: 'in txn' }], { session });
    }));
  await session.endSession();

  // ---------- Cleanup ----------
  await db.dropDatabase();
  console.log(`\nTest database dropped. RESULT: ${passed} passed, ${failed} failed`);
  await mongoose.disconnect();
  process.exitCode = failed ? 1 : 0;
})().catch(async (err) => {
  console.error('Verification crashed:', err);
  await mongoose.disconnect();
  process.exitCode = 1;
});
