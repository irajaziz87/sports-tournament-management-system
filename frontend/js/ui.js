/**
 * UI helpers shared by every page:
 * escaping, formatting, badges, toasts, modals, confirm dialogs, loaders,
 * empty / "coming in Stage N" states, tables, pagination and form utilities.
 */
import { icon } from './icons.js';
import { stageFor } from './api.js';

export const DEFAULT_AVATAR = '/assets/images/avatars/default.svg';
export const DEFAULT_TEAM_LOGO = '/assets/images/teams/default.svg';
export const DEFAULT_SPORT_IMAGE = '/assets/images/sports/default.svg';
export const DEFAULT_BANNER = '/assets/images/banners/default.svg';

/* ------------------------------------------------------------------ */
/* Escaping & small helpers                                            */
/* ------------------------------------------------------------------ */

/** Escape text before putting it into innerHTML (prevents XSS) */
export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const getParam = (name) => new URLSearchParams(window.location.search).get(name);

export function debounce(fn, wait = 350) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

/** Images that fail to load fall back to their data-fallback picture */
document.addEventListener('error', (event) => {
  const img = event.target;
  if (img.tagName === 'IMG' && img.dataset.fallback && img.src !== new URL(img.dataset.fallback, location.origin).href) {
    img.src = img.dataset.fallback;
  }
}, true);

/** Elements rendered with data-width="45" get width 45% (keeps style attributes out of the HTML) */
export function applyWidths(root = document) {
  $$('[data-width]', root).forEach((el) => { el.style.width = `${Math.max(0, Math.min(100, Number(el.dataset.width)))}%`; });
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */
const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

export const fmtDate = (d) => (d ? dateFmt.format(new Date(d)) : '—');
export const fmtDateTime = (d) => (d ? dateTimeFmt.format(new Date(d)) : '—');
export const fmtTime = (d) => (d ? timeFmt.format(new Date(d)) : '');
export const fmtNumber = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
export const fmtMoney = (n) => (!n ? 'Free' : `Rs ${Number(n).toLocaleString('en-US')}`);
export const fmtPct = (n) => (n == null ? '—' : `${Math.round(n * 10) / 10}%`);
export const capitalize = (s) => String(s || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function fmtRelative(d) {
  if (!d) return '';
  const diff = (Date.now() - new Date(d).getTime()) / 1000;
  const abs = Math.abs(diff);
  const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, secs] of units) {
    if (abs >= secs) return rtf.format(-Math.round(diff / secs), unit);
  }
  return 'just now';
}

/** <input type="date"> / datetime-local value from a date */
export function toInputDate(d, withTime = false) {
  if (!d) return '';
  const date = new Date(d);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString();
  return withTime ? local.slice(0, 16) : local.slice(0, 10);
}

export const FORMAT_LABELS = { knockout: 'Knockout', round_robin: 'Round Robin', league: 'League', group_stage: 'Group Stage' };

/* ------------------------------------------------------------------ */
/* Badges (status colour + text label, never colour alone)             */
/* ------------------------------------------------------------------ */
const BADGE_TONES = {
  // tournaments
  upcoming: 'violet', registration_open: 'info', ongoing: 'warning', completed: 'success', cancelled: 'danger',
  // registrations
  pending: 'warning', approved: 'success', rejected: 'danger', withdrawn: '',
  // payments
  paid: 'success', unpaid: 'warning', waived: 'info',
  // matches
  scheduled: 'info', live: 'danger', postponed: 'warning',
  // general
  active: 'success', inactive: '', suspended: 'danger',
  admin: 'violet', player: 'info', viewer: '',
};

export function badge(status, label) {
  const tone = BADGE_TONES[status];
  return `<span class="badge${tone ? ` badge-${tone}` : ''}">${esc(label || capitalize(status))}</span>`;
}

/* ------------------------------------------------------------------ */
/* Entities (avatar + name)                                            */
/* ------------------------------------------------------------------ */
export function avatar(src, { size = '', square = false, fallback = DEFAULT_AVATAR, alt = '' } = {}) {
  const cls = ['avatar', size && `avatar-${size}`, square && 'square'].filter(Boolean).join(' ');
  return `<img class="${cls}" src="${esc(src || fallback)}" data-fallback="${esc(fallback)}" alt="${esc(alt)}" loading="lazy">`;
}

/** Player or team with picture. kind: 'Player' | 'Team' */
export function entity(item, { kind = 'Player', sub = '', href = '', size = 'sm' } = {}) {
  if (!item) return `<span class="entity"><span class="entity-name muted">TBD</span></span>`;
  const isTeam = kind === 'Team';
  const pic = avatar(isTeam ? item.logo : item.profilePicture, { size, square: isTeam, fallback: isTeam ? DEFAULT_TEAM_LOGO : DEFAULT_AVATAR });
  const tag = href ? 'a' : 'span';
  return `<${tag} class="entity"${href ? ` href="${esc(href)}"` : ''}>${pic}<span class="grow"><span class="entity-name truncate">${esc(item.name)}</span>${sub ? `<span class="entity-sub truncate">${sub}</span>` : ''}</span></${tag}>`;
}

/* ------------------------------------------------------------------ */
/* Loading / empty / error states                                      */
/* ------------------------------------------------------------------ */
export const loaderHtml = () => '<div class="loader"><div class="spinner" role="status" aria-label="Loading"></div></div>';

export function emptyHtml(title, text = '', iconName = 'info') {
  return `<div class="empty">${icon(iconName)}<h4>${esc(title)}</h4>${text ? `<p>${text}</p>` : ''}</div>`;
}

/** Error box. A missing backend route shows which stage will build it. */
export function errorHtml(err) {
  if (err?.isMissingEndpoint) {
    const stage = stageFor(err.path || '');
    return `<div class="empty pending-api">${icon('tool')}<h4>Coming soon</h4><p>This section uses <code>${esc(err.path)}</code>, which is built in backend <strong>Stage ${stage ?? '?'}</strong>. It will fill with live MongoDB data automatically once that stage is done.</p></div>`;
  }
  return `<div class="empty">${icon('alert')}<h4>Could not load data</h4><p>${esc(err?.message || 'Unknown error')}</p></div>`;
}

/**
 * Loads a section: shows a spinner, runs `loader()`, and renders an
 * error / "coming soon" state if it throws. Returns the loader's result or null.
 */
export async function loadInto(container, loader) {
  if (!container) return null;
  container.innerHTML = loaderHtml();
  try {
    return await loader();
  } catch (err) {
    container.innerHTML = errorHtml(err);
    if (!err.isMissingEndpoint) console.error(err);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */
export function toast(message, type = 'success') {
  let root = $('.toast-root');
  if (!root) {
    root = document.createElement('div');
    root.className = 'toast-root';
    root.setAttribute('aria-live', 'polite');
    document.body.appendChild(root);
  }
  const iconName = { success: 'checkCircle', error: 'alert', info: 'info' }[type] || 'info';
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `${icon(iconName)}<span>${esc(message)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 220);
  }, type === 'error' ? 5000 : 3200);
}

export const toastError = (err) => toast(err?.message || 'Something went wrong', 'error');

/* ------------------------------------------------------------------ */
/* Modals                                                              */
/* ------------------------------------------------------------------ */
/**
 * openModal({ title, body, size: 'sm'|'lg', footer })
 * Returns { el, body, close }. Closes on Esc, backdrop click or [data-close] buttons.
 */
export function openModal({ title, body = '', size = '', footer = '' }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal ${size ? `modal-${size}` : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-header"><h3>${esc(title)}</h3><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-footer">${footer}</div>` : ''}
    </div>`;
  document.body.appendChild(backdrop);

  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
  }
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  backdrop.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });

  const firstInput = backdrop.querySelector('input:not([type=hidden]), select, textarea');
  if (firstInput) setTimeout(() => firstInput.focus(), 50);
  return { el: backdrop, body: backdrop.querySelector('.modal-body'), close };
}

/**
 * Modal containing a <form>. `onSubmit(values, form)` may throw an ApiError:
 * its message is shown inside the modal and the modal stays open.
 */
export function formModal({ title, fields, submitText = 'Save', size = '', onSubmit, onOpen }) {
  const modal = openModal({
    title,
    size,
    body: `<form class="modal-form" novalidate><div class="alert alert-danger hidden" data-form-error></div>${fields}</form>`,
    footer: `<button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-primary" data-submit>${esc(submitText)}</button>`,
  });
  const form = $('form', modal.el);
  const submitBtn = $('[data-submit]', modal.el);
  const errorBox = $('[data-form-error]', modal.el);

  async function submit() {
    clearFieldErrors(form);
    errorBox.classList.add('hidden');
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    setLoading(submitBtn, true);
    try {
      await onSubmit(formValues(form), form, modal);
      modal.close();
    } catch (err) {
      errorBox.innerHTML = errorText(err);
      errorBox.classList.remove('hidden');
      showFieldErrors(form, err.details);
      setLoading(submitBtn, false);
    }
  }
  submitBtn.addEventListener('click', submit);
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  if (onOpen) onOpen(form, modal);
  return modal;
}

function errorText(err) {
  if (err?.isMissingEndpoint) return `${icon('tool')}<span>Saving needs <code>${esc(err.path)}</code> (backend Stage ${stageFor(err.path) ?? '?'}). Not built yet.</span>`;
  return `${icon('alert')}<span>${esc(err?.message || 'Something went wrong')}</span>`;
}

/** Promise<boolean> confirmation dialog */
export function confirmDialog({ title = 'Are you sure?', message = '', confirmText = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    const modal = openModal({
      title,
      size: 'sm',
      body: `<p>${message}</p>`,
      footer: `<button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(confirmText)}</button>`,
    });
    $('[data-ok]', modal.el).addEventListener('click', () => { answered = true; modal.close(); resolve(true); });
    const observer = new MutationObserver(() => {
      if (!document.body.contains(modal.el)) { observer.disconnect(); if (!answered) resolve(false); }
    });
    observer.observe(document.body, { childList: true });
  });
}

/** Runs an API action from a button with loading state + toast */
export async function runAction(button, action, successMessage) {
  setLoading(button, true);
  try {
    const result = await action();
    if (successMessage) toast(result?.message || successMessage);
    return result;
  } catch (err) {
    if (err?.isMissingEndpoint) toast(`Needs ${err.path} - backend Stage ${stageFor(err.path) ?? '?'} (not built yet)`, 'info');
    else toastError(err);
    return undefined;
  } finally {
    setLoading(button, false);
  }
}

/* ------------------------------------------------------------------ */
/* Forms                                                               */
/* ------------------------------------------------------------------ */
export function setLoading(button, loading) {
  if (!button) return;
  button.classList.toggle('loading', loading);
  button.disabled = loading;
}

/** Reads a form into an object. type=number -> Number, checkbox -> boolean, empty -> omitted */
export function formValues(form) {
  const values = {};
  $$('input, select, textarea', form).forEach((el) => {
    if (!el.name || el.disabled || el.type === 'file') return;
    if (el.type === 'checkbox') { values[el.name] = el.checked; return; }
    if (el.type === 'radio') { if (el.checked) values[el.name] = el.value; return; }
    const v = el.value.trim();
    if (v === '') return;
    values[el.name] = el.type === 'number' ? Number(v) : v;
  });
  return values;
}

/** Puts values into a form; supports dotted names like "coach.name" */
export function fillForm(form, data) {
  $$('input, select, textarea', form).forEach((el) => {
    if (!el.name || el.type === 'file') return;
    const value = el.name.split('.').reduce((obj, key) => (obj == null ? undefined : obj[key]), data);
    if (value === undefined || value === null) return;
    if (el.type === 'checkbox') el.checked = Boolean(value);
    else if (el.type === 'date') el.value = toInputDate(value);
    else if (el.type === 'datetime-local') el.value = toInputDate(value, true);
    else el.value = typeof value === 'object' && value._id ? value._id : value;
  });
}

/** Converts { "coach.name": "x" } into { coach: { name: "x" } } */
export function nest(values) {
  const out = {};
  Object.entries(values).forEach(([key, value]) => {
    const parts = key.split('.');
    let target = out;
    parts.slice(0, -1).forEach((p) => { target[p] = target[p] || {}; target = target[p]; });
    target[parts[parts.length - 1]] = value;
  });
  return out;
}

export function clearFieldErrors(form) {
  $$('.invalid', form).forEach((el) => el.classList.remove('invalid'));
  $$('.error-text', form).forEach((el) => el.remove());
}

/** Highlights fields from the API's `details: [{ field, message }]` */
export function showFieldErrors(form, details) {
  if (!Array.isArray(details)) return;
  details.forEach(({ field, message }) => {
    const input = form.querySelector(`[name="${CSS.escape(field)}"]`);
    if (!input) return;
    input.classList.add('invalid');
    const note = document.createElement('span');
    note.className = 'error-text';
    note.textContent = message;
    input.closest('.field')?.appendChild(note);
  });
}

/** <option> list. items: [{ value, label }] or strings */
export function options(items, selected, placeholder) {
  const opts = placeholder !== undefined ? [`<option value="">${esc(placeholder)}</option>`] : [];
  items.forEach((item) => {
    const value = typeof item === 'object' ? item.value : item;
    const label = typeof item === 'object' ? item.label : capitalize(item);
    opts.push(`<option value="${esc(value)}"${String(value) === String(selected ?? '') ? ' selected' : ''}>${esc(label)}</option>`);
  });
  return opts.join('');
}

/* ------------------------------------------------------------------ */
/* Tables & pagination                                                 */
/* ------------------------------------------------------------------ */
/**
 * renderTable(container, { columns, rows, sort, onSort, emptyTitle, emptyText })
 * column: { label, render(row) -> html, sortKey, num, className }
 */
export function renderTable(container, { columns, rows, sort, onSort, emptyTitle = 'Nothing here yet', emptyText = '' }) {
  if (!rows.length) {
    container.innerHTML = emptyHtml(emptyTitle, emptyText, 'search');
    return;
  }
  const sortField = sort ? sort.replace(/^-/, '') : null;
  const head = columns.map((c, i) => {
    const classes = [c.num && 'num', c.sortKey && 'sortable', c.sortKey && c.sortKey === sortField && (sort.startsWith('-') ? 'sorted-desc' : 'sorted-asc')].filter(Boolean).join(' ');
    return `<th class="${classes}" data-col="${i}">${esc(c.label)}</th>`;
  }).join('');
  const body = rows.map((row) => `<tr>${columns.map((c) => `<td class="${[c.num && 'num', c.className].filter(Boolean).join(' ')}">${c.render(row)}</td>`).join('')}</tr>`).join('');
  container.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  applyWidths(container);

  if (onSort) {
    $$('th.sortable', container).forEach((th) => th.addEventListener('click', () => {
      const key = columns[th.dataset.col].sortKey;
      onSort(sortField === key && !sort.startsWith('-') ? `-${key}` : key);
    }));
  }
}

/** Pagination bar under a table. pagination = { page, limit, total, pages } */
export function renderPagination(container, pagination, onPage) {
  if (!container) return;
  if (!pagination || pagination.total === 0) { container.innerHTML = ''; container.classList.add('hidden'); return; }
  container.classList.remove('hidden');
  const { page, limit, total, pages } = pagination;
  const from = (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);
  const nums = [];
  for (let p = Math.max(1, page - 2); p <= Math.min(pages, page + 2); p += 1) nums.push(p);
  container.innerHTML = `
    <span>Showing ${from}–${to} of ${total}</span>
    <div class="pagination-buttons">
      <button class="page-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="Previous page">${icon('chevronLeft')}</button>
      ${nums.map((p) => `<button class="page-btn${p === page ? ' active' : ''}" data-page="${p}">${p}</button>`).join('')}
      <button class="page-btn" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''} aria-label="Next page">${icon('chevronRight')}</button>
    </div>`;
  $$('[data-page]', container).forEach((btn) => btn.addEventListener('click', () => onPage(Number(btn.dataset.page))));
}

/** Simple tab bar: buttons with data-tab="x" switch panels with data-panel="x" */
export function initTabs(root, onChange) {
  const tabs = $$('[data-tab]', root);
  function activate(name) {
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    $$('[data-panel]', root).forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== name));
    if (onChange) onChange(name);
  }
  tabs.forEach((t) => t.addEventListener('click', () => activate(t.dataset.tab)));
  return activate;
}
