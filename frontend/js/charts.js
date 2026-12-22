/**
 * Small SVG chart library (no CDN needed - works offline in the viva).
 *
 * barChart(container, {
 *   data:   [{ label: 'Football', approved: 4, pending: 1 }],
 *   series: [{ key: 'approved', label: 'Approved' }, { key: 'pending', label: 'Pending' }],
 *   format: (n) => n,         // value formatter
 * })
 *
 * Horizontal bars (long category names stay readable). 1 series = no legend;
 * 2 series = stacked with a legend. Hover shows a tooltip; "View as table"
 * shows the same numbers as a table (accessible, never colour-only).
 */
import { esc } from './ui.js';

const ROW = 34;
const BAR = 18;
const LABEL_W = 150;
const PAD_RIGHT = 44;
const AXIS_H = 24;

/** Whole-number tick step (1, 2, 5, 10, 20, 50 ...) giving at most 5 intervals */
function niceStep(max) {
  if (max <= 5) return 1;
  const raw = max / 5;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

function truncate(text, max = 20) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function barChart(container, { data, series, format = (n) => String(n), emptyText = 'No data yet' }) {
  if (!data.length) {
    container.innerHTML = `<div class="empty"><p>${esc(emptyText)}</p></div>`;
    return;
  }
  const multi = series.length > 1;
  container.innerHTML = `
    <div class="row row-between">
      ${multi ? `<div class="legend">${series.map((s, i) => `<span><i class="swatch series-${i + 1}"></i>${esc(s.label)}</span>`).join('')}</div>` : '<span></span>'}
      <button type="button" class="btn btn-ghost btn-sm chart-toggle">View as table</button>
    </div>
    <div class="chart"></div>
    <div class="table-wrap hidden">
      <table class="table"><thead><tr><th>Name</th>${series.map((s) => `<th class="num">${esc(s.label)}</th>`).join('')}${multi ? '<th class="num">Total</th>' : ''}</tr></thead>
      <tbody>${data.map((d) => `<tr><td>${esc(d.label)}</td>${series.map((s) => `<td class="num">${esc(format(d[s.key] || 0))}</td>`).join('')}${multi ? `<td class="num">${esc(format(series.reduce((t, s) => t + (d[s.key] || 0), 0)))}</td>` : ''}</tr>`).join('')}</tbody></table>
    </div>`;

  const chartEl = container.querySelector('.chart');
  const tableEl = container.querySelector('.table-wrap');
  const toggle = container.querySelector('.chart-toggle');
  toggle.addEventListener('click', () => {
    const showTable = tableEl.classList.toggle('hidden') === false;
    chartEl.classList.toggle('hidden', showTable);
    toggle.textContent = showTable ? 'View as chart' : 'View as table';
  });

  const draw = () => {
    const width = Math.max(320, chartEl.clientWidth || 600);
    const plotW = width - LABEL_W - PAD_RIGHT;
    const totals = data.map((d) => series.reduce((t, s) => t + (d[s.key] || 0), 0));
    const step = niceStep(Math.max(1, ...totals));
    const max = Math.ceil(Math.max(1, ...totals) / step) * step;
    const x = (v) => (v / max) * plotW;
    const height = data.length * ROW + AXIS_H;
    const ticks = Array.from({ length: max / step + 1 }, (_, i) => i * step);

    const grid = ticks.map((t) => `
      <line class="grid-line" x1="${LABEL_W + x(t)}" x2="${LABEL_W + x(t)}" y1="0" y2="${data.length * ROW}"/>
      <text class="tick" x="${LABEL_W + x(t)}" y="${data.length * ROW + 16}" text-anchor="middle">${esc(format(t))}</text>`).join('');

    const rows = data.map((d, i) => {
      const y = i * ROW + (ROW - BAR) / 2;
      let offset = 0;
      const segments = series.map((s, si) => {
        const v = d[s.key] || 0;
        if (!v) return '';
        const w = Math.max(2, x(v) - (multi && offset > 0 ? 2 : 0)); // 2px surface gap between stacked segments
        const sx = LABEL_W + x(offset) + (multi && offset > 0 ? 2 : 0);
        offset += v;
        const isLast = series.slice(si + 1).every((n) => !(d[n.key] > 0));
        // rounded data-end (4px) only on the outermost segment
        return isLast
          ? `<path class="bar series-${si + 1}" d="M${sx},${y} h${Math.max(0, w - 4)} a4,4 0 0 1 4,4 v${BAR - 8} a4,4 0 0 1 -4,4 h${-Math.max(0, w - 4)} z"/>`
          : `<rect class="bar series-${si + 1}" x="${sx}" y="${y}" width="${w}" height="${BAR}"/>`;
      }).join('');
      return `
        <g class="bar-row" data-index="${i}">
          <rect class="hit" x="0" y="${i * ROW}" width="${width}" height="${ROW}"/>
          <text class="cat-label" x="${LABEL_W - 10}" y="${i * ROW + ROW / 2 + 4}" text-anchor="end">${esc(truncate(d.label))}</text>
          ${segments}
          <text class="value-label" x="${LABEL_W + x(totals[i]) + 6}" y="${i * ROW + ROW / 2 + 4}">${esc(format(totals[i]))}</text>
        </g>`;
    }).join('');

    chartEl.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Bar chart">
        ${grid}
        <line class="axis-line" x1="${LABEL_W}" x2="${LABEL_W}" y1="0" y2="${data.length * ROW}"/>
        ${rows}
      </svg>
      <div class="chart-tooltip hidden"></div>`;

    const tip = chartEl.querySelector('.chart-tooltip');
    chartEl.querySelectorAll('.bar-row').forEach((rowEl) => {
      rowEl.addEventListener('mousemove', (e) => {
        const d = data[rowEl.dataset.index];
        chartEl.querySelectorAll('.bar-row').forEach((r) => r.classList.toggle('row-hover', r === rowEl));
        tip.innerHTML = `<strong>${esc(d.label)}</strong>${series.map((s, si) => `<div><span class="swatch series-${si + 1}"></span>${esc(s.label)}: <b>${esc(format(d[s.key] || 0))}</b></div>`).join('')}`;
        tip.classList.remove('hidden');
        const box = chartEl.getBoundingClientRect();
        const left = Math.min(e.clientX - box.left + 14, box.width - tip.offsetWidth - 4);
        tip.style.left = `${Math.max(0, left)}px`;
        tip.style.top = `${e.clientY - box.top + 14}px`;
      });
      rowEl.addEventListener('mouseleave', () => {
        tip.classList.add('hidden');
        rowEl.classList.remove('row-hover');
      });
    });
  };

  draw();
  if ('ResizeObserver' in window) {
    let lastWidth = chartEl.clientWidth;
    new ResizeObserver(() => {
      if (Math.abs(chartEl.clientWidth - lastWidth) > 8 && !chartEl.classList.contains('hidden')) {
        lastWidth = chartEl.clientWidth;
        draw();
      }
    }).observe(chartEl);
  }
}
