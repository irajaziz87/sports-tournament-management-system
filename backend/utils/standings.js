/**
 * Builds a points table (standings) from a list of results.
 * Pure function - no database access - so it can be used by the seed script
 * and later by the result service to rebuild / verify embedded standings.
 *
 * Sort order: points desc, score difference desc, score for desc, name asc.
 */
function buildStandings({ participants, participantModel, results, settings = {}, nameOf = () => '', groupOf = () => null }) {
  const win = settings.pointsForWin ?? 3;
  const draw = settings.pointsForDraw ?? 1;
  const loss = settings.pointsForLoss ?? 0;

  // one row per participant, keyed by id string
  const table = new Map(
    participants.map((id) => [String(id), {
      participantModel,
      participant: id,
      group: groupOf(id),
      played: 0, won: 0, drawn: 0, lost: 0,
      scoreFor: 0, scoreAgainst: 0, scoreDiff: 0, points: 0,
    }])
  );

  for (const r of results) {
    if (r.resultType === 'bye' || r.resultType === 'abandoned') continue;
    const sides = [
      { row: table.get(String(r.participantA)), for: r.scoreA, against: r.scoreB },
      { row: table.get(String(r.participantB)), for: r.scoreB, against: r.scoreA },
    ];
    for (const side of sides) {
      if (!side.row) continue;
      const row = side.row;
      row.played += 1;
      row.scoreFor += side.for;
      row.scoreAgainst += side.against;
      if (r.isDraw) {
        row.drawn += 1;
        row.points += draw;
      } else if (String(r.winner) === String(row.participant)) {
        row.won += 1;
        row.points += win;
      } else {
        row.lost += 1;
        row.points += loss;
      }
    }
  }

  const rows = [...table.values()];
  rows.forEach((row) => { row.scoreDiff = row.scoreFor - row.scoreAgainst; });
  return rows.sort((a, b) =>
    b.points - a.points
    || b.scoreDiff - a.scoreDiff
    || b.scoreFor - a.scoreFor
    || nameOf(a.participant).localeCompare(nameOf(b.participant)));
}

module.exports = { buildStandings };
