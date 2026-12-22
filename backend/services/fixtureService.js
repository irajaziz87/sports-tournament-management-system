/**
 * Fixture generation - turns the approved registrations into matches.
 *
 *   knockout     single elimination. The bracket is padded to a power of 2 with BYES
 *                (top seeds get the byes), every round is created up front and linked
 *                through nextMatch / nextSlot (a SELF-REFERENCE tree).
 *   round_robin  everyone plays everyone once (circle method).
 *   league       the same, with an optional second leg (home & away).
 *   group_stage  snake-seeded groups play a round robin; later the top N of each
 *                group go into a knockout bracket ({ stage: 'knockout' }).
 *
 * Everything is written in ONE transaction: matches, the tournament (status, standings),
 * participants' tournamentsPlayed stats and the "fixtures are out" notifications.
 */
const mongoose = require('mongoose');
const { Tournament, Registration, Match, Player, Team } = require('../models');
const ApiError = require('../utils/ApiError');
const { runTransaction } = require('../utils/transaction');
const { buildStandings } = require('../utils/standings');
const { notifyParticipants } = require('./notificationService');
const stats = require('./statsService');

const DAY = 24 * 60 * 60 * 1000;
const oid = () => new mongoose.Types.ObjectId();
const GROUP_LETTERS = 'ABCDEFGH';

/* ------------------------------------------------------------------ */
/* Pure builders (no database)                                         */
/* ------------------------------------------------------------------ */

/** Standard seeding order: 8 -> [1,8,4,5,2,7,3,6] so seeds 1 and 2 can only meet in the final */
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

/**
 * participants: ids in seed order. firstRound: round number of the first knockout round.
 * Returns match objects (with pre-generated _id so nextMatch links can be set before insert).
 */
function buildKnockout(participants, { firstRound = 1, thirdPlaceMatch = false } = {}) {
  let size = 2;
  while (size < participants.length) size *= 2;
  const order = bracketOrder(size);

  const rounds = [];
  for (let count = size / 2, r = firstRound; count >= 1; count /= 2, r += 1) {
    rounds.push(Array.from({ length: count }, () => ({
      _id: oid(), round: r, roundName: knockoutRoundName(count), stage: 'knockout',
      participantA: null, participantB: null, nextMatch: null, nextSlot: null, isBye: false,
    })));
  }
  // first round: seed numbers above the field size are byes
  rounds[0].forEach((m, i) => {
    m.participantA = participants[order[2 * i] - 1] || null;
    m.participantB = participants[order[2 * i + 1] - 1] || null;
    m.isBye = !m.participantA || !m.participantB;
  });
  // link every match to the one its winner goes to
  rounds.forEach((round, r) => {
    if (!rounds[r + 1]) return;
    round.forEach((m, i) => {
      m.nextMatch = rounds[r + 1][Math.floor(i / 2)]._id;
      m.nextSlot = i % 2 === 0 ? 'A' : 'B';
    });
  });
  const matches = rounds.flat();
  // needs 4+ real participants, otherwise a semi-final could be a bye with no loser
  if (thirdPlaceMatch && participants.length >= 4) {
    const finalRound = rounds[rounds.length - 1][0].round;
    matches.push({ _id: oid(), round: finalRound, roundName: 'Third place', stage: 'knockout', participantA: null, participantB: null, nextMatch: null, nextSlot: null, isBye: false });
  }
  return matches;
}

/** Circle method: fix the first participant, rotate the others. legs = 2 adds the return games. */
function buildRoundRobin(participants, { legs = 1, stage = 'league', group = null, roundLabel = 'Matchday' } = {}) {
  const list = participants.length % 2 ? [...participants, null] : [...participants]; // null = sits out
  const n = list.length;
  const firstLeg = [];
  for (let r = 0; r < n - 1; r += 1) {
    for (let i = 0; i < n / 2; i += 1) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a && b) firstLeg.push({ round: r + 1, participantA: r % 2 ? b : a, participantB: r % 2 ? a : b, leg: 1 });
    }
    list.splice(1, 0, list.pop());
  }
  const all = [...firstLeg];
  if (legs === 2) firstLeg.forEach((f) => all.push({ round: f.round + n - 1, participantA: f.participantB, participantB: f.participantA, leg: 2 }));
  return all.map((f) => ({ _id: oid(), ...f, stage, group, roundName: `${roundLabel} ${f.round}` }));
}

/** Snake seeding into groups: seeds 1..8 into 2 groups -> A: 1,4,5,8  B: 2,3,6,7 */
function splitIntoGroups(participants, groupCount) {
  const groups = Array.from({ length: groupCount }, () => []);
  participants.forEach((p, i) => {
    const lap = Math.floor(i / groupCount);
    const pos = i % groupCount;
    groups[lap % 2 === 0 ? pos : groupCount - 1 - pos].push(p);
  });
  return groups;
}

/** Spreads rounds over the tournament dates: one round per day (capped at the end date), 2 h slots */
function schedule(matches, tournament, { label }) {
  const start = new Date(tournament.startDate);
  start.setHours(0, 0, 0, 0);
  const days = Math.max(1, Math.round((new Date(tournament.endDate) - start) / DAY) + 1);
  const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
  const slot = {};
  matches.forEach((m) => {
    const dayIndex = Math.min(rounds.indexOf(m.round), days - 1);
    slot[dayIndex] = (slot[dayIndex] || 0) + 1;
    const n = slot[dayIndex] - 1;
    m.scheduledAt = new Date(start.getTime() + dayIndex * DAY + (10 + (n % 6) * 2) * 60 * 60 * 1000);
    m.venue = `${tournament.location.venue} - ${label} ${(n % 4) + 1}`;
  });
}

/* ------------------------------------------------------------------ */
/* Database steps                                                      */
/* ------------------------------------------------------------------ */

/** Approved participants in seed order (seeded first, then by registration time) */
async function approvedParticipants(tournament, session) {
  const regs = await Registration.find({ tournament: tournament._id, status: 'approved' }, 'player team seed createdAt').session(session).lean();
  regs.sort((a, b) => (a.seed ?? Infinity) - (b.seed ?? Infinity) || a.createdAt - b.createdAt);
  return regs.map((r) => r.player || r.team);
}

async function nameMap(participantModel, ids, session) {
  const Model = participantModel === 'Team' ? Team : Player;
  const docs = await Model.find({ _id: { $in: ids } }, 'name').session(session).lean();
  return new Map(docs.map((d) => [String(d._id), d.name]));
}

/** Byes: the bye match is completed at once and its player moves to the next round */
function resolveByes(matches) {
  const byId = new Map(matches.map((m) => [String(m._id), m]));
  matches.filter((m) => m.isBye).forEach((m) => {
    m.status = 'completed';
    const through = m.participantA || m.participantB;
    if (through && m.nextMatch) byId.get(String(m.nextMatch))[`participant${m.nextSlot}`] = through;
  });
}

function finish(matches, tournament, firstNumber) {
  const isTeam = tournament.participantType === 'team';
  matches.forEach((m, i) => Object.assign(m, {
    tournament: tournament._id,
    sport: tournament.sport,
    participantModel: isTeam ? 'Team' : 'Player',
    matchNumber: firstNumber + i,
    leg: m.leg || 1,
    group: m.group || null,
    status: m.status || 'scheduled',
  }));
  schedule(matches.filter((m) => !m.isBye), tournament, { label: isTeam ? 'Pitch' : 'Court' });
  return matches;
}

/** First fixtures of a tournament */
async function generateInitial(tournament, session) {
  if (tournament.fixturesGenerated) throw new ApiError(409, 'Fixtures have already been generated');
  if (!['upcoming', 'registration_open', 'ongoing'].includes(tournament.status)) throw new ApiError(400, `Cannot generate fixtures for a ${tournament.status} tournament`);

  const participants = await approvedParticipants(tournament, session);
  const participantModel = tournament.participantType === 'team' ? 'Team' : 'Player';
  const { format, settings } = tournament;
  if (participants.length < 2) throw new ApiError(400, `At least 2 approved participants are needed (currently ${participants.length})`);

  let matches;
  if (format === 'knockout') {
    matches = buildKnockout(participants, { thirdPlaceMatch: settings.thirdPlaceMatch });
    resolveByes(matches);
  } else if (format === 'group_stage') {
    const groupCount = settings.groupCount || 2;
    if (participants.length < groupCount * 2) {
      throw new ApiError(400, `${groupCount} groups need at least ${groupCount * 2} approved participants (currently ${participants.length})`);
    }
    if (participants.length < groupCount * (settings.qualifiersPerGroup || 2)) {
      throw new ApiError(400, 'Not enough participants for the number of qualifiers per group');
    }
    const groups = splitIntoGroups(participants, groupCount);
    // matchday 1 of every group is round 1, matchday 2 is round 2, ...
    matches = groups.flatMap((g, i) => buildRoundRobin(g, { stage: 'group', group: GROUP_LETTERS[i] }));
    matches.sort((a, b) => a.round - b.round || a.group.localeCompare(b.group));
    const groupOf = new Map(groups.flatMap((g, i) => g.map((p) => [String(p), GROUP_LETTERS[i]])));
    const names = await nameMap(participantModel, participants, session);
    tournament.standings = buildStandings({ participants, participantModel, results: [], settings, nameOf: (id) => names.get(String(id)) || '', groupOf: (id) => groupOf.get(String(id)) })
      .sort((a, b) => a.group.localeCompare(b.group));
  } else {
    matches = buildRoundRobin(participants, { legs: format === 'league' ? settings.legs || 1 : 1 });
    const names = await nameMap(participantModel, participants, session);
    tournament.standings = buildStandings({ participants, participantModel, results: [], settings, nameOf: (id) => names.get(String(id)) || '' });
  }

  finish(matches, tournament, 1);
  await Match.insertMany(matches, { session });

  tournament.fixturesGenerated = true;
  tournament.currentRound = Math.min(...matches.filter((m) => m.status !== 'completed').map((m) => m.round));
  if (tournament.status !== 'ongoing') tournament.status = 'ongoing';
  await tournament.save({ session });

  await stats.applyTournamentEntries(participantModel, participants, +1, session);
  await notifyParticipants(participantModel, participants, {
    type: 'match', title: 'Fixtures are out',
    message: `The schedule for ${tournament.name} is ready - check your first match.`,
    link: `/pages/tournament.html?id=${tournament._id}#fixtures`, tournament: tournament._id,
  }, session);
  return { matches, participants };
}

/** Group stage -> knockout: top N of each group, group winners seeded first */
async function generateKnockoutStage(tournament, session) {
  if (tournament.format !== 'group_stage') throw new ApiError(400, 'Only group-stage tournaments have a separate knockout stage');
  if (!tournament.fixturesGenerated) throw new ApiError(400, 'Generate the group fixtures first');
  if (await Match.exists({ tournament: tournament._id, stage: 'knockout' }).session(session)) throw new ApiError(409, 'The knockout stage already exists');
  const open = await Match.countDocuments({ tournament: tournament._id, stage: 'group', status: { $nin: ['completed', 'cancelled'] } }).session(session);
  if (open) throw new ApiError(400, `${open} group match(es) still need a result`);

  const q = tournament.settings.qualifiersPerGroup || 2;
  const byGroup = new Map();
  tournament.standings.forEach((row) => {
    if (!byGroup.has(row.group)) byGroup.set(row.group, []);
    byGroup.get(row.group).push(row);
  });
  // rank qualifiers: every group winner, then every runner-up, ... -> standard seeding keeps
  // a group's 1st and 2nd on opposite halves of the bracket
  const groups = [...byGroup.keys()].sort();
  const sortRows = (rows) => rows.sort((a, b) => b.points - a.points || b.scoreDiff - a.scoreDiff || b.scoreFor - a.scoreFor);
  groups.forEach((g) => sortRows(byGroup.get(g)));
  const qualifiers = [];
  for (let place = 0; place < q; place += 1) groups.forEach((g) => { const row = byGroup.get(g)[place]; if (row) qualifiers.push(row.participant); });

  const last = await Match.findOne({ tournament: tournament._id }).sort({ round: -1 }).session(session).lean();
  const lastNumber = await Match.findOne({ tournament: tournament._id }).sort({ matchNumber: -1 }).session(session).lean();
  const matches = buildKnockout(qualifiers, { firstRound: last.round + 1, thirdPlaceMatch: tournament.settings.thirdPlaceMatch });
  resolveByes(matches);

  // knockout dates start the day after the last group match
  const startDate = new Date(Math.max(new Date(last.scheduledAt || tournament.startDate).getTime() + DAY, Date.now()));
  finish(matches, { ...tournament.toObject(), startDate, endDate: new Date(Math.max(new Date(tournament.endDate), startDate)) }, lastNumber.matchNumber + 1);
  await Match.insertMany(matches, { session });

  tournament.currentRound = matches[0].round;
  await tournament.save({ session });
  const participantModel = tournament.participantType === 'team' ? 'Team' : 'Player';
  await notifyParticipants(participantModel, qualifiers, {
    type: 'match', title: 'Through to the knockouts',
    message: `You qualified for the knockout stage of ${tournament.name}.`,
    link: `/pages/tournament.html?id=${tournament._id}#table`, tournament: tournament._id,
  }, session);
  return { matches, participants: qualifiers };
}

/** POST /api/tournaments/:id/generate-fixtures  ->  { matches, participants } */
async function generateFixtures(tournamentId, { stage } = {}) {
  return runTransaction(async (session) => {
    const tournament = await Tournament.findById(tournamentId).session(session);
    if (!tournament) throw new ApiError(404, 'Tournament not found');
    return stage === 'knockout' ? generateKnockoutStage(tournament, session) : generateInitial(tournament, session);
  });
}

module.exports = { generateFixtures, bracketOrder, buildKnockout, buildRoundRobin, splitIntoGroups };
