/**
 * Recording a match result - the most important TRANSACTION in the project.
 *
 * In ONE transaction:
 *   1. insert the result           (results  - unique index on `match` stops double scoring)
 *   2. complete the match          (matches)
 *   3. update the points table     (tournaments.standings - $inc with arrayFilters, then $push/$sort)
 *   4. move the winner on          (next knockout match via nextMatch / nextSlot; loser to 3rd place)
 *   5. update cached stats         (players / teams - bulkWrite $inc)
 *   6. finish the tournament       (champion, status, currentRound)
 *   7. notify the participants     (notifications)
 * If any step fails, MongoDB rolls every step back - the data can never be half-updated.
 */
const { Match, Tournament, Sport, Result, Player, Team } = require('../models');
const ApiError = require('../utils/ApiError');
const { runTransaction } = require('../utils/transaction');
const { notifyParticipants } = require('./notificationService');
const stats = require('./statsService');

const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n] || 'th'}`;

function wholeNumber(value, label) {
  const n = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isInteger(n) || n < 0) {
    throw new ApiError(400, `${label} must be a whole number (0 or more)`);
  }
  return n;
}

/**
 * Validates the score against the sport's rules and works out the winner.
 * Returns the fields of the result document.
 */
function computeScore(body, sport, match) {
  const resultType = body.resultType || 'normal';
  const isKnockout = match.stage === 'knockout';
  const A = match.participantA;
  const B = match.participantB;

  if (resultType === 'walkover') {
    const w = String(body.winner || '');
    if (w !== String(A) && w !== String(B)) throw new ApiError(400, 'Choose which side wins the walkover');
    const aWon = w === String(A);
    return { resultType, scoreA: 0, scoreB: 0, winner: aWon ? A : B, loser: aWon ? B : A, isDraw: false };
  }
  if (resultType === 'abandoned') {
    if (isKnockout) throw new ApiError(400, 'A knockout match needs a winner - record a walkover instead');
    return { resultType, scoreA: 0, scoreB: 0, winner: null, loser: null, isDraw: false };
  }
  if (resultType !== 'normal') throw new ApiError(400, 'Result type must be normal, walkover or abandoned');

  const cfg = sport.scoringConfig || {};
  const out = { resultType };

  if (sport.scoringType === 'sets') {
    const toWin = cfg.setsToWin || 2;
    const label = (cfg.periodLabel || 'set').toLowerCase();
    if (!Array.isArray(body.sets) || !body.sets.length) throw new ApiError(400, `Enter the score of each ${label}`);
    if (body.sets.length > toWin * 2 - 1) throw new ApiError(400, `Best of ${toWin * 2 - 1}: too many ${label}s`);
    let wonA = 0;
    let wonB = 0;
    out.sets = body.sets.map((s, i) => {
      if (wonA === toWin || wonB === toWin) throw new ApiError(400, `The match was already decided after ${label} ${i}`);
      const a = wholeNumber(s.a, `${cfg.periodLabel || 'Set'} ${i + 1} (side A)`);
      const b = wholeNumber(s.b, `${cfg.periodLabel || 'Set'} ${i + 1} (side B)`);
      if (a === b) throw new ApiError(400, `${cfg.periodLabel || 'Set'} ${i + 1} cannot end level`);
      if (a > b) wonA += 1; else wonB += 1;
      return { setNumber: i + 1, a, b };
    });
    if (wonA !== toWin && wonB !== toWin) throw new ApiError(400, `Match not finished: one side must win ${toWin} ${label}s`);
    out.scoreA = wonA;
    out.scoreB = wonB;
  } else if (sport.scoringType === 'runs') {
    const c = body.cricket || {};
    const innings = (side, label) => {
      const i = c[side] || {};
      const runs = wholeNumber(i.runs, `${label} runs`);
      const wickets = wholeNumber(i.wickets, `${label} wickets`);
      const overs = Number(i.overs);
      if (wickets > 10) throw new ApiError(400, `${label}: wickets cannot exceed 10`);
      if (Number.isNaN(overs) || overs < 0) throw new ApiError(400, `${label}: overs must be a number`);
      if (cfg.maxOvers && overs > cfg.maxOvers) throw new ApiError(400, `${label}: at most ${cfg.maxOvers} overs`);
      if (Math.round((overs % 1) * 10) > 5) throw new ApiError(400, `${label}: an over has 6 balls (use .0 to .5)`);
      return { runs, wickets, overs };
    };
    out.cricket = { a: innings('a', 'Side A'), b: innings('b', 'Side B') };
    out.scoreA = out.cricket.a.runs;
    out.scoreB = out.cricket.b.runs;
  } else {
    // goals / points: one score per period (halves, quarters)
    const label = cfg.periodLabel || 'Period';
    if (!Array.isArray(body.periods) || !body.periods.length) throw new ApiError(400, `Enter the score of each ${label.toLowerCase()}`);
    if (cfg.periods && body.periods.length < cfg.periods) throw new ApiError(400, `Enter all ${cfg.periods} ${label.toLowerCase()}s`);
    out.periods = body.periods.map((p, i) => ({
      label: p.label || `${ordinal(i + 1)} ${label}`,
      a: wholeNumber(p.a, `${ordinal(i + 1)} ${label} (side A)`),
      b: wholeNumber(p.b, `${ordinal(i + 1)} ${label} (side B)`),
    }));
    out.scoreA = out.periods.reduce((sum, p) => sum + p.a, 0);
    out.scoreB = out.periods.reduce((sum, p) => sum + p.b, 0);
  }

  out.isDraw = out.scoreA === out.scoreB;
  if (out.isDraw) {
    if (isKnockout) throw new ApiError(400, 'Knockout matches cannot end level - record the decider (extra time / penalties) in the score, or a walkover');
    if (!cfg.allowDraw) throw new ApiError(400, `${sport.name} matches cannot end in a draw`);
    out.winner = null;
    out.loser = null;
  } else {
    const aWon = out.scoreA > out.scoreB;
    out.winner = aWon ? A : B;
    out.loser = aWon ? B : A;
  }
  return out;
}

/** Step 3: points table. $inc on the two rows (found with arrayFilters), then re-sort the array. */
async function updateStandings(tournament, result, session) {
  const s = tournament.settings;
  const inc = {};
  const side = (alias, scored, conceded, id) => {
    let outcome = 'lost';
    let points = s.pointsForLoss;
    if (result.isDraw) { outcome = 'drawn'; points = s.pointsForDraw; } else if (String(result.winner) === String(id)) { outcome = 'won'; points = s.pointsForWin; }
    Object.assign(inc, {
      [`standings.$[${alias}].played`]: 1,
      [`standings.$[${alias}].${outcome}`]: 1,
      [`standings.$[${alias}].scoreFor`]: scored,
      [`standings.$[${alias}].scoreAgainst`]: conceded,
      [`standings.$[${alias}].scoreDiff`]: scored - conceded,
      [`standings.$[${alias}].points`]: points,
    });
  };
  side('a', result.scoreA, result.scoreB, result.participantA);
  side('b', result.scoreB, result.scoreA, result.participantB);

  await Tournament.updateOne(
    { _id: tournament._id },
    { $inc: inc },
    { session, arrayFilters: [{ 'a.participant': result.participantA }, { 'b.participant': result.participantB }] }
  );
  // $push of nothing + $sort = sort the embedded array in place (group, then table order)
  await Tournament.updateOne(
    { _id: tournament._id },
    { $push: { standings: { $each: [], $sort: { group: 1, points: -1, scoreDiff: -1, scoreFor: -1 } } } },
    { session }
  );
}

/** Step 4: winner -> next match (self-reference); semi-final loser -> third-place match */
async function advanceKnockout(match, result, tournament, session) {
  if (match.nextMatch) {
    await Match.updateOne({ _id: match.nextMatch }, { $set: { [`participant${match.nextSlot}`]: result.winner } }, { session });
  }
  if (match.roundName === 'Semi-final' && tournament.settings.thirdPlaceMatch) {
    const semis = await Match.find({ tournament: tournament._id, stage: 'knockout', roundName: 'Semi-final' }, '_id').sort({ matchNumber: 1 }).session(session).lean();
    const slot = String(semis[0]._id) === String(match._id) ? 'A' : 'B';
    await Match.updateOne({ tournament: tournament._id, roundName: 'Third place' }, { $set: { [`participant${slot}`]: result.loser } }, { session });
  }
}

/**
 * Step 6: current round, champion and completion.
 *   knockout / group stage: the winner of the Final is the champion
 *   round robin / league:   when every match is done, the top of the table is the champion
 * Returns { completed, champion }.
 */
async function updateProgress(tournamentId, session, { finalWinner = null } = {}) {
  const tournament = await Tournament.findById(tournamentId).session(session);
  const remaining = await Match.find({ tournament: tournament._id, status: { $nin: ['completed', 'cancelled'] } }, 'round').session(session).lean();
  const model = tournament.participantType === 'team' ? 'Team' : 'Player';

  let champion = finalWinner;
  if (!champion && !remaining.length && ['round_robin', 'league'].includes(tournament.format) && tournament.standings.length) {
    champion = tournament.standings[0].participant; // already sorted by updateStandings
  }
  if (champion && !tournament.winner) {
    tournament.winner = champion;
    tournament.winnerModel = model;
    await stats.applyTitle(model, champion, +1, session);
  }
  if (remaining.length) tournament.currentRound = Math.min(...remaining.map((m) => m.round));
  // a knockout / group-stage tournament is only finished once its Final has a winner
  // (finishing the group matches is not the end - the knockout stage still has to be generated)
  const needsFinal = ['knockout', 'group_stage'].includes(tournament.format);
  const completed = !remaining.length && tournament.status === 'ongoing' && (!needsFinal || Boolean(tournament.winner));
  if (completed) tournament.status = 'completed';
  await tournament.save({ session });
  return { tournament, completed, champion: champion && String(tournament.winner) === String(champion) ? champion : null };
}

async function nameOf(model, id, session) {
  if (!id) return null;
  const doc = await (model === 'Team' ? Team : Player).findById(id, 'name').session(session).lean();
  return doc?.name || 'Unknown';
}

/** POST /api/matches/:id/result */
async function recordResult(matchId, body, user) {
  return runTransaction(async (session) => {
    const match = await Match.findById(matchId).session(session);
    if (!match) throw new ApiError(404, 'Match not found');
    if (match.isBye) throw new ApiError(400, 'A bye has no result');
    if (match.result || match.status === 'completed') throw new ApiError(409, 'A result has already been recorded for this match');
    if (match.status === 'cancelled') throw new ApiError(409, 'This match was cancelled');
    if (!match.participantA || !match.participantB) throw new ApiError(400, 'Both participants must be known before a result can be recorded');

    const tournament = await Tournament.findById(match.tournament).session(session);
    if (tournament.status !== 'ongoing') throw new ApiError(409, `Results can only be recorded while the tournament is ongoing (it is ${tournament.status})`);
    const sport = await Sport.findById(match.sport).session(session);

    const score = computeScore(body, sport, match);
    const [nameA, nameB] = await Promise.all([nameOf(match.participantModel, match.participantA, session), nameOf(match.participantModel, match.participantB, session)]);
    let autoNotes = `${nameA} vs ${nameB} abandoned`;
    if (score.resultType === 'walkover') autoNotes = `${String(score.winner) === String(match.participantA) ? nameA : nameB} won by walkover`;
    else if (score.isDraw) autoNotes = `${nameA} drew with ${nameB} ${score.scoreA}-${score.scoreB}`;
    else if (score.resultType === 'normal') {
      const aWon = String(score.winner) === String(match.participantA);
      autoNotes = `${aWon ? nameA : nameB} beat ${aWon ? nameB : nameA} ${Math.max(score.scoreA, score.scoreB)}-${Math.min(score.scoreA, score.scoreB)}`;
    }

    // 1. result
    const [result] = await Result.create([{
      match: match._id,
      tournament: tournament._id,
      participantModel: match.participantModel,
      participantA: match.participantA,
      participantB: match.participantB,
      ...score,
      notes: body.notes ? String(body.notes).slice(0, 300) : autoNotes,
      recordedBy: user._id,
    }], { session });

    // 2. match
    match.status = 'completed';
    match.result = result._id;
    await match.save({ session });

    // 3. standings (league / round robin / group matches)
    if (match.stage !== 'knockout' && result.resultType !== 'abandoned') await updateStandings(tournament, result, session);

    // 4. knockout bracket
    const isFinal = match.stage === 'knockout' && !match.nextMatch && match.roundName !== 'Third place';
    if (match.stage === 'knockout') await advanceKnockout(match, result, tournament, session);

    // 5. cached stats
    await stats.applyResultStats(result, +1, session);

    // 6. progress / champion
    const progress = await updateProgress(tournament._id, session, { finalWinner: isFinal ? result.winner : null });

    // 7. notifications
    const link = `/pages/tournament.html?id=${tournament._id}#fixtures`;
    await notifyParticipants(match.participantModel, [match.participantA, match.participantB], {
      type: 'result', title: 'Match result', message: `${result.notes} (${tournament.name}).`, link, tournament: tournament._id,
    }, session);
    let championName = null;
    if (progress.champion) {
      championName = await nameOf(match.participantModel, progress.champion, session);
      await notifyParticipants(match.participantModel, [progress.champion], {
        type: 'result', title: 'Champion!', message: `Congratulations, ${championName} won ${tournament.name}.`, link, tournament: tournament._id,
      }, session);
    }
    return { result, match, tournament: progress.tournament, completed: progress.completed, championName };
  });
}

module.exports = { recordResult, computeScore, updateProgress };
