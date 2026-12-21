// Onglet Analyse : comparaison de deux périodes, évolution, graphiques et tous les indicateurs
import { store } from '../store.js';
import { compute, groupBy, INDICATORS, CHARTS, formatValue, fmt, periodLabel, byAccount, byPeriod } from '../metrics.js';
import { lineChart, C } from '../charts.js';
import { $, $$, esc, cls, tone, route, tabsel, onPick, options } from '../ui.js';
import { kpiTile, chartCard, drawChart } from './dashboard.js';

// Choix de l'onglet, gardés tant que l'appli est ouverte
const A = { acc: 'all', a: '4w', b: 'prev4w', ca: {}, cb: {}, unit: 'month' };
const ACCOUNTS = [['all', 'Tous'], ['demo', 'Démo'], ['real', 'Réel']];
const UNITS = [['week', 'Semaine'], ['month', 'Mois'], ['quarter', 'Trimestre'], ['year', 'Année']];

function periodOptions(weeks) {
  const opts = [['all', 'Tout l’historique'], ['4w', '4 dernières semaines'], ['prev4w', '4 semaines d’avant'], ['12w', '12 dernières semaines'], ['prev12w', '12 semaines d’avant'], ['52w', '52 dernières semaines'], ['acc:demo', 'Compte démo'], ['acc:real', 'Compte réel']];
  const distinct = (f) => [...new Set(weeks.map(f))].sort().reverse();
  distinct((w) => w.date.slice(0, 4)).forEach((y) => opts.push(['y:' + y, 'Année ' + y]));
  distinct((w) => `${w.date.slice(0, 4)}-T${Math.ceil(+w.date.slice(5, 7) / 3)}`).forEach((q) => opts.push(['q:' + q, q.replace('-', ' ')]));
  distinct((w) => w.date.slice(0, 7)).forEach((mo) => opts.push(['m:' + mo, periodLabel(mo, 'month')]));
  opts.push(['custom', 'Dates personnalisées…']);
  return opts;
}

export function renderAnalyse(view) {
  if (!store.weeks.length) { view.innerHTML = `<div class="empty">Saisis des semaines pour voir l’analyse.</div>`; return; }
  const all = byAccount(store.weeks, A.acc);
  const opts = periodOptions(all);
  const sel = (k) => `<select data-k="${k}">${options(opts, A[k])}</select>
      <div class="custom-range" ${A[k] === 'custom' ? '' : 'hidden'}><input type="date" data-c="${k}" data-e="from" value="${A['c' + k].from || ''}"><input type="date" data-c="${k}" data-e="to" value="${A['c' + k].to || ''}"></div>`;
  const wa = byPeriod(all, A.a, A.ca), wb = byPeriod(all, A.b, A.cb);
  const ma = compute(wa), mb = compute(wb), mAll = compute(all);
  const charts = CHARTS.filter((c) => c.id !== 'chart_tv');

  let html = `<div class="filters">${tabsel('an-acc', ACCOUNTS, A.acc)}</div>`;
  html += `<h2>Comparer deux périodes</h2><div class="card">
    <div class="cmp-sel"><div class="a">${sel('a')}<div class="hint">${ma.n} sem.</div></div><div class="b">${sel('b')}<div class="hint">${mb.n} sem.</div></div></div>
    <div class="chart" id="an-cmp"></div><div class="legend"><span><i style="background:${C.accent}"></i>Période A</span><span><i style="background:${C.blue}"></i>Période B</span><span>P&L cumulé</span></div>
    <div class="table-wrap" style="margin-top:12px">${compareTable(ma, mb)}</div></div>`;
  html += `<h2>Évolution par période</h2><div class="card">
    ${tabsel('an-unit', UNITS, A.unit).replace('<div ', '<div style="margin:-4px 0 10px" ')}
    <div class="table-wrap">${evolutionTable(all, A.unit)}</div></div>`;
  html += `<h2>Graphiques (tout l’historique)</h2>` + charts.map((c) => chartCard(c, 'an-')).join('');
  html += `<h2>Tous les indicateurs (tout l’historique)</h2>`;
  for (const g of new Set(INDICATORS.map((i) => i.group))) html += `<div class="card"><div class="card-t">${g}</div><div class="grid" style="margin:0">${INDICATORS.filter((i) => i.group === g).map((i) => kpiTile(i, mAll)).join('')}</div></div>`;
  view.innerHTML = html;

  // Courbe comparative : P&L cumulé semaine après semaine
  const cumul = (ws) => { let s = 0; return ws.map((w) => (s += w.pnl)); };
  const cumA = cumul(wa), cumB = cumul(wb);
  const len = Math.max(cumA.length, cumB.length), idx = Array.from({ length: len }, (_, i) => i);
  lineChart($('#an-cmp', view), { labels: idx.map((i) => `Semaine ${i + 1}`), series: [
    { name: 'A', color: C.accent, values: idx.map((i) => cumA[i] ?? null) },
    { name: 'B', color: C.blue, values: idx.map((i) => cumB[i] ?? null) }], fmtY: (v) => fmt.money(v).replace(/,00 /, ' '), tipFmt: (v) => fmt.money(v, true) });
  charts.forEach((c) => drawChart(c.id, $('#an-' + c.id, view), mAll));

  onPick($('#an-acc', view), (v) => { A.acc = v; route(); });
  onPick($('#an-unit', view), (v) => { A.unit = v; route(); });
  $$('select[data-k]', view).forEach((s) => s.addEventListener('change', () => { A[s.dataset.k] = s.value; route(); }));
  $$('input[data-c]', view).forEach((i) => i.addEventListener('change', () => { A['c' + i.dataset.c][i.dataset.e] = i.value; route(); }));
}

const isNum = (v) => typeof v === 'number' && isFinite(v);
function compareTable(ma, mb) {
  if (!ma.n && !mb.n) return '<div class="hint">Aucune donnée sur ces périodes.</div>';
  let rows = '';
  for (const ind of INDICATORS) {
    const va = ma.n ? ind.get(ma) : null, vb = mb.n ? ind.get(mb) : null;
    if (va == null && vb == null) continue;
    let delta = '', dc = '';
    if (isNum(va) && isNum(vb)) {
      const d = va - vb;
      if (ind.f === 'pct' || ind.f === 'pctS') delta = `${d > 0 ? '+' : ''}${fmt.num(d * 100, 1)} pts`;
      else if (ind.f === 'money' || ind.f === 'moneyS') delta = fmt.money(d, true);
      else delta = `${d > 0 ? '+' : ''}${fmt.num(d, ind.f === 'int' || ind.f === 'weeks' ? 0 : 2)}`;
      if (ind.better && Math.abs(d) > 1e-9) dc = (d > 0) === (ind.better > 0) ? 'good' : 'bad';
    }
    const cell = (m) => `<td class="${m.n ? cls(ind.good(m)) : ''}">${m.n ? formatValue(ind, m) : '—'}</td>`;
    rows += `<tr><td>${esc(ind.label)}</td>${cell(ma)}${cell(mb)}<td><span class="delta ${dc}">${delta || '—'}</span></td></tr>`;
  }
  return `<table><thead><tr><th>Indicateur</th><th style="color:${C.accent}">A</th><th style="color:${C.blue}">B</th><th>A − B</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function evolutionTable(weeks, unit) {
  const g = groupBy(weeks, unit).reverse();
  if (!g.length) return '<div class="hint">Aucune donnée.</div>';
  const th = store.settings.disciplineThreshold;
  const rate = (v, ok) => `<td class="${v === null ? '' : ok ? 'good' : 'bad'}">${fmt.pct(v)}</td>`;
  return `<table><thead><tr><th>Période</th><th>P&L</th><th>Rend.</th><th>Trades</th><th>Win rate</th><th>P&L/trade</th><th>Discipline</th><th>Sem. vertes</th><th>DD max</th></tr></thead><tbody>
    ${g.map(({ label, m }) => `<tr><td>${label}</td><td class="${tone(m.totalPnl)}">${fmt.money(m.totalPnl, true)}</td><td class="${tone(m.twr)}">${fmt.pct(m.twr, true)}</td><td>${m.trades}</td>
      ${rate(m.winRate, m.winRate >= 0.5)}<td class="${tone(m.avgTrade)}">${fmt.money(m.avgTrade, true)}</td>
      ${rate(m.discipline, m.discipline >= th)}<td>${m.greenWeeks}/${m.n}</td><td class="${m.maxDD < 0 ? 'bad' : ''}">${fmt.pct(m.maxDD)}</td></tr>`).join('')}
  </tbody></table>`;
}
