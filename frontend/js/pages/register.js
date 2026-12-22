/**
 * Register page - POST /api/auth/register.
 * Players also create their player profile (the backend does user + player in one transaction).
 */
import { api } from '../api.js';
import { saveLogin, homeFor } from '../auth.js';
import { $, $$, options, setLoading, formValues, clearFieldErrors, showFieldErrors } from '../ui.js';
import { getSports } from '../components.js';

const form = $('#registerForm');
const roleInput = $('#role');
const playerFields = $('#playerFields');
const errorBox = $('#registerError');

$('#gender').innerHTML = options(['Male', 'Female', 'Other'], '', 'Select gender');

/** Player-only fields are disabled for viewers so they are not validated or sent */
function setRole(role) {
  roleInput.value = role;
  $$('[data-role]').forEach((btn) => {
    const on = btn.dataset.role === role;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-checked', String(on));
  });
  playerFields.classList.toggle('hidden', role !== 'player');
  $$('input, select', playerFields).forEach((el) => { el.disabled = role !== 'player'; });
}
$$('[data-role]').forEach((btn) => btn.addEventListener('click', () => setRole(btn.dataset.role)));
setRole('player');

// Sports come from MongoDB (GET /api/sports, backend Stage 5)
getSports()
  .then((sports) => {
    const active = sports.filter((s) => s.status !== 'inactive');
    $('#sport').innerHTML = options(active.map((s) => ({ value: s._id, label: `${s.name} (${s.sportType})` })), '', 'Select a sport');
  })
  .catch(() => {
    $('#sport').innerHTML = options([], '', 'Sports list unavailable');
    const hint = $('#sportHint');
    hint.textContent = 'The sports list (GET /api/sports) is built in backend Stage 5. Until then, register as a Viewer.';
    hint.classList.remove('hidden');
  });

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorBox.classList.add('hidden');
  clearFieldErrors(form);
  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }
  const button = $('#registerBtn');
  setLoading(button, true);
  try {
    const { token, user } = await api.post('/auth/register', formValues(form));
    saveLogin(token);
    window.location.href = homeFor(user.role);
  } catch (err) {
    errorBox.textContent = err.message;
    errorBox.classList.remove('hidden');
    showFieldErrors(form, err.details);
    setLoading(button, false);
  }
});
