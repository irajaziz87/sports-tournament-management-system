/**
 * Seed script - fills sports_tournament_db with realistic, CONSISTENT demo data.
 *
 *   npm run seed            wipe the database and insert all sample data
 *   npm run seed:destroy    wipe the database only
 *
 * Everything is built in memory first (ObjectIds are generated up front so documents can
 * reference each other), then written with insertMany() in dependency order.
 * Standings, player/team stats and the knockout winner are CALCULATED from the results,
 * so the numbers on every page agree with each other.
 *
 * WARNING: this DROPS the whole database (including any accounts you created).
 *
 * All timestamps are in the past and notifications are at most ~45 days old, because the
 * TTL index deletes notifications 90 days after createdAt. Re-run the seed before a demo
 * to "refresh" the dates.
 */
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const config = require('../config/env');
const { connectDB } = require('../config/db');
const M = require('../models');
const { buildStandings } = require('../utils/standings');

const sportsData = require('./data/sports');
const playersData = require('./data/players');
const teamsData = require('./data/teams');
const tournamentsData = require('./data/tournaments');

// ---------- helpers ----------
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const today = new Date();
today.setHours(0, 0, 0, 0);
/** Date `days` from today (negative = past) at `hours` o'clock */
const at = (days, hours = 0) => new Date(today.getTime() + days * DAY + hours * HOUR);
const oid = () => new mongoose.Types.ObjectId();
const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n] || 'th'}`;

const ACCOUNTS = {
  admin: { name: 'System Admin', email: 'admin@sports.com', password: 'Admin@123' },
  viewers: [
    { name: 'Guest Viewer', email: 'viewer@sports.com', password: 'Viewer@123' },
    { name: 'Kashif Mehmood', email: 'kashif.viewer@sports.com', password: 'Viewer@123' },
  ],
  playerPassword: 'Player@123',
};

/** Drop everything, then recreate collections (capped `activities`) and all indexes. */
async function resetDatabase() {
  const models = Object.values(M);
  // Wait for Mongoose's automatic index build to finish first, otherwise it could
  // re-create `activities` as a NORMAL collection right after we drop the database.
  await Promise.all(models.map((model) => model.init()));
  await mongoose.connection.db.dropDatabase();
  for (const model of models) {
    await model.createCollection();
    await model.syncIndexes();
  }
}

// ---------- fixture builders (same algorithms the fixture service will use) ----------

/** Standard bracket order: 8 -> [1,8,4,5,2,7,3,6] so seeds 1 and 2 can only meet in the final */
function bracketOrder(size) {
  let order = [1, 2];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

function knockoutRoundName(matchesInRound) {
  if (matchesInRound === 1) return 'Final';
  if (matchesInRound === 2) return 'Semi-final';
  if (matchesInRound === 4) return 'Quarter-final';
  return `Round of ${matchesInRound * 2}`;
}

/** Creates every knockout round up front and links each match to the one its winner goes to. */
function buildKnockout(participants) {
  const size = participants.length;
  if (size & (size - 1)) throw new Error('Seed knockout needs a power-of-2 field (no byes in sample data)');
  const order = bracketOrder(size);
  const rounds = [];
  let count = size / 2;
  for (let r = 1; count >= 1; r += 1, count /= 2) {
    rounds.push(Array.from({ length: count }, () => ({
      _id: oid(), round: r, roundName: knockoutRoundName(count), stage: 'knockout',
      participantA: null, participantB: null, nextMatch: null, nextSlot: null,
    })));
  }
  rounds[0].forEach((m, i) => {
    m.participantA = participants[order[2 * i] - 1];
    m.participantB = participants[order[2 * i + 1] - 1];
  });
  rounds.forEach((round, r) => {
    if (!rounds[r + 1]) return;
    round.forEach((m, i) => {
      m.nextMatch = rounds[r + 1][Math.floor(i / 2)]._id;
      m.nextSlot = i % 2 === 0 ? 'A' : 'B';
    });
  });
  return rounds.flat();
}

/** Circle method: fix the first participant, rotate the rest. legs = 2 adds the return fixtures. */
function buildRoundRobin(participants, legs = 1) {
  const list = participants.length % 2 ? [...participants, null] : [...participants]; // null = BYE
  const n = list.length;
  const firstLeg = [];
  for (let r = 0; r < n - 1; r += 1) {
    for (let i = 0; i < n / 2; i += 1) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a && b) firstLeg.push({ round: r + 1, participantA: a, participantB: b });
    }
    list.splice(1, 0, list.pop()); // rotate everyone except list[0]
  }
  const fixtures = firstLeg.map((f) => ({ ...f, leg: 1 }));
  if (legs === 2) {
    firstLeg.forEach((f) => fixtures.push({
      round: f.round + n - 1, participantA: f.participantB, participantB: f.participantA, leg: 2,
    }));
  }
  return fixtures.map((f) => ({ _id: oid(), ...f, roundName: `Matchday ${f.round}`, stage: 'league' }));
}

/** Turns a scripted score ({ sets } or { periods }) into a full result document. */
function buildResult({ match, spec, sport, tournament, adminId, nameOf }) {
  const result = {
    _id: oid(),
    match: match._id,
    tournament: tournament._id,
    participantModel: match.participantModel,
    participantA: match.participantA,
    participantB: match.participantB,
    resultType: 'normal',
    recordedBy: adminId,
    createdAt: new Date(match.scheduledAt.getTime() + 2 * HOUR),
  };
  if (spec.sets) {
    result.sets = spec.sets.map(([a, b], i) => ({ setNumber: i + 1, a, b }));
    result.scoreA = spec.sets.filter(([a, b]) => a > b).length;
    result.scoreB = spec.sets.filter(([a, b]) => b > a).length;
  } else {
    const label = sport.scoringConfig.periodLabel || 'Period';
    result.periods = spec.periods.map(([a, b], i) => ({ label: `${ordinal(i + 1)} ${label}`, a, b }));
    result.scoreA = spec.periods.reduce((sum, [a]) => sum + a, 0);
    result.scoreB = spec.periods.reduce((sum, [, b]) => sum + b, 0);
  }
  result.isDraw = result.scoreA === result.scoreB;
  if (result.isDraw) {
    result.winner = null;
    result.loser = null;
    result.notes = `Draw ${result.scoreA}-${result.scoreB}`;
  } else {
    const aWon = result.scoreA > result.scoreB;
    result.winner = aWon ? match.participantA : match.participantB;
    result.loser = aWon ? match.participantB : match.participantA;
    const high = Math.max(result.scoreA, result.scoreB);
    const low = Math.min(result.scoreA, result.scoreB);
    result.notes = `${nameOf(result.winner)} beat ${nameOf(result.loser)} ${high}-${low}`;
  }
  return result;
}

// ---------- main ----------
async function seed() {
  // 1. Accounts -----------------------------------------------------------
  // Passwords are hashed once here. insertMany() does NOT run the pre('save') hook,
  // so the hash is stored exactly once (never double-hashed).
  const [adminHash, playerHash, viewerHash] = await Promise.all(
    [ACCOUNTS.admin.password, ACCOUNTS.playerPassword, ACCOUNTS.viewers[0].password].map((p) => bcrypt.hash(p, 10))
  );
  const admin = { _id: oid(), ...ACCOUNTS.admin, password: adminHash, role: 'admin', createdAt: at(-120) };
  const viewers = ACCOUNTS.viewers.map((v) => ({ _id: oid(), ...v, password: viewerHash, role: 'viewer', createdAt: at(-30) }));

  // 2. Sports ------------------------------------------------------------
  const sports = sportsData.map((s) => ({ _id: oid(), ...s, createdAt: at(-110) }));
  const sportByName = Object.fromEntries(sports.map((s) => [s.name, s]));

  // 3. Players + their user accounts (ONE-TO-ONE, both sides set) ----------
  const players = playersData.map((p) => ({
    _id: oid(), ...p, sport: sportByName[p.sport]._id, registrationDate: at(-45), createdAt: at(-45),
    stats: { matchesPlayed: 0, wins: 0, losses: 0, draws: 0, tournamentsPlayed: 0, tournamentsWon: 0 },
  }));
  const playerUsers = players.map((p) => ({
    _id: oid(), name: p.name, email: p.email, password: playerHash, role: 'player', player: p._id, createdAt: at(-45),
  }));
  players.forEach((p, i) => { p.user = playerUsers[i]._id; });
  const playerByEmail = Object.fromEntries(players.map((p) => [p.email, p]));
  const userByPlayer = Object.fromEntries(players.map((p) => [String(p._id), p.user]));

  // 4. Teams (members[] = embedded references to players, MANY-TO-MANY) ---
  const teams = teamsData.map((t) => ({
    _id: oid(),
    ...t,
    sport: sportByName[t.sport]._id,
    captain: playerByEmail[t.captain]._id,
    members: t.members.map((m) => ({ ...m, player: playerByEmail[m.player]._id, joinedAt: at(-40) })),
    stats: { matchesPlayed: 0, wins: 0, losses: 0, draws: 0, tournamentsPlayed: 0, tournamentsWon: 0 },
    createdAt: at(-40),
  }));
  const teamByName = Object.fromEntries(teams.map((t) => [t.name, t]));

  const names = new Map([...players, ...teams].map((x) => [String(x._id), x.name]));
  const nameOf = (id) => names.get(String(id)) || 'TBD';

  // 5. Tournaments, registrations, matches, results -----------------------
  const tournaments = [];
  const registrations = [];
  const matches = [];
  const results = [];
  const notifications = [];
  const activities = [];

  for (const def of tournamentsData) {
    const sport = sportByName[def.sport];
    const isTeam = sport.sportType === 'team';
    const participantModel = isTeam ? 'Team' : 'Player';
    const { registrations: regDefs, results: resultDefs = {}, days, roundEveryDays = 1, ...fields } = def;
    // Registrations / approvals happened before the deadline - but never in the future
    // (an open tournament's deadline is still ahead, so its activity is placed up to yesterday).
    const lastEventDay = Math.min(days.deadline, -1);

    const tournament = {
      _id: oid(),
      ...fields,
      sport: sport._id,
      participantType: sport.sportType,
      registrationDeadline: at(days.deadline, 23),
      startDate: at(days.start),
      endDate: at(days.end, 23),
      standings: [],
      fixturesGenerated: false,
      currentRound: 0,
      createdBy: admin._id,
      createdAt: at(lastEventDay - 20),
    };
    tournaments.push(tournament);
    activities.push({ actor: admin._id, actorName: admin.name, action: 'created', entityType: 'Tournament', entityId: tournament._id, description: `Created tournament "${tournament.name}"`, createdAt: tournament.createdAt });

    // Registrations (junction collection)
    const approved = [];
    regDefs.forEach((r, i) => {
      const participant = isTeam ? teamByName[r.participant] : playerByEmail[r.participant];
      const registeredBy = isTeam ? userByPlayer[String(participant.captain)] : participant.user;
      const createdAt = at(lastEventDay - 8 + i * 0.25, 10);
      const reviewed = r.status === 'approved' || r.status === 'rejected';
      const reg = {
        _id: oid(),
        tournament: tournament._id,
        participantType: sport.sportType,
        [isTeam ? 'team' : 'player']: participant._id,
        registeredBy,
        status: r.status,
        paymentStatus: r.paymentStatus,
        seed: r.seed,
        remarks: r.remarks,
        reviewedBy: reviewed ? admin._id : undefined,
        reviewedAt: reviewed ? new Date(createdAt.getTime() + DAY) : undefined,
        createdAt,
      };
      registrations.push(reg);
      if (r.status === 'approved') approved.push(participant._id);

      // Notifications for the person who registered
      if (r.status === 'approved') {
        notifications.push({ user: registeredBy, type: 'approval', title: 'Registration approved', message: `${participant.name} is confirmed for ${tournament.name}.`, tournament: tournament._id, isRead: tournament.status !== 'registration_open', createdAt: reg.reviewedAt });
      } else if (r.status === 'rejected') {
        notifications.push({ user: registeredBy, type: 'rejection', title: 'Registration rejected', message: `Your registration for ${tournament.name} was rejected: ${r.remarks}`, tournament: tournament._id, createdAt: reg.reviewedAt });
        activities.push({ actor: admin._id, actorName: admin.name, action: 'rejected', entityType: 'Registration', entityId: reg._id, description: `Rejected ${participant.name} for "${tournament.name}"`, createdAt: reg.reviewedAt });
      } else if (r.status === 'pending') {
        notifications.push({ user: admin._id, type: 'registration', title: 'New registration', message: `${participant.name} registered for ${tournament.name} and is waiting for approval.`, tournament: tournament._id, createdAt });
        activities.push({ actor: registeredBy, actorName: participant.name, action: 'registered', entityType: 'Registration', entityId: reg._id, description: `${participant.name} registered for "${tournament.name}"`, createdAt });
      }
    });
    const approvedCount = regDefs.filter((r) => r.status === 'approved').length;
    if (approvedCount) {
      activities.push({ actor: admin._id, actorName: admin.name, action: 'approved', entityType: 'Registration', description: `Approved ${approvedCount} registrations for "${tournament.name}"`, createdAt: at(lastEventDay, 12) });
    }

    // Fixtures: only for tournaments that have started
    if (!['ongoing', 'completed'].includes(tournament.status)) continue;

    const seeded = [...approved]; // already in seed order
    const fixtures = tournament.format === 'knockout'
      ? buildKnockout(seeded)
      : buildRoundRobin(seeded, tournament.settings.legs || 1);

    const perRound = {};
    fixtures.forEach((f, i) => {
      perRound[f.round] = (perRound[f.round] || 0) + 1;
      Object.assign(f, {
        tournament: tournament._id,
        sport: sport._id,
        participantModel,
        matchNumber: i + 1,
        leg: f.leg || 1,
        group: null,
        isBye: false,
        scheduledAt: at(days.start + (f.round - 1) * roundEveryDays, 10 + (perRound[f.round] - 1) * 2),
        venue: `${tournament.location.venue} - ${isTeam ? 'Pitch' : 'Court'} ${perRound[f.round]}`,
        status: 'scheduled',
        result: null,
      });
    });
    tournament.fixturesGenerated = true;
    activities.push({ actor: admin._id, actorName: admin.name, action: 'generated', entityType: 'Tournament', entityId: tournament._id, description: `Generated ${fixtures.length} fixtures for "${tournament.name}"`, createdAt: at(days.start - 1, 18) });

    // Results - processed in match order so knockout winners can move into the next round
    const byId = new Map(fixtures.map((f) => [String(f._id), f]));
    const tournamentResults = [];
    for (const match of fixtures) {
      const spec = resultDefs[match.matchNumber];
      if (!spec) continue;
      const result = buildResult({ match, spec, sport, tournament, adminId: admin._id, nameOf });
      match.status = 'completed';
      match.result = result._id;
      tournamentResults.push(result);
      if (match.nextMatch && result.winner) {
        byId.get(String(match.nextMatch))[`participant${match.nextSlot}`] = result.winner;
      }
    }
    matches.push(...fixtures);
    results.push(...tournamentResults);

    // currentRound = the first round that still has unplayed matches (or the last round)
    const lastRound = Math.max(...fixtures.map((f) => f.round));
    const openRound = fixtures.find((f) => f.status !== 'completed');
    tournament.currentRound = openRound ? openRound.round : lastRound;

    // Embedded standings for table-based formats
    if (tournament.format !== 'knockout') {
      tournament.standings = buildStandings({
        participants: seeded, participantModel, results: tournamentResults, settings: tournament.settings, nameOf,
      });
    }

    // Knockout champion = winner of the final
    if (tournament.format === 'knockout' && !openRound) {
      const final = fixtures.find((f) => !f.nextMatch);
      const finalResult = tournamentResults.find((r) => String(r.match) === String(final._id));
      tournament.winner = finalResult.winner;
      tournament.winnerModel = participantModel;
      const champion = nameOf(finalResult.winner);
      activities.push({ actor: admin._id, actorName: admin.name, action: 'completed', entityType: 'Tournament', entityId: tournament._id, description: `${champion} won "${tournament.name}"`, createdAt: finalResult.createdAt });
      const winnerUser = isTeam ? userByPlayer[String(teams.find((t) => String(t._id) === String(finalResult.winner)).captain)] : userByPlayer[String(finalResult.winner)];
      notifications.push({ user: winnerUser, type: 'result', title: 'Champion!', message: `Congratulations, ${champion} won ${tournament.name}.`, tournament: tournament._id, isRead: true, createdAt: finalResult.createdAt });
    }

    // Result notifications for the latest matches of ongoing tournaments
    if (tournament.status === 'ongoing') {
      for (const r of tournamentResults) {
        for (const side of [r.participantA, r.participantB]) {
          const userId = isTeam ? userByPlayer[String(teams.find((t) => String(t._id) === String(side)).captain)] : userByPlayer[String(side)];
          const outcome = r.isDraw ? 'drew' : String(r.winner) === String(side) ? 'won' : 'lost';
          notifications.push({ user: userId, type: 'result', title: 'Match result', message: `${nameOf(side)} ${outcome} (${r.notes}) in ${tournament.name}.`, tournament: tournament._id, isRead: r.createdAt < at(-2), createdAt: r.createdAt });
        }
      }
      const latest = tournamentResults[tournamentResults.length - 1];
      if (latest) {
        activities.push({ actor: admin._id, actorName: admin.name, action: 'completed', entityType: 'Result', entityId: latest._id, description: `Recorded result: ${latest.notes} (${tournament.name})`, createdAt: latest.createdAt });
      }
    }
  }

  // 6. Cached stats, calculated from the results ---------------------------
  const statsOf = new Map([...players, ...teams].map((x) => [String(x._id), x.stats]));
  for (const r of results) {
    for (const side of [r.participantA, r.participantB]) {
      const s = statsOf.get(String(side));
      s.matchesPlayed += 1;
      if (r.isDraw) s.draws += 1;
      else if (String(r.winner) === String(side)) s.wins += 1;
      else s.losses += 1;
    }
  }
  const started = new Set(tournaments.filter((t) => ['ongoing', 'completed'].includes(t.status)).map((t) => String(t._id)));
  registrations
    .filter((r) => r.status === 'approved' && started.has(String(r.tournament)))
    .forEach((r) => { statsOf.get(String(r.player || r.team)).tournamentsPlayed += 1; });
  tournaments.filter((t) => t.winner).forEach((t) => { statsOf.get(String(t.winner)).tournamentsWon += 1; });

  // 7. Welcome notifications + catalogue activities ------------------------
  [...playerUsers, ...viewers].forEach((u) => {
    notifications.push({ user: u._id, type: 'system', title: 'Welcome!', message: `Hi ${u.name.split(' ')[0]}, welcome to the Sports Tournament Management System.`, isRead: true, createdAt: u.createdAt });
  });
  activities.push({ actor: admin._id, actorName: admin.name, action: 'created', entityType: 'Sport', description: `Added ${sports.length} sports to the catalogue`, createdAt: at(-110) });
  teams.forEach((t) => activities.push({ actor: admin._id, actorName: admin.name, action: 'created', entityType: 'Team', entityId: t._id, description: `Created team "${t.name}"`, createdAt: t.createdAt }));

  // 8. Write everything (insertMany, in dependency order) -------------------
  await M.User.insertMany([admin, ...viewers, ...playerUsers]);
  await M.Sport.insertMany(sports);
  await M.Player.insertMany(players);
  await M.Team.insertMany(teams);
  await M.Tournament.insertMany(tournaments);
  await M.Registration.insertMany(registrations);
  await M.Match.insertMany(matches);
  await M.Result.insertMany(results);
  await M.Notification.insertMany(notifications);
  // Capped collection keeps INSERTION order, so insert oldest first
  activities.sort((a, b) => a.createdAt - b.createdAt);
  await M.Activity.insertMany(activities);
}

async function printSummary() {
  console.log('\nCollection counts:');
  for (const model of Object.values(M)) {
    const count = await model.countDocuments();
    console.log(`  ${model.collection.collectionName.padEnd(14)} ${count}`);
  }
  const [info] = await mongoose.connection.db.listCollections({ name: 'activities' }).toArray();
  console.log(`  activities capped: ${Boolean(info?.options?.capped)}`);

  const tournaments = await M.Tournament.find().populate('sport', 'name').populate('winner', 'name').sort({ startDate: 1 }).lean();
  console.log('\nTournaments:');
  for (const t of tournaments) {
    const matches = await M.Match.countDocuments({ tournament: t._id });
    const done = await M.Match.countDocuments({ tournament: t._id, status: 'completed' });
    const regs = await M.Registration.countDocuments({ tournament: t._id });
    console.log(`  ${t.name.padEnd(36)} ${t.sport.name.padEnd(13)} ${t.format.padEnd(12)} ${t.status.padEnd(18)} regs ${regs}  matches ${done}/${matches}${t.winner ? `  winner: ${t.winner.name}` : ''}`);
  }

  console.log('\nLogin accounts:');
  console.log(`  admin   ${ACCOUNTS.admin.email} / ${ACCOUNTS.admin.password}`);
  console.log(`  viewer  ${ACCOUNTS.viewers[0].email} / ${ACCOUNTS.viewers[0].password}`);
  console.log(`  player  ali.khan@sports.com (or any player email) / ${ACCOUNTS.playerPassword}`);
}

(async () => {
  const destroyOnly = process.argv.includes('--destroy');
  if (config.nodeEnv === 'production' && !process.argv.includes('--force')) {
    console.error('Refusing to wipe the database while NODE_ENV=production (add --force to override).');
    process.exit(1);
  }

  await connectDB();
  console.log(`Wiping database "${mongoose.connection.name}"...`);
  await resetDatabase();

  if (destroyOnly) {
    console.log('Database wiped. Collections and indexes recreated empty.');
  } else {
    await seed();
    console.log('Sample data inserted.');
    await printSummary();
  }
  await mongoose.disconnect();
})().catch(async (err) => {
  console.error('Seeding failed:', err.message);
  if (err.errors) Object.values(err.errors).forEach((e) => console.error(`  - ${e.path}: ${e.message}`));
  if (err.writeErrors) err.writeErrors.slice(0, 5).forEach((e) => console.error(`  - ${e.errmsg || e.err?.errmsg}`));
  await mongoose.disconnect();
  process.exitCode = 1;
});
