/**
 * Reports - GET /api/reports/:type   (admin)
 *   type:    players | teams | tournaments | registrations | results
 *   filters: tournament, sport
 *   ?format=csv downloads a CSV file, otherwise data = array of flat rows (one object per line)
 */
const { Player, Team, Tournament, Registration, Result } = require('../models');
const ApiError = require('../utils/ApiError');
const { toObjectId } = require('../utils/query');

const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const pct = (wins, played) => (played ? Math.round((wins / played) * 1000) / 10 : 0);

/** Ids of the players or teams entered (approved) in one tournament */
async function entrants(tournamentId, field) {
  return Registration.distinct(field, { tournament: tournamentId, status: 'approved' });
}

/** Tournament ids for a sport filter */
async function tournamentIds({ tournament, sport }) {
  if (tournament) return [tournament];
  if (sport) return Tournament.distinct('_id', { sport });
  return null;
}

const REPORTS = {
  async players({ tournament, sport }) {
    const filter = {};
    if (sport) filter.sport = sport;
    if (tournament) filter._id = { $in: await entrants(tournament, 'player') };
    const players = await Player.find(filter).populate('sport', 'name').sort({ name: 1 }).lean();
    return players.map((p) => ({
      name: p.name, email: p.email, phone: p.phone || '', age: p.age, gender: p.gender, city: p.city,
      sport: p.sport?.name || '', status: p.status, account: p.user ? 'yes' : 'no',
      played: p.stats.matchesPlayed, wins: p.stats.wins, losses: p.stats.losses, draws: p.stats.draws,
      winPct: pct(p.stats.wins, p.stats.matchesPlayed), tournaments: p.stats.tournamentsPlayed, titles: p.stats.tournamentsWon,
    }));
  },

  async teams({ tournament, sport }) {
    const filter = {};
    if (sport) filter.sport = sport;
    if (tournament) filter._id = { $in: await entrants(tournament, 'team') };
    const teams = await Team.find(filter).populate('sport', 'name').populate('captain', 'name').sort({ name: 1 }).lean();
    return teams.map((t) => ({
      name: t.name, sport: t.sport?.name || '', captain: t.captain?.name || '', coach: t.coach?.name || '',
      squad: t.members.length, status: t.status,
      played: t.stats.matchesPlayed, wins: t.stats.wins, losses: t.stats.losses, draws: t.stats.draws,
      winPct: pct(t.stats.wins, t.stats.matchesPlayed), titles: t.stats.tournamentsWon,
    }));
  },

  async tournaments({ tournament, sport }) {
    const match = {};
    if (tournament) match._id = tournament;
    if (sport) match.sport = sport;
    // one pipeline: tournament + sport name + registration counts ($lookup with a $group sub-pipeline)
    const rows = await Tournament.aggregate([
      { $match: match },
      { $lookup: { from: 'sports', localField: 'sport', foreignField: '_id', as: 's', pipeline: [{ $project: { name: 1 } }] } },
      {
        $lookup: {
          from: 'registrations', localField: '_id', foreignField: 'tournament', as: 'regs',
          pipeline: [{ $group: { _id: '$status', n: { $sum: 1 } } }],
        },
      },
      { $lookup: { from: 'matches', localField: '_id', foreignField: 'tournament', as: 'm', pipeline: [{ $match: { isBye: { $ne: true } } }, { $group: { _id: '$status', n: { $sum: 1 } } }] } },
      { $sort: { startDate: -1 } },
    ]);
    const winners = await Tournament.find({ _id: { $in: rows.map((r) => r._id) }, winner: { $ne: null } }, 'winner winnerModel').populate('winner', 'name').lean();
    const champion = new Map(winners.map((w) => [String(w._id), w.winner?.name]));
    const count = (list, status) => list.find((x) => x._id === status)?.n || 0;
    return rows.map((t) => ({
      name: t.name, sport: t.s[0]?.name || '', format: t.format, participantType: t.participantType, status: t.status,
      city: t.location?.city, venue: t.location?.venue,
      registrationDeadline: day(t.registrationDeadline), startDate: day(t.startDate), endDate: day(t.endDate),
      maxParticipants: t.maxParticipants, approved: count(t.regs, 'approved'), pending: count(t.regs, 'pending'),
      entryFee: t.entryFee, matches: t.m.reduce((s, x) => s + x.n, 0), completedMatches: count(t.m, 'completed'),
      champion: champion.get(String(t._id)) || '',
    }));
  },

  async registrations(filters) {
    const filter = {};
    const ids = await tournamentIds(filters);
    if (ids) filter.tournament = { $in: ids };
    const regs = await Registration.find(filter)
      .populate({ path: 'tournament', select: 'name sport', populate: { path: 'sport', select: 'name' } })
      .populate('player', 'name email').populate('team', 'name').populate('reviewedBy', 'name')
      .sort({ createdAt: -1 }).lean();
    return regs.map((r) => ({
      tournament: r.tournament?.name || '', sport: r.tournament?.sport?.name || '',
      participant: (r.player || r.team)?.name || '', type: r.participantType, email: r.player?.email || '',
      status: r.status, paymentStatus: r.paymentStatus, seed: r.seed ?? '',
      registeredOn: day(r.createdAt), reviewedBy: r.reviewedBy?.name || '', reviewedOn: day(r.reviewedAt), remarks: r.remarks || '',
    }));
  },

  async results(filters) {
    const filter = {};
    const ids = await tournamentIds(filters);
    if (ids) filter.tournament = { $in: ids };
    const results = await Result.find(filter)
      .populate('tournament', 'name').populate('match', 'round roundName group scheduledAt matchNumber')
      .populate('participantA', 'name').populate('participantB', 'name').populate('winner', 'name')
      .sort({ createdAt: -1 }).lean();
    return results.map((r) => ({
      tournament: r.tournament?.name || '', round: r.match?.roundName || r.match?.round || '', group: r.match?.group || '',
      date: day(r.match?.scheduledAt || r.createdAt), sideA: r.participantA?.name || '', sideB: r.participantB?.name || '',
      score: `${r.scoreA}-${r.scoreB}`,
      detail: r.sets ? r.sets.map((s) => `${s.a}-${s.b}`).join(', ')
        : r.periods ? r.periods.map((p) => `${p.a}-${p.b}`).join(', ')
          : r.cricket ? `${r.cricket.a.runs}/${r.cricket.a.wickets} (${r.cricket.a.overs}) v ${r.cricket.b.runs}/${r.cricket.b.wickets} (${r.cricket.b.overs})` : '',
      winner: r.isDraw ? 'Draw' : r.winner?.name || '', resultType: r.resultType, notes: r.notes || '',
    }));
  },
};

/** One CSV cell: quoted when needed; formula-looking text is prefixed so Excel does not run it */
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text))) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(rows) {
  if (!rows.length) return '';
  const keys = Object.keys(rows[0]);
  return [keys.join(','), ...rows.map((row) => keys.map((k) => csvCell(row[k])).join(','))].join('\r\n');
}

async function getReport(req, res) {
  const build = REPORTS[req.params.type];
  if (!build) throw new ApiError(404, `Unknown report "${req.params.type}". Use: ${Object.keys(REPORTS).join(', ')}`);
  const filters = {
    tournament: req.query.tournament ? toObjectId(req.query.tournament, 'tournament') : null,
    sport: req.query.sport ? toObjectId(req.query.sport, 'sport') : null,
  };
  const rows = await build(filters);

  if (req.query.format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.type}-report-${day(new Date())}.csv"`);
    return res.send(`\uFEFF${toCsv(rows)}`); // BOM so Excel reads UTF-8 correctly
  }
  res.json({ success: true, data: rows, total: rows.length });
}

module.exports = { getReport };
