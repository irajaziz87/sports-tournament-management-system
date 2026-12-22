/**
 * Admin > Sports: list (cards), create, edit, delete, upload image.
 * API: GET/POST /api/sports, PATCH/DELETE /api/sports/:id, PATCH /api/sports/:id/image
 */
import { api } from '../api.js';
import { icon } from '../icons.js';
import { initPage } from '../layout.js';
import { createList, findRow } from '../list.js';
import {
  $, esc, emptyHtml, capitalize, options, formModal, fillForm, nest, confirmDialog, runAction, toast,
  DEFAULT_SPORT_IMAGE, badge,
} from '../ui.js';

await initPage({ roles: ['admin'], active: 'sports', title: 'Sports' });

const grid = $('#sportGrid');

const list = createList({
  endpoint: '/sports',
  container: grid,
  paginationEl: $('#pagination'),
  filtersEl: $('#filters'),
  sort: 'name',
  limit: 12,
  render(rows) {
    if (!rows.length) {
      grid.innerHTML = emptyHtml('No sports found', 'Try a different search or add a new sport.', 'ball');
      return;
    }
    grid.innerHTML = `<div class="grid grid-cards">${rows.map(sportCard).join('')}</div>`;
  },
});
list.load();

function scoringSummary(s) {
  const c = s.scoringConfig || {};
  if (s.scoringType === 'sets') return `Best of ${(c.setsToWin || 2) * 2 - 1} ${(c.periodLabel || 'set').toLowerCase()}s${c.pointsPerSet ? ` to ${c.pointsPerSet}` : ''}`;
  if (s.scoringType === 'runs') return `${c.maxOvers || 20} overs per innings`;
  return `${c.periods || 1} × ${(c.periodLabel || 'period').toLowerCase()}${c.allowDraw ? ' · draws allowed' : ''}`;
}

function sportCard(s) {
  return `
    <article class="card sport-card">
      <img src="${esc(s.image || DEFAULT_SPORT_IMAGE)}" data-fallback="${DEFAULT_SPORT_IMAGE}" alt="" loading="lazy">
      <div class="sport-card-body">
        <div class="row row-between"><h3>${esc(s.name)}</h3>${badge(s.status)}</div>
        <p>${esc(s.description || 'No description')}</p>
        <div class="row row-wrap small">
          <span class="badge plain">${esc(capitalize(s.sportType))}</span>
          <span class="badge plain">${esc(s.category)}</span>
          <span class="muted">${esc(scoringSummary(s))}</span>
        </div>
        <div class="small muted">${s.playerCount ?? 0} players · ${s.tournamentCount ?? 0} tournaments${s.sportType === 'team' ? ` · squad ${s.teamSize?.min}–${s.teamSize?.max}` : ''}</div>
      </div>
      <div class="sport-card-footer">
        <button class="btn btn-secondary btn-sm" data-edit="${s._id}">${icon('edit')}Edit</button>
        <button class="btn btn-ghost btn-sm" data-delete="${s._id}">${icon('trash')}Delete</button>
      </div>
    </article>`;
}

const FIELDS = `
  <div class="form-grid">
    <div class="field"><label for="f-name" class="required">Name</label><input class="input" id="f-name" name="name" required maxlength="40"></div>
    <div class="field"><label for="f-category" class="required">Category</label><select class="select" id="f-category" name="category" required>${options(['Racket', 'Field', 'Court', 'Bat & Ball'].map((v) => ({ value: v, label: v })), '', 'Select')}</select></div>
    <div class="field span-2"><label for="f-desc">Description</label><textarea class="textarea" id="f-desc" name="description" maxlength="500"></textarea></div>
    <div class="field"><label for="f-type" class="required">Played as</label><select class="select" id="f-type" name="sportType" required>${options([{ value: 'individual', label: 'Individual (players register)' }, { value: 'team', label: 'Team (teams register)' }], 'individual')}</select></div>
    <div class="field"><label for="f-scoring" class="required">Scoring</label><select class="select" id="f-scoring" name="scoringType" required>${options([{ value: 'sets', label: 'Sets (badminton, tennis…)' }, { value: 'goals', label: 'Goals (football…)' }, { value: 'runs', label: 'Runs (cricket)' }, { value: 'points', label: 'Points (basketball…)' }], 'sets')}</select></div>

    <div class="field" data-scoring="sets"><label for="f-setsToWin">Sets to win</label><input class="input" type="number" id="f-setsToWin" name="scoringConfig.setsToWin" min="1" max="5" value="2"></div>
    <div class="field" data-scoring="sets"><label for="f-pps">Points per set</label><input class="input" type="number" id="f-pps" name="scoringConfig.pointsPerSet" min="1" max="100"></div>
    <div class="field" data-scoring="runs"><label for="f-overs">Max overs</label><input class="input" type="number" id="f-overs" name="scoringConfig.maxOvers" min="1" max="50" value="20"></div>
    <div class="field" data-scoring="goals points"><label for="f-periods">Number of periods</label><input class="input" type="number" id="f-periods" name="scoringConfig.periods" min="1" max="8" value="2"></div>
    <div class="field" data-scoring="sets goals points"><label for="f-plabel">Period label</label><input class="input" id="f-plabel" name="scoringConfig.periodLabel" placeholder="Set, Half, Quarter…" maxlength="20"></div>
    <div class="field" data-scoring="goals runs points"><span class="small bold muted">Draws</span><label class="check"><input type="checkbox" name="scoringConfig.allowDraw"> A match can end in a draw</label></div>

    <div class="field" data-team><label for="f-min">Minimum squad</label><input class="input" type="number" id="f-min" name="teamSize.min" min="1" value="1"></div>
    <div class="field" data-team><label for="f-max">Maximum squad</label><input class="input" type="number" id="f-max" name="teamSize.max" min="1" value="1"></div>

    <div class="field"><label for="f-status">Status</label><select class="select" id="f-status" name="status">${options(['active', 'inactive'], 'active')}</select></div>
    <div class="field"><label for="f-image">Image</label><input class="input" type="file" id="f-image" name="image" accept="image/png,image/jpeg,image/webp"></div>
  </div>`;

/** Show only the config fields that apply to the chosen scoring type / sport type */
function syncFields(form) {
  const scoring = form.elements.scoringType.value;
  const isTeam = form.elements.sportType.value === 'team';
  form.querySelectorAll('[data-scoring]').forEach((el) => {
    const show = el.dataset.scoring.split(' ').includes(scoring);
    el.classList.toggle('hidden', !show);
    el.querySelectorAll('input').forEach((i) => { i.disabled = !show; });
  });
  form.querySelectorAll('[data-team]').forEach((el) => {
    el.classList.toggle('hidden', !isTeam);
    el.querySelectorAll('input').forEach((i) => { i.disabled = !isTeam; });
  });
}

function openSportForm(sport) {
  formModal({
    title: sport ? `Edit ${sport.name}` : 'Add sport',
    size: 'lg',
    fields: FIELDS,
    submitText: sport ? 'Save changes' : 'Create sport',
    onOpen(form) {
      if (sport) fillForm(form, sport);
      form.elements.scoringType.addEventListener('change', () => syncFields(form));
      form.elements.sportType.addEventListener('change', () => syncFields(form));
      syncFields(form);
    },
    async onSubmit(values, form) {
      const body = nest(values);
      if (body.sportType === 'individual') body.teamSize = { min: 1, max: 1 };
      const res = sport ? await api.patch(`/sports/${sport._id}`, body) : await api.post('/sports', body);
      const file = form.elements.image.files[0];
      if (file) await api.upload(`/sports/${res.data._id}/image`, file);
      toast(sport ? 'Sport updated' : 'Sport created');
      list.load();
    },
  });
}

$('#addSportBtn').addEventListener('click', () => openSportForm(null));

grid.addEventListener('click', async (e) => {
  const editBtn = e.target.closest('[data-edit]');
  const delBtn = e.target.closest('[data-delete]');
  if (editBtn) openSportForm(findRow(list, editBtn.dataset.edit));
  if (delBtn) {
    const sport = findRow(list, delBtn.dataset.delete);
    const ok = await confirmDialog({
      title: 'Delete sport?',
      message: `Delete <strong>${esc(sport.name)}</strong>? This is refused while players, teams or tournaments still use it.`,
      confirmText: 'Delete',
      danger: true,
    });
    if (ok && await runAction(delBtn, () => api.del(`/sports/${sport._id}`), 'Sport deleted')) list.load();
  }
});
