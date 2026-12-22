/**
 * My profile (all roles): account details, player profile + stats, change password.
 * API: GET/PATCH /api/auth/me, PATCH /api/auth/password, PATCH /api/players/:id/image
 */
import { api } from '../api.js';
import { icon } from '../icons.js';
import { initPage } from '../layout.js';
import { saveLogin } from '../auth.js';
import { $, esc, avatar, badge, fmtDate, fmtPct, setLoading, toast, toastError, formValues } from '../ui.js';

const { user } = await initPage({ roles: ['admin', 'player', 'viewer'], active: 'profile', title: 'My Profile' });
const player = user.player && typeof user.player === 'object' ? user.player : null;

function renderHead() {
  $('#profileHead').innerHTML = `
    <div class="profile-head">
      <div class="photo-upload">
        ${avatar(player?.profilePicture || user.avatar, { size: 'xl' })}
        ${player ? `<label for="photoInput" title="Change photo">${icon('camera')}<span class="sr-only">Change photo</span></label><input type="file" id="photoInput" class="hidden" accept="image/png,image/jpeg,image/webp">` : ''}
      </div>
      <div class="grow">
        <h2>${esc(user.name)}</h2>
        <p class="muted">${esc(user.email)}</p>
        <div class="row row-wrap mt-1">${badge(user.role)}${player ? `<span class="badge plain">${esc(player.sport?.name || '')} player</span><span class="badge plain">${esc(player.city)}</span>` : ''}</div>
      </div>
      <div class="small muted">Member since ${fmtDate(user.createdAt)}${user.lastLogin ? `<br>Last login ${fmtDate(user.lastLogin)}` : ''}</div>
    </div>`;

  $('#photoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { toast('Image must be 2 MB or smaller', 'error'); return; }
    try {
      await api.upload(`/players/${player._id}/image`, file);
      toast('Photo updated');
      window.location.reload();
    } catch (err) {
      toast(err.isMissingEndpoint ? 'Photo upload needs the players API (backend Stage 5).' : err.message, 'error');
    }
  });
}

function renderStats() {
  if (!player) return;
  const s = player.stats || {};
  const winPct = s.matchesPlayed ? (s.wins / s.matchesPlayed) * 100 : null;
  const tiles = [
    ['Matches played', s.matchesPlayed ?? 0, 'swords', ''],
    ['Wins', s.wins ?? 0, 'checkCircle', 'green'],
    ['Win rate', fmtPct(winPct), 'chart', 'violet'],
    ['Titles', s.tournamentsWon ?? 0, 'trophy', 'amber'],
  ];
  const box = $('#playerStats');
  box.innerHTML = tiles.map(([label, value, ic, tone]) => `<div class="stat"><div class="stat-icon ${tone}">${icon(ic)}</div><div><div class="stat-value">${esc(value)}</div><div class="stat-label">${esc(label)}</div></div></div>`).join('');
  box.classList.remove('hidden');
}

renderHead();
renderStats();

// Details form
const detailsForm = $('#detailsForm');
detailsForm.elements.name.value = user.name;
detailsForm.elements.email.value = user.email;
if (player) {
  $('#playerContact').classList.remove('hidden');
  detailsForm.elements.phone.value = player.phone || '';
  detailsForm.elements.city.value = player.city || '';
}
detailsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!detailsForm.checkValidity()) { detailsForm.reportValidity(); return; }
  const btn = $('#saveDetailsBtn');
  setLoading(btn, true);
  try {
    await api.patch('/auth/me', formValues(detailsForm));
    toast('Profile updated');
    setTimeout(() => window.location.reload(), 600);
  } catch (err) {
    toastError(err);
  } finally {
    setLoading(btn, false);
  }
});

// Password form
const pwForm = $('#passwordForm');
const pwError = $('#passwordError');
pwForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  pwError.classList.add('hidden');
  if (!pwForm.checkValidity()) { pwForm.reportValidity(); return; }
  const { currentPassword, newPassword, confirmPassword } = formValues(pwForm);
  if (newPassword !== confirmPassword) {
    pwError.textContent = 'The new passwords do not match.';
    pwError.classList.remove('hidden');
    return;
  }
  const btn = $('#savePasswordBtn');
  setLoading(btn, true);
  try {
    const res = await api.patch('/auth/password', { currentPassword, newPassword });
    if (res.token) saveLogin(res.token);
    pwForm.reset();
    toast('Password changed');
  } catch (err) {
    pwError.textContent = err.message;
    pwError.classList.remove('hidden');
  } finally {
    setLoading(btn, false);
  }
});
