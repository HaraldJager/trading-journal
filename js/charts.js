// Graphiques SVG légers, sans dépendance (fonctionnent hors ligne)
export const C = {
  good: '#0aac23', bad: '#eb6263', blue: '#338ced', accent: '#e0841a', orange: '#e0841a',
  grid: '#1d1d21', axis: '#33333a', text: '#5c5c63', surface: '#111113',
};
const NS = 'http://www.w3.org/2000/svg';
const H = 172, M = { l: 46, r: 6, t: 10, b: 24 };

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

function niceTicks(min, max, count = 3) {
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => span / s <= count) || 10 * mag;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
  return { lo, hi, ticks };
}

function frame(container, yMin, yMax, fmtY, labels) {
  container.innerHTML = '';
  const W = Math.max(container.clientWidth, 280);
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, role: 'img' }, container);
  const { lo, hi, ticks } = niceTicks(yMin, yMax);
  const iw = W - M.l - M.r, ih = H - M.t - M.b;
  const y = (v) => M.t + ih - ((v - lo) / (hi - lo)) * ih;
  for (const t of ticks) {
    el('line', { x1: M.l, x2: W - M.r, y1: y(t), y2: y(t), stroke: t === 0 ? C.axis : C.grid, 'stroke-width': 1, 'shape-rendering': 'crispEdges' }, svg);
    el('text', { x: 0, y: y(t) + 3.5, 'text-anchor': 'start', fill: C.text, 'font-size': 10 }, svg).textContent = fmtY(t);
  }
  // Étiquettes de l'axe X : 4 maximum pour éviter les chevauchements
  const n = labels.length;
  const xAt = (i) => M.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  return { svg, W, iw, ih, y, lo, hi, xAt, n };
}

function xLabels(f, labels, xAt) {
  const n = labels.length;
  const idx = n <= 4 ? labels.map((_, i) => i) : [0, Math.round((n - 1) / 3), Math.round((2 * (n - 1)) / 3), n - 1];
  idx.forEach((i, k) => {
    const anchor = n === 1 ? 'middle' : k === 0 ? 'start' : k === idx.length - 1 ? 'end' : 'middle';
    el('text', { x: xAt(i), y: H - 8, 'text-anchor': anchor, fill: C.text, 'font-size': 10 }, f.svg).textContent = labels[i];
  });
}

// ---------- Infobulle ----------
let tip;
function showTip(html, evt) {
  if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; document.body.appendChild(tip); }
  tip.innerHTML = html;
  tip.style.display = 'block';
  const x = Math.min(evt.clientX + 12, window.innerWidth - tip.offsetWidth - 8);
  const y = Math.max(evt.clientY - tip.offsetHeight - 12, 8);
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}
export function hideTip() { if (tip) tip.style.display = 'none'; }
document.addEventListener('scroll', hideTip, true);

function hoverLayer(f, onIndex, onLeave) {
  const r = el('rect', { x: M.l, y: M.t, width: f.iw, height: f.ih, fill: 'transparent' }, f.svg);
  const move = (evt) => {
    const box = f.svg.getBoundingClientRect();
    const px = ((evt.clientX - box.left) / box.width) * f.W;
    let best = 0, bd = Infinity;
    for (let i = 0; i < f.n; i++) { const d = Math.abs(f.xAt(i) - px); if (d < bd) { bd = d; best = i; } }
    onIndex(best, evt);
  };
  r.addEventListener('pointermove', move);
  r.addEventListener('pointerdown', move);
  r.addEventListener('pointerleave', () => { hideTip(); onLeave && onLeave(); });
}

// ---------- Courbe (avec zone optionnelle) ----------
export function lineChart(container, { labels, series, fmtY, area = false, yMin, yMax, tipFmt }) {
  if (!labels.length) return empty(container);
  const all = series.flatMap((s) => s.values.filter((v) => v !== null));
  const f = frame(container, yMin ?? Math.min(...all, area ? 0 : Infinity), yMax ?? Math.max(...all, area ? 0 : -Infinity), fmtY, labels);
  for (const s of series) {
    const pts = s.values.map((v, i) => (v === null ? null : [f.xAt(i), f.y(v)]));
    const valid = pts.filter(Boolean);
    if (area && valid.length) {
      const base = f.y(Math.max(f.lo, Math.min(0, f.hi)));
      el('path', { class: 'anim-fade', d: `M${valid[0][0]},${base} ` + valid.map((p) => `L${p[0]},${p[1]}`).join(' ') + ` L${valid[valid.length - 1][0]},${base} Z`, fill: s.color, 'fill-opacity': 0.14 }, f.svg);
    }
    const len = Math.round(valid.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - valid[i - 1][0], p[1] - valid[i - 1][1]) : 0), 0)) + 1;
    el('path', { class: 'anim-line', style: `--len:${len}`, d: valid.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' '), fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'miter', 'stroke-linecap': 'square' }, f.svg);
    if (valid.length <= 12) valid.forEach((p) => el('rect', { class: 'anim-fade', x: p[0] - 4, y: p[1] - 4, width: 8, height: 8, fill: s.color, stroke: C.surface, 'stroke-width': 2 }, f.svg));
  }
  xLabels(f, labels, f.xAt);
  const cross = el('line', { y1: M.t, y2: M.t + f.ih, stroke: C.axis, 'stroke-width': 1, visibility: 'hidden' }, f.svg);
  hoverLayer(f, (i, evt) => {
    cross.setAttribute('x1', f.xAt(i)); cross.setAttribute('x2', f.xAt(i)); cross.setAttribute('visibility', 'visible');
    const rows = series.map((s) => `<div><i style="background:${s.color}"></i>${s.name ? s.name + ' : ' : ''}<b>${s.values[i] === null ? '—' : (tipFmt || fmtY)(s.values[i])}</b></div>`).join('');
    showTip(`<div class="tip-t">${labels[i]}</div>${rows}`, evt);
  }, () => cross.setAttribute('visibility', 'hidden'));
}

// ---------- Barres vertes / rouges ----------
export function barChart(container, { labels, values, fmtY, tipFmt, subs }) {
  if (!labels.length) return empty(container);
  container.innerHTML = '';
  const n = labels.length;
  const f = frame(container, Math.min(0, ...values), Math.max(0, ...values), fmtY, labels);
  const slot = f.iw / n;
  const bw = Math.max(2, Math.min(22, slot - 2));
  f.xAt = (i) => M.l + slot * (i + 0.5);
  const zero = f.y(0);
  values.forEach((v, i) => {
    const top = f.y(Math.max(v, 0)), bot = f.y(Math.min(v, 0));
    const h = Math.max(bot - top, v === 0 ? 0 : 1.5);
    const x = f.xAt(i) - bw / 2;
    const r = Math.min(2, bw / 2, h);
    // Coin arrondi côté valeur, ancré à la ligne zéro
    const d = v >= 0
      ? `M${x},${zero} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${zero} Z`
      : `M${x},${zero} V${bot - r} Q${x},${bot} ${x + r},${bot} H${x + bw - r} Q${x + bw},${bot} ${x + bw},${bot - r} V${zero} Z`;
    el('path', { d, fill: v >= 0 ? C.good : C.bad, class: 'anim-bar', style: `transform-origin: center ${v >= 0 ? 'bottom' : 'top'}; animation-delay: ${Math.min(i * 30, 400)}ms` }, f.svg);
  });
  xLabels(f, labels, f.xAt);
  hoverLayer(f, (i, evt) => {
    showTip(`<div class="tip-t">${labels[i]}</div><div><i style="background:${values[i] >= 0 ? C.good : C.bad}"></i><b>${(tipFmt || fmtY)(values[i])}</b></div>${subs ? `<div class="tip-s">${subs[i]}</div>` : ''}`, evt);
  });
}

// ---------- Histogramme des rendements ----------
export function histogram(container, { values, fmtX }) {
  if (values.length < 2) return empty(container, 'Il faut au moins 2 semaines');
  const lo = Math.min(...values), hi = Math.max(...values);
  const bins = Math.min(10, Math.max(4, Math.ceil(Math.sqrt(values.length)) + 2));
  const step = (hi - lo) / bins || 0.01;
  const counts = Array.from({ length: bins }, (_, i) => ({ from: lo + i * step, to: lo + (i + 1) * step, n: 0 }));
  values.forEach((v) => counts[Math.min(bins - 1, Math.floor((v - lo) / step))].n++);
  container.innerHTML = '';
  const labels = counts.map((c) => fmtX((c.from + c.to) / 2));
  const f = frame(container, 0, Math.max(...counts.map((c) => c.n)), (v) => String(Math.round(v)), labels);
  const slot = f.iw / bins;
  f.xAt = (i) => M.l + slot * (i + 0.5);
  counts.forEach((c, i) => {
    const mid = (c.from + c.to) / 2;
    const top = f.y(c.n), h = f.y(0) - top;
    if (h > 0) el('rect', { x: f.xAt(i) - (slot - 2) / 2, y: top, width: slot - 2, height: h, rx: 2, fill: mid >= 0 ? C.good : C.bad, class: 'anim-bar', style: 'transform-origin: center bottom' }, f.svg);
  });
  xLabels(f, labels, f.xAt);
  hoverLayer(f, (i, evt) => showTip(`<div class="tip-t">${fmtX(counts[i].from)} à ${fmtX(counts[i].to)}</div><div><b>${counts[i].n}</b> semaine(s)</div>`, evt));
}

// ---------- Nuage de points ----------
export function scatter(container, { points, fmtX, fmtY, xMin = 0, xMax = 1 }) {
  if (points.length < 2) return empty(container, 'Il faut au moins 2 semaines');
  container.innerHTML = '';
  const ys = points.map((p) => p.y);
  const f = frame(container, Math.min(0, ...ys), Math.max(0, ...ys), fmtY, [fmtX(xMin), fmtX((xMin + xMax) / 2), fmtX(xMax)]);
  const sx = (v) => M.l + ((v - xMin) / (xMax - xMin)) * f.iw;
  points.forEach((p) => el('rect', { class: 'anim-fade', x: sx(p.x) - 4.5, y: f.y(p.y) - 4.5, width: 9, height: 9, fill: p.y >= 0 ? C.good : C.bad, stroke: C.surface, 'stroke-width': 2, transform: `rotate(45 ${sx(p.x)} ${f.y(p.y)})` }, f.svg));
  xLabels(f, [fmtX(xMin), fmtX((xMin + xMax) / 2), fmtX(xMax)], (i) => M.l + (i / 2) * f.iw);
  const r = el('rect', { x: M.l, y: M.t, width: f.iw, height: f.ih, fill: 'transparent' }, f.svg);
  r.addEventListener('pointermove', (evt) => near(evt));
  r.addEventListener('pointerdown', (evt) => near(evt));
  r.addEventListener('pointerleave', hideTip);
  function near(evt) {
    const box = f.svg.getBoundingClientRect();
    const px = ((evt.clientX - box.left) / box.width) * f.W, py = ((evt.clientY - box.top) / box.height) * H;
    let best = null, bd = Infinity;
    points.forEach((p) => { const d = Math.hypot(sx(p.x) - px, f.y(p.y) - py); if (d < bd) { bd = d; best = p; } });
    if (best && bd < 40) showTip(`<div class="tip-t">${best.label}</div><div>Discipline : <b>${fmtX(best.x)}</b></div><div>Rendement : <b>${fmtY(best.y)}</b></div>`, evt);
    else hideTip();
  }
}

function empty(container, msg = 'Pas encore de données') {
  container.innerHTML = `<div class="chart-empty">${msg}</div>`;
}
