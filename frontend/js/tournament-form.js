/**
 * Create / edit tournament modal (admin). Used by the tournaments list and the details page.
 * Format-specific settings (legs, groups, third-place match) are shown only when relevant.
 */
import { api } from './api.js';
import { getSports } from './components.js';
import { formModal, fillForm, nest, options, toast, $$ } from './ui.js';

const FIELDS = (sports) => `
  <div class="form-grid">
    <div class="field span-2"><label for="tf-name" class="required">Tournament name</label><input class="input" id="tf-name" name="name" required maxlength="100"></div>
    <div class="field"><label for="tf-sport" class="required">Sport</label><select class="select" id="tf-sport" name="sport" required>${options(sports.map((s) => ({ value: s._id, label: `${s.name} (${s.sportType})` })), '', 'Select')}</select></div>
    <div class="field"><label for="tf-format" class="required">Format</label><select class="select" id="tf-format" name="format" required>${options([
      { value: 'knockout', label: 'Knockout (single elimination)' },
      { value: 'round_robin', label: 'Round robin (everyone plays everyone)' },
      { value: 'league', label: 'League (home & away option)' },
      { value: 'group_stage', label: 'Group stage + knockout' },
    ], 'knockout')}</select></div>
    <div class="field span-2"><label for="tf-desc">Description</label><textarea class="textarea" id="tf-desc" name="description" maxlength="1000"></textarea></div>
    <div class="field"><label for="tf-venue" class="required">Venue</label><input class="input" id="tf-venue" name="location.venue" required maxlength="100"></div>
    <div class="field"><label for="tf-city" class="required">City</label><input class="input" id="tf-city" name="location.city" required maxlength="50"></div>
    <div class="field"><label for="tf-deadline" class="required">Registration deadline</label><input class="input" type="date" id="tf-deadline" name="registrationDeadline" required></div>
    <div class="field"><label for="tf-max" class="required">Max participants</label><input class="input" type="number" id="tf-max" name="maxParticipants" min="2" max="64" required value="8"></div>
    <div class="field"><label for="tf-start" class="required">Start date</label><input class="input" type="date" id="tf-start" name="startDate" required></div>
    <div class="field"><label for="tf-end" class="required">End date</label><input class="input" type="date" id="tf-end" name="endDate" required></div>
    <div class="field"><label for="tf-fee">Entry fee (Rs)</label><input class="input" type="number" id="tf-fee" name="entryFee" min="0" value="0"></div>
    <div class="field"><label for="tf-status">Status</label><select class="select" id="tf-status" name="status">${options(['upcoming', 'registration_open', 'ongoing', 'completed', 'cancelled'], 'upcoming')}</select></div>

    <div class="field" data-formats="round_robin league group_stage"><label for="tf-win">Points for a win</label><input class="input" type="number" id="tf-win" name="settings.pointsForWin" min="0" value="3"></div>
    <div class="field" data-formats="round_robin league group_stage"><label for="tf-draw">Points for a draw</label><input class="input" type="number" id="tf-draw" name="settings.pointsForDraw" min="0" value="1"></div>
    <div class="field" data-formats="league"><label for="tf-legs">Legs</label><select class="select" id="tf-legs" name="settings.legs">${options([{ value: 1, label: 'Single (play each once)' }, { value: 2, label: 'Double (home & away)' }], 2)}</select></div>
    <div class="field" data-formats="group_stage"><label for="tf-groups">Number of groups</label><input class="input" type="number" id="tf-groups" name="settings.groupCount" min="1" max="8" value="2"></div>
    <div class="field" data-formats="group_stage"><label for="tf-q">Qualifiers per group</label><input class="input" type="number" id="tf-q" name="settings.qualifiersPerGroup" min="1" max="4" value="2"></div>
    <div class="field" data-formats="knockout group_stage"><span class="small bold muted">Extras</span><label class="check"><input type="checkbox" name="settings.thirdPlaceMatch"> Play a third-place match</label></div>

    <div class="field span-2"><label for="tf-banner">Banner image</label><input class="input" type="file" id="tf-banner" name="image" accept="image/png,image/jpeg,image/webp"></div>
  </div>`;

function syncFormat(form) {
  const format = form.elements.format.value;
  $$('[data-formats]', form).forEach((el) => {
    const show = el.dataset.formats.split(' ').includes(format);
    el.classList.toggle('hidden', !show);
    el.querySelectorAll('input, select').forEach((i) => { i.disabled = !show; });
  });
}

/** Cross-field date rule (same rule as the Mongoose validator): deadline <= start <= end */
function checkDates(v) {
  if (v.endDate < v.startDate) throw Object.assign(new Error('End date must be on or after the start date'), { details: [{ field: 'endDate', message: 'Must be on or after the start date' }] });
  if (v.registrationDeadline > v.startDate) throw Object.assign(new Error('Registration deadline must be on or before the start date'), { details: [{ field: 'registrationDeadline', message: 'Must be on or before the start date' }] });
}

export async function openTournamentForm(tournament, onSaved) {
  let sports = [];
  try {
    sports = await getSports();
  } catch (err) {
    toast(err.isMissingEndpoint ? 'Creating tournaments needs the sports API (backend Stage 5).' : err.message, 'error');
    return;
  }
  formModal({
    title: tournament ? `Edit ${tournament.name}` : 'New tournament',
    size: 'lg',
    fields: FIELDS(sports.filter((s) => s.status !== 'inactive' || s._id === tournament?.sport?._id)),
    submitText: tournament ? 'Save changes' : 'Create tournament',
    onOpen(form) {
      if (tournament) {
        fillForm(form, tournament);
        // sport and format decide participants and fixtures - locked once fixtures exist
        if (tournament.fixturesGenerated) { form.elements.sport.disabled = true; form.elements.format.disabled = true; }
      }
      form.elements.format.addEventListener('change', () => syncFormat(form));
      syncFormat(form);
    },
    async onSubmit(values, form) {
      checkDates(values);
      const body = nest(values);
      ['registrationDeadline', 'startDate', 'endDate'].forEach((k) => { if (body[k]) body[k] = new Date(`${body[k]}T00:00:00`).toISOString(); });
      if (body.endDate) body.endDate = new Date(new Date(body.endDate).getTime() + 86399000).toISOString(); // end of that day
      if (body.registrationDeadline) body.registrationDeadline = new Date(new Date(body.registrationDeadline).getTime() + 86399000).toISOString();
      if (body.settings?.legs) body.settings.legs = Number(body.settings.legs);
      const res = tournament ? await api.patch(`/tournaments/${tournament._id}`, body) : await api.post('/tournaments', body);
      const file = form.elements.image.files[0];
      if (file) await api.upload(`/tournaments/${res.data._id}/image`, file);
      toast(tournament ? 'Tournament updated' : 'Tournament created');
      onSaved?.(res.data);
    },
  });
}
