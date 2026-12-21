// Onglet Accueil : capital, points clés, tuiles d'indicateurs et graphiques choisis
// (les tuiles et graphiques sont aussi réutilisés par l'onglet Analyse)
import { store } from '../store.js';
import { compute, groupBy, INDICATORS, CHARTS, isVisible, formatValue, fmt, weekLabel, DAYS, frDate, byAccount, byPeriod } from '../metrics.js';
import { lineChart, barChart, histogram, scatter, C } from '../charts.js';
import { $, $$, esc, cls, dir, toast, route, tabsel, shortLabel, tvWidget } from '../ui.js';
import { UPD, installUpdate } from '../bridge.js';

/** Indicateurs déjà affichés dans l'en-tête (jamais en tuile). */
export const HERO_IDS = new Set(['capitalNow', 'totalPnl', 'twr']);

export function renderDashboard(view) {
  const s = store.settings;
  const all = store.weeks;
  if (!all.length) {
    view.innerHTML = `<div class="empty"><div class="mark"></div><p>Aucune semaine enregistrée pour l’instant.</p>
      <a class="btn" href="#saisie">Saisir ma première semaine</a>
      <p class="hint" style="margin-top:18px">Ou importe ton fichier Excel : Paramètres → Données.</p></div>`;
    return;
  }
  const weeks = byPeriod(byAccount(all, s.dashAccount), s.dashPeriod);
  const m = compute(weeks);

  let html = `${UPD.available ? `<button class="update-bar" id="upd-bar"><span>Mise à jour disponible · build ${UPD.build}</span><b>Installer</b></button>` : ''}<div class="filters">
    ${tabsel('dashAccount', [['all', 'Tous'], ['demo', 'Démo'], ['real', 'Réel']], s.dashAccount, 'data-set')}
    ${tabsel('dashPeriod', [['all', 'Tout'], ['year', 'An'], ['12w', '12S'], ['4w', '4S']], s.dashPeriod, 'data-set')}
  </div>`;

  if (!m.n) {
    view.innerHTML = html + `<div class="empty">Aucune semaine pour ce filtre.</div>`;
    bindSegs(view);
    return;
  }
  const cur = s.currency;
  const capTxt = fmt.money(m.capitalNow);
  const capMain = capTxt.endsWith(cur) ? capTxt.slice(0, -cur.length).trim() : capTxt;
  html += `<div class="hero">
      <div class="lbl">Capital</div>
      <div class="big">${capMain}${capTxt.endsWith(cur) ? `<span>${esc(cur)}</span>` : ''}</div>
      <div class="row"><span class="${dir(m.totalPnl)}">${fmt.money(m.totalPnl, true)}</span><span class="${dir(m.twr)}">${fmt.pct(m.twr, true)}</span>
        <span class="meta">${m.n} sem. · depuis le ${frDate(m.weeks[0].date)}</span></div>
      ${sparkline([m.weeks[0].capital, ...m.weeks.map((w) => w.capitalEnd)])}
    </div>`;

  if (isVisible('insights')) html += insightsCard(m, weeks);

  const tiles = INDICATORS.filter((i) => !HERO_IDS.has(i.id) && isVisible(i.id));
  if (tiles.length) html += `<div class="grid">${tiles.map((i) => kpiTile(i, m)).join('')}</div>`;

  const charts = CHARTS.filter((c) => isVisible(c.id));
  html += charts.map((c) => chartCard(c, 'd-')).join('');
  html += `<a class="more" href="#settings">Personnaliser l’accueil</a>`;
  view.innerHTML = html;
  bindSegs(view);
  $('#upd-bar', view)?.addEventListener('click', installUpdate);
  charts.forEach((c) => drawChart(c.id, $('#d-' + c.id, view), m));
}

// Mini courbe du capital dans l'en-tête
function sparkline(values) {
  const v = values.filter((x) => x !== null && isFinite(x));
  if (v.length < 2) return '';
  const W = 320, H = 64, p = 4;
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = v.map((y, i) => [p + (i / (v.length - 1)) * (W - 2 * p), p + (1 - (y - lo) / span) * (H - 2 * p)]);
  const d = pts.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="spk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.accent}" stop-opacity=".22"/><stop offset="1" stop-color="${C.accent}" stop-opacity="0"/></linearGradient></defs>
    <path class="anim-fade" d="${d} L${last[0]},${H} L${pts[0][0]},${H} Z" fill="url(#spk)"/>
    <path class="anim-line" pathLength="1000" style="--len:1000" d="${d}" fill="none" stroke="${C.accent}" stroke-width="2.4" stroke-linejoin="round"/>
  </svg>`;
}

// Filtres compte / période : enregistrés dans les paramètres
function bindSegs(view) {
  $$('[data-set]', view).forEach((sg) => sg.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    store.setSettings({ [sg.dataset.set]: b.dataset.v });
    route();
  }));
}

export function kpiTile(ind, m) {
  const g = ind.good(m);
  const sub = ind.sub ? ind.sub(m) : '';
  return `<div class="kpi ${cls(g)}"><div class="k-l"><span>${esc(ind.label)}</span>${ind.hint ? `<span class="info" title="${esc(ind.hint)}" data-hint="${esc(ind.hint)}">i</span>` : ''}</div>
    <div class="k-v">${formatValue(ind, m)}</div>${sub ? `<div class="k-s">${esc(sub)}</div>` : ''}</div>`;
}
// Le « i » d'une tuile affiche son explication
document.addEventListener('click', (e) => { const i = e.target.closest('.info'); if (i) toast(i.dataset.hint); });

const CHART_SUBS = { chart_equity: 'fin de semaine', chart_weekly: 'vert = gain, rouge = perte', chart_drawdown: 'distance au sommet', chart_dist: 'nb de semaines', chart_scatter: 'chaque point = une semaine', chart_hours: 'heure d’ouverture · trades cTrader', chart_days: 'jour d’ouverture · trades cTrader' };
const chartSub = (id) => (id === 'chart_tv' ? esc(store.settings.symbol) : CHART_SUBS[id] || '');
const legendRates = () => `<div class="legend"><span><i style="background:${C.accent}"></i>Win rate</span><span><i style="background:${C.blue}"></i>Discipline</span></div>`;
/** Carte vide d'un graphique (à remplir ensuite avec drawChart). */
export const chartCard = (c, prefix) => `<div class="card"><div class="card-t">${c.label}<small>${chartSub(c.id)}</small></div><div class="chart" id="${prefix}${c.id}"></div>${c.id === 'chart_rates' ? legendRates() : ''}</div>`;

export function drawChart(id, box, m) {
  if (!box) return;
  const labels = m.weeks.map((w) => shortLabel(w.date));
  const longLabels = m.weeks.map((w) => weekLabel(w.date));
  const money = (v) => fmt.money(v).replace(/,00 /, ' ');
  const pct0 = (v) => Math.round(v * 100) + ' %';
  switch (id) {
    case 'chart_equity':
      return lineChart(box, { labels: longLabels, series: [{ name: 'Capital', color: C.accent, values: m.weeks.map((w) => w.capitalEnd) }], fmtY: money, tipFmt: (v) => fmt.money(v) }), relabel(box, labels);
    case 'chart_weekly':
      return barChart(box, { labels: longLabels, values: m.weeks.map((w) => w.pnl), fmtY: money, tipFmt: (v) => fmt.money(v, true), subs: m.weeks.map((w) => `${w.trades} trades · WR ${fmt.pct(w.winRate)} · ${fmt.pct(w.ret, true)}`) }), relabel(box, labels);
    case 'chart_monthly': {
      const g = groupBy(m.weeks, 'month');
      return barChart(box, { labels: g.map((x) => x.label), values: g.map((x) => x.m.totalPnl), fmtY: money, tipFmt: (v) => fmt.money(v, true), subs: g.map((x) => `${x.m.trades} trades · WR ${fmt.pct(x.m.winRate)} · ${fmt.pct(x.m.twr, true)}`) });
    }
    case 'chart_drawdown':
      return lineChart(box, { labels: longLabels, series: [{ name: 'Drawdown', color: C.bad, values: m.curve.map((c) => c.dd) }], fmtY: pct0, tipFmt: (v) => fmt.pct(v), area: true, yMax: 0 }), relabel(box, labels);
    case 'chart_rates':
      return lineChart(box, { labels: longLabels, series: [
        { name: 'Win rate', color: C.accent, values: m.weeks.map((w) => w.winRate) },
        { name: 'Discipline', color: C.blue, values: m.weeks.map((w) => w.discipline) }], fmtY: pct0, tipFmt: (v) => fmt.pct(v), yMin: 0, yMax: 1 }), relabel(box, labels);
    case 'chart_dist':
      return histogram(box, { values: m.weeks.map((w) => w.ret ?? 0), fmtX: (v) => fmt.pct(v) });
    case 'chart_scatter':
      return scatter(box, { points: m.weeks.filter((w) => w.discipline !== null).map((w) => ({ x: w.discipline, y: w.ret ?? 0, label: weekLabel(w.date) })), fmtX: pct0, fmtY: (v) => fmt.pct(v) });
    case 'chart_hours': {
      const hs = (m.byHour || []).map((x, h) => ({ ...x, h })).filter((x) => x.n);
      return barChart(box, { labels: hs.map((x) => `${x.h} h`), values: hs.map((x) => x.pnl), fmtY: money, tipFmt: (v) => fmt.money(v, true), subs: hs.map((x) => `${x.n} trades · WR ${fmt.pct(x.w / x.n)}`) });
    }
    case 'chart_days': {
      const ds = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ ...(m.byDay || [])[d], d })).filter((x) => x.n);
      return barChart(box, { labels: ds.map((x) => DAYS[x.d].slice(0, 3) + '.'), values: ds.map((x) => x.pnl), fmtY: money, tipFmt: (v) => fmt.money(v, true), subs: ds.map((x) => `${x.n} trades · WR ${fmt.pct(x.w / x.n)}`) });
    }
    case 'chart_tv':
      return tvWidget(box, 'mini-symbol-overview', { symbol: store.settings.symbol, width: '100%', height: 220, locale: 'fr', dateRange: '1M', colorTheme: 'dark', isTransparent: true, autosize: true });
  }
}
// Les infobulles utilisent les libellés longs, l'axe des dates courtes (jj/mm/aa)
function relabel(box) {
  $$('text', box).filter((t) => t.getAttribute('y') > 150).forEach((t) => {
    const m = t.textContent.match(/(\d{2})\/(\d{2})\/\d{2}(\d{2})$/);
    if (m) t.textContent = `${m[1]}/${m[2]}/${m[3]}`;
  });
}

function insightsCard(m, weeks) {
  const s = store.settings, out = [];
  if (m.n < 8) out.push(['neutral', `${m.n} semaine${m.n > 1 ? 's' : ''} de données : les ratios deviennent fiables vers 8 à 12 semaines.`]);
  const lw = m.lastWeek, avg = m.totalPnl / m.n;
  out.push([lw.pnl >= avg ? 'good' : 'bad', `Dernière semaine : ${fmt.money(lw.pnl, true)}, ${lw.pnl >= avg ? 'au-dessus' : 'en dessous'} de ta moyenne (${fmt.money(avg, true)}).`]);
  if (m.retDiscHigh !== null && m.retDiscLow !== null) {
    const ok = m.retDiscHigh >= m.retDiscLow;
    out.push([ok ? 'good' : 'bad', `Discipline ≥ ${Math.round(s.disciplineThreshold * 100)} % : ${fmt.pct(m.retDiscHigh, true)}/sem. en moyenne, contre ${fmt.pct(m.retDiscLow, true)} sinon.`]);
  } else if (lw.discipline !== null) {
    const ok = lw.discipline >= s.disciplineThreshold;
    out.push([ok ? 'good' : 'bad', `Discipline de la dernière semaine : ${fmt.pct(lw.discipline)} (objectif ${Math.round(s.disciplineThreshold * 100)} %).`]);
  }
  if (m.prevWeek && lw.trades > 1.5 * m.tradesPerWeek && m.n >= 3) out.push(['bad', `${lw.trades} trades la semaine dernière, bien plus que ta moyenne (${fmt.num(m.tradesPerWeek, 1)}). Attention au surtrading.`]);
  if (m.currentDD < -0.0001) out.push(['bad', `Tu es à ${fmt.pct(m.currentDD)} de ton plus haut.`]);
  else if (m.n > 1) out.push(['good', 'Tu es sur ton plus haut historique.']);
  if (Math.abs(m.streak) >= 2) out.push([m.streak > 0 ? 'good' : 'bad', m.streak > 0 ? `${m.streak} semaines gagnantes d’affilée.` : `${-m.streak} semaines perdantes d’affilée : réduis peut-être la taille de position.`]);
  if (weeks.length >= 8) {
    const a = compute(weeks.slice(-4)), b = compute(weeks.slice(-8, -4));
    if (a.winRate !== null && b.winRate !== null) out.push([a.winRate >= b.winRate ? 'good' : 'bad', `Win rate des 4 dernières semaines : ${fmt.pct(a.winRate)} (contre ${fmt.pct(b.winRate)} les 4 précédentes).`]);
  }
  // Les 3 messages les plus utiles : alertes et constats d'abord, rappel « peu de données » en dernier
  const top = [...out.filter(([c]) => c !== 'neutral'), ...out.filter(([c]) => c === 'neutral')].slice(0, 3);
  return `<ul class="insights">${top.map(([c, t]) => `<li class="${c}">${t}</li>`).join('')}</ul>`;
}
