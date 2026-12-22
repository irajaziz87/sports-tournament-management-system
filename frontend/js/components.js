/**
 * Domain components reused by several pages:
 * tournament cards, fixture rows, score text, result & schedule forms, sport list cache.
 */
import { api } from './api.js';
import { icon } from './icons.js';
import {
  esc, badge, entity, fmtDate, fmtDateTime, fmtMoney, FORMAT_LABELS, DEFAULT_BANNER,
  formModal, options, toInputDate, $, $$, toast,
} from './ui.js';

/* ------------------------------------------------------------------ */
/* Cached lookups                                                      */
/* ------------------------------------------------------------------ */
let sportsPromise = null;
/** All sports (cached for the page) - used to fill filter dropdowns */
export function getSports() {
  if (!sportsPromise) {
    sportsPromise = api.get('/sports', { limit: 100, sort: 'name' }).then((r) => r.data).catch((err) => {
      sportsPromise = null;
      throw err;
    });
  }
  return sportsPromise;
}

/** Fills a <select> with sports; silently leaves only the placeholder if the API is not ready */
export async function fillSportSelect(select, { placeholder = 'All sports', selected = '' } = {}) {
  try {
    const sports = await getSports();
    select.innerHTML = options(sports.map((s) => ({ value: s._id, label: s.name })), selected, placeholder);
  } catch {
    select.innerHTML = options([], '', placeholder);
  }
  return select;
}

/* ------------------------------------------------------------------ */
/* Tournament card                                                     */
/* ------------------------------------------------------------------ */
export function tournamentCard(t, { action = '' } = {}) {
  const filled = t.approvedCount ?? 0;
  const pct = t.maxParticipants ? Math.round((filled / t.maxParticipants) * 100) : 0;
  return `
    <article class="card t-card">
      <div class="t-card-banner">
        <img src="${esc(t.banner || DEFAULT_BANNER)}" data-fallback="${DEFAULT_BANNER}" alt="" loading="lazy">
        ${badge(t.status)}
      </div>
      <div class="t-card-body">
        <a class="t-card-title" href="/pages/tournament.html?id=${t._id}">${esc(t.name)}</a>
        <div class="t-card-meta">
          <span>${icon('ball')}${esc(t.sport?.name || '—')} · ${esc(FORMAT_LABELS[t.format] || t.format)}</span>
          <span>${icon('calendar')}${fmtDate(t.startDate)} – ${fmtDate(t.endDate)}</span>
          <span>${icon('pin')}${esc(t.location?.city || '')}${t.location?.venue ? ` · ${esc(t.location.venue)}` : ''}</span>
        </div>
      </div>
      <div class="t-card-footer">
        <div class="capacity">
          <span>${filled} / ${t.maxParticipants} participants · ${fmtMoney(t.entryFee)}</span>
          <div class="progress"><div class="progress-bar" data-width="${pct}"></div></div>
        </div>
        ${action || `<a class="btn btn-secondary btn-sm" href="/pages/tournament.html?id=${t._id}">View</a>`}
      </div>
    </article>`;
}

/* ------------------------------------------------------------------ */
/* Scores                                                              */
/* ------------------------------------------------------------------ */
/** "21-15, 21-12" / "HT 2-0" / "180/5 (20) v 175/8 (20)" */
export function scoreDetail(result) {
  if (!result) return '';
  if (result.resultType === 'walkover') return 'Walkover';
  if (result.resultType === 'bye') return 'Bye';
  if (result.resultType === 'abandoned') return 'Abandoned';
  if (result.sets?.length) return result.sets.map((s) => `${s.a}-${s.b}`).join(', ');
  if (result.cricket) {
    const inn = (x) => (x ? `${x.runs}/${x.wickets} (${x.overs})` : '—');
    return `${inn(result.cricket.a)} v ${inn(result.cricket.b)}`;
  }
  if (result.periods?.length) return result.periods.map((p) => `${p.a}-${p.b}`).join(' · ');
  return result.notes || '';
}

const sideOf = (match, which) => match[`participant${which}`];
const idOf = (x) => (x && typeof x === 'object' ? x._id : x);

/**
 * One fixture row. opts.showTournament adds the tournament name,
 * opts.admin adds "Record result" / "Edit" buttons (data-action attributes).
 */
export function fixtureHtml(match, { showTournament = false, admin = false } = {}) {
  const r = match.result && typeof match.result === 'object' ? match.result : null;
  const kind = match.participantModel || 'Player';
  const winnerId = r?.winner ? String(idOf(r.winner)) : null;
  const side = (which, right) => {
    const p = sideOf(match, which);
    const classes = ['side', right && 'right', !p && 'tbd', winnerId && p && String(p._id) === winnerId && 'winner'].filter(Boolean).join(' ');
    return `<div class="${classes}">${entity(p, { kind, size: 'sm' })}</div>`;
  };
  const center = r
    ? `<div class="score">${r.scoreA} – ${r.scoreB}</div><div class="detail">${esc(scoreDetail(r))}</div>`
    : `<div class="vs">VS</div><div class="detail">${esc(fmtDateTime(match.scheduledAt))}</div>`;
  const canScore = admin && match.status !== 'completed' && match.participantA && match.participantB;
  const adminButtons = admin ? `
      <div class="actions">
        ${canScore ? `<button class="btn btn-primary btn-sm" data-action="result" data-id="${match._id}">Record result</button>` : ''}
        ${match.status !== 'completed' ? `<button class="btn btn-ghost btn-sm btn-icon" data-action="schedule" data-id="${match._id}" title="Edit schedule" aria-label="Edit schedule">${icon('edit')}</button>` : ''}
      </div>` : '';
  return `
    <div class="fixture">
      ${showTournament && match.tournament ? `<div class="fixture-tournament"><a href="/pages/tournament.html?id=${idOf(match.tournament)}">${esc(match.tournament.name || 'Tournament')}</a> · ${esc(match.roundName || `Round ${match.round}`)}</div>` : ''}
      ${side('A', false)}
      <div class="fixture-score">${center}</div>
      ${side('B', true)}
      <div class="fixture-meta">
        ${badge(match.status)}
        <span>${esc(match.venue || '')}</span>
        ${adminButtons}
      </div>
    </div>`;
}

/** Groups matches by round name and renders fixture rows */
export function fixturesByRound(matches, opts) {
  const groups = new Map();
  matches.forEach((m) => {
    const key = `${m.group ? `Group ${m.group} · ` : ''}${m.roundName || `Round ${m.round}`}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  });
  return [...groups.entries()].map(([name, list]) => `<h4 class="round-title">${esc(name)}</h4>${list.map((m) => fixtureHtml(m, opts)).join('')}`).join('');
}

/* ------------------------------------------------------------------ */
/* Knockout bracket                                                    */
/* ------------------------------------------------------------------ */
export function bracketHtml(matches) {
  const rounds = new Map();
  matches.filter((m) => m.stage === 'knockout' || !m.stage).forEach((m) => {
    if (!rounds.has(m.round)) rounds.set(m.round, { name: m.roundName || `Round ${m.round}`, list: [] });
    rounds.get(m.round).list.push(m);
  });
  const slot = (m, which) => {
    const p = sideOf(m, which);
    const r = m.result && typeof m.result === 'object' ? m.result : null;
    const won = r?.winner && p && String(idOf(r.winner)) === String(p._id);
    const score = r ? (which === 'A' ? r.scoreA : r.scoreB) : '';
    return `<div class="bracket-slot${won ? ' winner' : ''}${!p ? ' tbd' : ''}"><span class="truncate">${esc(p?.name || (m.isBye ? 'Bye' : 'TBD'))}</span><span class="score">${score}</span></div>`;
  };
  return `<div class="bracket">${[...rounds.entries()].sort((a, b) => a[0] - b[0]).map(([, round]) => `
    <div class="bracket-round">
      <h4>${esc(round.name)}</h4>
      <div class="bracket-matches">${round.list.sort((a, b) => a.matchNumber - b.matchNumber).map((m) => `<div class="bracket-match">${slot(m, 'A')}${slot(m, 'B')}</div>`).join('')}</div>
    </div>`).join('')}</div>`;
}

/* ------------------------------------------------------------------ */
/* Standings table                                                     */
/* ------------------------------------------------------------------ */
export function standingsHtml(standings, { kind = 'Player', highlight = null } = {}) {
  const groups = new Map();
  standings.forEach((s) => {
    const g = s.group || '';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(s);
  });
  return [...groups.entries()].map(([group, rows]) => `
    ${group ? `<h4 class="round-title">Group ${esc(group)}</h4>` : ''}
    <div class="table-wrap"><table class="table">
      <thead><tr><th>#</th><th>${kind === 'Team' ? 'Team' : 'Player'}</th><th class="num">P</th><th class="num">W</th><th class="num">D</th><th class="num">L</th><th class="num">For</th><th class="num">Against</th><th class="num">Diff</th><th class="num">Pts</th></tr></thead>
      <tbody>${rows.map((s, i) => {
        const p = s.participant && typeof s.participant === 'object' ? s.participant : { name: 'Unknown' };
        const mine = highlight && String(p._id) === String(highlight);
        return `<tr class="${mine ? 'highlight' : ''}">
          <td><span class="pos${i === 0 && s.played ? ' top' : ''}">${i + 1}</span></td>
          <td>${entity(p, { kind, size: 'sm' })}</td>
          <td class="num">${s.played}</td><td class="num">${s.won}</td><td class="num">${s.drawn}</td><td class="num">${s.lost}</td>
          <td class="num">${s.scoreFor}</td><td class="num">${s.scoreAgainst}</td><td class="num">${s.scoreDiff > 0 ? '+' : ''}${s.scoreDiff}</td>
          <td class="num bold">${s.points}</td></tr>`;
      }).join('')}</tbody>
    </table></div>`).join('');
}

/* ------------------------------------------------------------------ */
/* Result form (sport-specific)                                        */
/* ------------------------------------------------------------------ */
const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n] || 'th'}`;

function scoreRows(match) {
  const sport = match.sport || {};
  const cfg = sport.scoringConfig || {};
  const nameA = esc(match.participantA?.name || 'Side A');
  const nameB = esc(match.participantB?.name || 'Side B');
  const header = `<span class="head"></span><span class="head truncate">${nameA}</span><span class="head truncate">${nameB}</span>`;

  if (sport.scoringType === 'runs') {
    const row = (label, field, extra = '') => `<span class="label">${label}</span>
      <input class="input" type="number" min="0" ${extra} name="cricket.a.${field}" required>
      <input class="input" type="number" min="0" ${extra} name="cricket.b.${field}" required>`;
    return `<div class="score-grid">${header}${row('Runs', 'runs')}${row('Wickets', 'wickets', 'max="10"')}${row('Overs', 'overs', `step="0.1" max="${cfg.maxOvers || 50}"`)}</div>`;
  }
  if (sport.scoringType === 'sets') {
    const maxSets = (cfg.setsToWin || 2) * 2 - 1;
    const rows = Array.from({ length: maxSets }, (_, i) => `<span class="label">${esc(cfg.periodLabel || 'Set')} ${i + 1}</span>
      <input class="input" type="number" min="0" name="set.${i}.a" ${i < (cfg.setsToWin || 2) ? 'required' : ''}>
      <input class="input" type="number" min="0" name="set.${i}.b" ${i < (cfg.setsToWin || 2) ? 'required' : ''}>`).join('');
    return `<p class="small muted">Best of ${maxSets} · first to ${cfg.setsToWin || 2} ${esc((cfg.periodLabel || 'set').toLowerCase())}s${cfg.pointsPerSet ? `, ${cfg.pointsPerSet} points each` : ''}. Leave unplayed ${esc((cfg.periodLabel || 'set').toLowerCase())}s empty.</p>
      <div class="score-grid mt-1">${header}${rows}</div>`;
  }
  const periods = cfg.periods || 1;
  const label = cfg.periodLabel || 'Period';
  const rows = Array.from({ length: periods }, (_, i) => `<span class="label">${ordinal(i + 1)} ${esc(label)}</span>
    <input class="input" type="number" min="0" name="period.${i}.a" required>
    <input class="input" type="number" min="0" name="period.${i}.b" required>`).join('');
  return `<p class="small muted">${sport.scoringType === 'goals' ? 'Goals' : 'Points'} per ${esc(label.toLowerCase())}.${cfg.allowDraw ? ' A draw is allowed.' : ''}</p>
    <div class="score-grid mt-1">${header}${rows}</div>`;
}

/** Converts the flat form values into the API body for POST /matches/:id/result */
function resultBody(values, match) {
  const body = { resultType: values.resultType || 'normal', notes: values.notes };
  if (body.resultType === 'walkover') {
    body.winner = values.winner;
    return body;
  }
  if (body.resultType === 'abandoned') return body;
  const type = match.sport?.scoringType;
  if (type === 'runs') {
    body.cricket = {
      a: { runs: values['cricket.a.runs'], wickets: values['cricket.a.wickets'], overs: values['cricket.a.overs'] },
      b: { runs: values['cricket.b.runs'], wickets: values['cricket.b.wickets'], overs: values['cricket.b.overs'] },
    };
  } else if (type === 'sets') {
    body.sets = [];
    for (let i = 0; i < 9; i += 1) {
      const a = values[`set.${i}.a`];
      const b = values[`set.${i}.b`];
      if (a === undefined && b === undefined) continue; // unplayed set left empty
      body.sets.push({ setNumber: body.sets.length + 1, a: a ?? 0, b: b ?? 0 });
    }
  } else {
    const label = match.sport?.scoringConfig?.periodLabel || 'Period';
    body.periods = [];
    for (let i = 0; values[`period.${i}.a`] !== undefined; i += 1) {
      body.periods.push({ label: `${ordinal(i + 1)} ${label}`, a: values[`period.${i}.a`], b: values[`period.${i}.b`] ?? 0 });
    }
  }
  return body;
}

/** Opens the "Record result" modal. onSaved() is called after a successful save. */
export function openResultModal(match, onSaved) {
  const fields = `
    <div class="stack">
      <div class="field">
        <label for="resultType">Result type</label>
        <select class="select" id="resultType" name="resultType">
          ${options([{ value: 'normal', label: 'Normal (match played)' }, { value: 'walkover', label: 'Walkover (one side did not show)' }, { value: 'abandoned', label: 'Abandoned (no result)' }], 'normal')}
        </select>
      </div>
      <div data-section="scores">${scoreRows(match)}</div>
      <div class="field hidden" data-section="walkover">
        <label for="winner">Winner</label>
        <select class="select" id="winner" name="winner">
          ${options([{ value: match.participantA?._id, label: match.participantA?.name }, { value: match.participantB?._id, label: match.participantB?.name }])}
        </select>
      </div>
      <div class="field">
        <label for="notes">Notes <span class="muted">(optional)</span></label>
        <input class="input" id="notes" name="notes" maxlength="300" placeholder="e.g. Won by 24 runs">
      </div>
      <div class="alert">${icon('database')}<span>Saving runs one MongoDB <strong>transaction</strong>: result, match status, standings / next knockout round, player &amp; team stats and notifications are updated together.</span></div>
    </div>`;

  formModal({
    title: `Result · ${match.participantA?.name || 'TBD'} vs ${match.participantB?.name || 'TBD'}`,
    fields,
    submitText: 'Save result',
    onOpen(form) {
      const type = $('[name=resultType]', form);
      type.addEventListener('change', () => {
        const normal = type.value === 'normal';
        $('[data-section=scores]', form).classList.toggle('hidden', !normal);
        $('[data-section=walkover]', form).classList.toggle('hidden', type.value !== 'walkover');
        $$('[data-section=scores] input', form).forEach((input) => { input.disabled = !normal; });
      });
    },
    async onSubmit(values) {
      const res = await api.post(`/matches/${match._id}/result`, resultBody(values, match));
      toast(res.message || 'Result saved');
      onSaved?.(res.data);
    },
  });
}

/** Opens the "Edit schedule" modal for a match */
export function openScheduleModal(match, onSaved) {
  formModal({
    title: 'Edit match schedule',
    fields: `
      <div class="form-grid">
        <div class="field span-2"><label for="scheduledAt">Date &amp; time</label><input class="input" type="datetime-local" id="scheduledAt" name="scheduledAt" value="${toInputDate(match.scheduledAt, true)}"></div>
        <div class="field"><label for="venue">Venue</label><input class="input" id="venue" name="venue" maxlength="100" value="${esc(match.venue || '')}"></div>
        <div class="field"><label for="status">Status</label><select class="select" id="status" name="status">${options(['scheduled', 'live', 'postponed', 'cancelled'], match.status)}</select></div>
      </div>`,
    async onSubmit(values) {
      if (values.scheduledAt) values.scheduledAt = new Date(values.scheduledAt).toISOString();
      const res = await api.patch(`/matches/${match._id}`, values);
      toast(res.message || 'Match updated');
      onSaved?.(res.data);
    },
  });
}

/** Wires data-action buttons rendered by fixtureHtml(). getMatch(id) returns the match object. */
export function bindFixtureActions(container, getMatch, reload) {
  container.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const match = getMatch(btn.dataset.id);
    if (!match) return;
    if (btn.dataset.action === 'result') openResultModal(match, reload);
    if (btn.dataset.action === 'schedule') openScheduleModal(match, reload);
  });
}
