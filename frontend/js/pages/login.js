/**
 * Login page - POST /api/auth/login, stores the JWT, redirects to the role's dashboard
 * (or back to the page the user originally wanted: ?next=...).
 */
import { api } from '../api.js';
import { icon } from '../icons.js';
import { saveLogin, homeFor, getSession } from '../auth.js';
import { $, $$, esc, getParam, setLoading, formValues } from '../ui.js';

const form = $('#loginForm');
const errorBox = $('#loginError');
const notice = $('#loginNotice');

$('#authPoints').innerHTML = [
  'Knockout, round-robin, league and group formats',
  'Automatic fixtures and live standings',
  'Rankings built with aggregation pipelines',
].map((text) => `<li>${icon('checkCircle')}${esc(text)}</li>`).join('');

// Already logged in? go straight to the dashboard
getSession().then((session) => {
  if (session) window.location.replace(homeFor(session.user.role));
});

if (getParam('expired')) {
  notice.textContent = 'Your session has expired. Please log in again.';
  notice.classList.remove('hidden');
} else if (getParam('loggedOut')) {
  notice.textContent = 'You have been logged out.';
  notice.classList.add('alert-success');
  notice.classList.remove('hidden');
} else if (getParam('registered')) {
  notice.textContent = 'Account created. Please log in.';
  notice.classList.add('alert-success');
  notice.classList.remove('hidden');
}

$$('[data-demo]').forEach((btn) => btn.addEventListener('click', () => {
  $('#email').value = btn.dataset.demo;
  $('#password').value = btn.dataset.pass;
  $('#loginBtn').focus();
}));

/** Only allow redirects to our own pages (no open redirect) */
function safeNext(role) {
  const next = getParam('next');
  return next && next.startsWith('/') && !next.startsWith('//') ? next : homeFor(role);
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorBox.classList.add('hidden');
  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }
  const button = $('#loginBtn');
  setLoading(button, true);
  try {
    const { token, user } = await api.post('/auth/login', formValues(form));
    saveLogin(token);
    window.location.href = safeNext(user.role);
  } catch (err) {
    errorBox.textContent = err.message;
    errorBox.classList.remove('hidden');
    setLoading(button, false);
  }
});
