import { store, sanitizeWeek, round2, wipeEverything } from './store.js';
import { compute, weekRow, groupBy, INDICATORS, CHARTS, isVisible, formatValue, fmt, weekLabel, periodLabel, DEFAULT_VISIBLE, weekOfMs, fmtDuration, DAYS, frDate } from './metrics.js';
import * as ct from './ctrader.js';
import { lineChart, barChart, histogram, scatter, C, hideTip } from './charts.js';
import { readXlsx } from './xlsx.js';
import { ACCENTS, applyAccent, deep, valid as validHex } from './theme.js';
import { analyze } from './sentiment.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cls = (good) => (good === true ? 'good' : good === false ? 'bad' : 'neutral');
const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDays = (iso, d) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
const mondayOf = (iso) => { const t = new Date(iso + 'T00:00:00Z'); return addDays(iso, -((t.getUTCDay() + 6) % 7)); };
const shortLabel = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y.slice(2)}`; };

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600);
}

// ---------- Liens TradingView / broker ----------
const TF = [['1m', '1 min', '1'], ['5m', '5 min', '5'], ['15m', '15 min', '15'], ['30m', '30 min', '30'], ['1h', '1 h', '60'], ['1d', '1 jour', 'D'], ['1wk', '1 sem.', 'W']];
const TV_INTERVALS = [['auto', 'Comme la courbe du widget'], ['1', '1 min'], ['5', '5 min'], ['15', '15 min'], ['30', '30 min'], ['60', '1 h'], ['240', '4 h'], ['D', '1 jour'], ['W', '1 semaine']];
const tvInterval = (s) => (s.tvInterval && s.tvInterval !== 'auto' ? s.tvInterval : (TF.find((t) => t[0] === s.chartTf) || TF[1])[2]);
export const tvUrl = () => `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(store.settings.symbol)}&interval=${tvInterval(store.settings)}`;
const brokerUrl = () => store.settings.brokerUrl || tvUrl();
function refreshHeader() {
  $('#tv-link').href = brokerUrl();
  $('#tv-symbol').textContent = store.settings.symbolLabel || store.settings.symbol;
}

// ---------- Filtres de période ----------
const byAccount = (weeks, acc) => (acc === 'all' ? weeks : weeks.filter((w) => w.account === acc));
function byPeriod(weeks, key, custom) {
  if (!key || key === 'all') return weeks;
  const n = { '4w': 4, '12w': 12, '26w': 26, '52w': 52 }[key];
  if (n) return weeks.slice(-n);
  const p = { 'prev4w': [8, 4], 'prev12w': [24, 12] }[key];
  if (p) return weeks.slice(-p[0], -p[1] || undefined).slice(0, p[0] - p[1]);
  if (key === 'year') return weeks.filter((w) => w.date.startsWith(todayIso().slice(0, 4)));
  if (key === 'custom') return weeks.filter((w) => (!custom?.from || w.date >= custom.from) && (!custom?.to || w.date <= custom.to));
  const [type, val] = key.split(':');
  if (type === 'y') return weeks.filter((w) => w.date.startsWith(val));
  if (type === 'm') return weeks.filter((w) => w.date.startsWith(val));
  if (type === 'q') { const [y, q] = val.split('-T'); return weeks.filter((w) => w.date.startsWith(y) && Math.ceil(+w.date.slice(5, 7) / 3) === +q); }
  if (type === 'acc') return weeks.filter((w) => w.account === val);
  return weeks;
}

// ---------- Routage ----------
const TITLES = { dashboard: 'Accueil', saisie: 'Nouvelle semaine', historique: 'Historique', analyse: 'Analyse', news: 'Actualités', settings: 'Paramètres' };
function route() {
  hideTip();
  const [tab, arg] = (location.hash.slice(1) || 'dashboard').split('/');
  const name = TITLES[tab] ? tab : 'dashboard';
  $$('.view').forEach((v) => (v.hidden = v.id !== 'view-' + name));
  $$('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === name));
  $('#btn-settings').classList.toggle('on', name === 'settings');
  $('#title').textContent = arg && name === 'historique' ? 'Modifier la semaine' : TITLES[name];
  const view = $('#view-' + name);
  ({ dashboard: renderDashboard, saisie: renderSaisie, historique: renderHistorique, analyse: renderAnalyse, news: renderNews, settings: renderSettings })[name](view, arg);
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
$('#btn-settings').addEventListener('click', () => (location.hash = location.hash === '#settings' ? '#dashboard' : '#settings'));
let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (!$('#view-saisie').hidden || !$('#view-settings').hidden) return; route(); }, 250); });

// ================= DASHBOARD =================
const HERO_IDS = new Set(['capitalNow', 'totalPnl', 'twr']);

function renderDashboard(view) {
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
  const tabsel = (name, opts, cur) => `<div class="tabsel" data-set="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${v === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;

  let html = `${UPD.available ? `<button class="update-bar" id="upd-bar"><span>Mise à jour disponible · build ${UPD.build}</span><b>Installer</b></button>` : ''}<div class="filters">
    ${tabsel('dashAccount', [['all', 'Tous'], ['demo', 'Démo'], ['real', 'Réel']], s.dashAccount)}
    ${tabsel('dashPeriod', [['all', 'Tout'], ['year', 'An'], ['12w', '12S'], ['4w', '4S']], s.dashPeriod)}
  </div>`;

  if (!m.n) {
    view.innerHTML = html + `<div class="empty">Aucune semaine pour ce filtre.</div>`;
    bindSegs(view);
    return;
  }
  const dir = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat');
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
  html += charts.map((c) => `<div class="card"><div class="card-t">${c.label}<small>${chartSub(c.id)}</small></div><div class="chart" id="d-${c.id}"></div>${c.id === 'chart_rates' ? legendRates() : ''}</div>`).join('');
  html += `<a class="more" href="#settings">Personnaliser l’accueil</a>`;
  view.innerHTML = html;
  bindSegs(view);
  $('#upd-bar', view)?.addEventListener('click', installUpdate);
  charts.forEach((c) => drawChart(c.id, $('#d-' + c.id, view), m));
}

// Mini courbe du capital dans l'en-tête du dashboard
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

function bindSegs(view) {
  $$('[data-set]', view).forEach((sg) => sg.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    store.setSettings({ [sg.dataset.set]: b.dataset.v });
    route();
  }));
}

function kpiTile(ind, m) {
  const g = ind.good(m);
  const sub = ind.sub ? ind.sub(m) : '';
  return `<div class="kpi ${cls(g)}"><div class="k-l"><span>${esc(ind.label)}</span>${ind.hint ? `<span class="info" title="${esc(ind.hint)}" data-hint="${esc(ind.hint)}">i</span>` : ''}</div>
    <div class="k-v">${formatValue(ind, m)}</div>${sub ? `<div class="k-s">${esc(sub)}</div>` : ''}</div>`;
}
document.addEventListener('click', (e) => { const i = e.target.closest('.info'); if (i) toast(i.dataset.hint); });

function chartSub(id) {
  return { chart_equity: 'fin de semaine', chart_weekly: 'vert = gain, rouge = perte', chart_drawdown: 'distance au sommet', chart_dist: 'nb de semaines', chart_scatter: 'chaque point = une semaine', chart_hours: 'heure d’ouverture · trades cTrader', chart_days: 'jour d’ouverture · trades cTrader', chart_tv: esc(store.settings.symbol) }[id] || '';
}
const legendRates = () => `<div class="legend"><span><i style="background:${C.accent}"></i>Win rate</span><span><i style="background:${C.blue}"></i>Discipline</span></div>`;

function drawChart(id, box, m) {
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
// Les infobulles utilisent les libellés longs, l'axe les libellés courts
function relabel(box, short) {
  const texts = $$('text', box).filter((t) => t.getAttribute('y') > 150);
  texts.forEach((t) => { const m = t.textContent.match(/(\d{2})\/(\d{2})\/\d{2}(\d{2})$/); if (m) t.textContent = `${m[1]}/${m[2]}/${m[3]}`; });
}

function tvWidget(box, type, config) {
  box.innerHTML = '';
  box.style.minHeight = (config.height || 400) + 'px';
  if (!navigator.onLine) { box.innerHTML = '<div class="chart-empty">Hors ligne</div>'; return; }
  const wrap = document.createElement('div');
  wrap.className = 'tradingview-widget-container';
  wrap.style.height = (config.height || 400) + 'px';
  wrap.innerHTML = '<div class="tradingview-widget-container__widget" style="height:100%"></div>';
  const sc = document.createElement('script');
  sc.src = `https://s3.tradingview.com/external-embedding/embed-widget-${type}.js`;
  sc.async = true;
  sc.textContent = JSON.stringify(config);
  wrap.appendChild(sc);
  box.appendChild(wrap);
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

// ================= SAISIE / MODIFICATION =================
function renderSaisie(view) {
  const s = store.settings;
  const acc = s.defaultAccount;
  const prev = store.weeks.filter((w) => w.account === acc).pop();
  const draft = {
    date: prev ? addDays(prev.date, 7) : mondayOf(todayIso()),
    account: acc,
    capital: prev ? round2(prev.capital + prev.deposits + prev.pnl) : '',
    deposits: 0,
  };
  view.innerHTML = `<div class="card">${weekForm(draft, false)}</div>
    <p class="hint">Le capital de début est prérempli avec le capital de fin de ta semaine précédente sur ce compte.</p>`;
  bindForm(view, null);
}

function renderHistorique(view, id) {
  if (id) {
    const w = store.weeks.find((x) => x.id === id);
    if (!w) { location.hash = '#historique'; return; }
    view.innerHTML = `<button class="back" onclick="location.hash='#historique'"><svg class="i"><use href="#i-back"/></svg>Historique</button><div class="card">${weekForm(w, true)}</div>${weekTrades(w)}`;
    bindForm(view, w);
    return;
  }
  const filter = renderHistorique.filter || 'all';
  const weeks = byAccount(store.weeks, filter).map(weekRow).reverse();
  let html = `<div class="filters"><div class="tabsel" id="h-filter">${[['all', 'Tous'], ['demo', 'Démo'], ['real', 'Réel']].map(([v, l]) => `<button data-v="${v}" class="${v === filter ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
  if (ct.ready()) html += `<div class="sync-line"><span>Trades cTrader · ${ct.cfg().lastSync ? timeAgo(ct.cfg().lastSync) : 'jamais synchronisé'}</span><button type="button" id="h-sync">Synchroniser</button></div>`;
  if (!weeks.length) html += `<div class="empty">Aucune semaine.<br><a class="btn" href="#saisie">Ajouter une semaine</a></div>`;
  let month = '';
  for (const w of weeks) {
    const mk = w.date.slice(0, 7);
    if (mk !== month) {
      const mm = compute(weeks.filter((x) => x.date.startsWith(mk)));
      html += `${month ? '</div>' : ''}<h2><span>${periodLabel(mk, 'month')}</span><span class="${mm.totalPnl > 0 ? 'up' : mm.totalPnl < 0 ? 'down' : 'flat'}" style="letter-spacing:0">${fmt.money(mm.totalPnl, true)}</span></h2><div class="list">`;
      month = mk;
    }
    const g = w.pnl > 0 ? 'good' : w.pnl < 0 ? 'bad' : '';
    html += `<div class="wk ${g}" data-id="${w.id}">
      <div class="w-main"><div class="w-d">${weekLabel(w.date)}<span class="tag ${w.account}">${w.account === 'real' ? 'Réel' : 'Démo'}</span>${w.source === 'ctrader' ? '<span class="tag">auto</span>' : ''}</div>
      <div class="w-s">${w.trades} trades · WR ${fmt.pct(w.winRate)} · Discipline ${fmt.pct(w.discipline)}</div></div>
      <div class="w-p">${fmt.money(w.pnl, true)}<div class="w-s">${fmt.pct(w.ret, true)}</div></div></div>`;
  }
  if (month) html += '</div>';
  view.innerHTML = html;
  $('#h-filter', view).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { renderHistorique.filter = b.dataset.v; route(); } });
  $$('.wk', view).forEach((el) => el.addEventListener('click', () => (location.hash = '#historique/' + el.dataset.id)));
  $('#h-sync', view)?.addEventListener('click', () => runSync(true));
}

// Trades d'une semaine (récupérés de cTrader)
const dayTime = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${DAYS[d.getDay()].slice(0, 3)}. ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
function weekTrades(w) {
  const tl = store.trades.filter((t) => t.account === w.account && weekOfMs(t.close) === w.date).sort((a, b) => a.close - b.close);
  if (!tl.length) return '';
  return `<h2><span>Trades de la semaine</span><span style="letter-spacing:0">${tl.length}</span></h2><div class="list">${tl.map((t) => `<div class="wk ${t.net > 0 ? 'good' : t.net < 0 ? 'bad' : ''}">
    <div class="w-main"><div class="w-d">${t.side === 'long' ? 'Achat' : 'Vente'} ${esc(t.symbol)}<span class="tag">${fmt.num(t.volume, t.volume % 1 ? 2 : 0)}</span></div>
    <div class="w-s">${dayTime(t.close)} · ${fmt.num(t.entry)} → ${fmt.num(t.exit)}${t.open ? ' · ' + fmtDuration((t.close - t.open) / 60000) : ''}</div></div>
    <div class="w-p">${fmt.money(t.net, true)}${t.fees ? `<div class="w-s">frais ${fmt.money(t.fees)}</div>` : ''}</div></div>`).join('')}</div>`;
}

function weekForm(w, editing) {
  const v = (k) => (w[k] === null || w[k] === undefined ? '' : esc(w[k]));
  const num = (k, label, extra = '') => `<label class="f">${label}<input type="number" inputmode="decimal" step="any" name="${k}" value="${v(k)}" ${extra}></label>`;
  const int = (k, label, req = true) => `<label class="f">${label}<input type="number" inputmode="numeric" min="0" step="1" name="${k}" value="${v(k)}" ${req ? 'required' : ''}></label>`;
  const hasAdv = ['grossWin', 'grossLoss', 'bestTrade', 'worstTrade', 'mood', 'note'].some((k) => w[k] !== null && w[k] !== undefined && w[k] !== '');
  return `<form class="form" id="wform" novalidate>
    <div class="full seg" id="acc-seg">${[['demo', 'Compte démo'], ['real', 'Compte réel']].map(([a, l]) => `<button type="button" data-v="${a}" class="${(w.account || 'demo') === a ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${w.source === 'ctrader' ? `<div class="hint full auto-note">Semaine remplie automatiquement à partir de tes trades cTrader : les chiffres sont recalculés à chaque synchro. Tu peux y ajouter ton état mental et tes notes.</div>` : ''}
    <label class="f full">Début de semaine<input type="date" name="date" value="${v('date')}" required></label>
    ${num('capital', `Capital début (${store.settings.currency})`, 'required')}
    ${num('deposits', `Apports nets (${store.settings.currency})`)}
    ${num('pnl', `P&L net (${store.settings.currency})`, 'required')}
    ${int('trades', 'Nb trades')}
    ${int('wins', 'Trades gagnants')}
    <div class="preview" id="preview"></div>
    <details class="adv" ${hasAdv ? 'open' : ''}><summary>Détails avancés (facultatif, débloque plus d’indicateurs)</summary>
      <div class="form">
        ${num('grossWin', 'Gains bruts', 'min="0"')}
        ${num('grossLoss', 'Pertes brutes', 'max="0" placeholder="ex : -35"')}
        ${num('bestTrade', 'Meilleur trade')}
        ${num('worstTrade', 'Pire trade')}
        <label class="f full">État mental / émotions (1 = mauvais, 5 = excellent)<select name="mood"><option value="">—</option>${[1, 2, 3, 4, 5].map((i) => `<option ${+w.mood === i ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
        <label class="f full">Notes de la semaine<textarea name="note" rows="3" placeholder="Erreurs, leçons, contexte de marché…">${esc(w.note || '')}</textarea></label>
      </div>
    </details>
    ${editing ? `<label class="check"><input type="checkbox" name="propagate" checked> Recalculer le capital de début des semaines suivantes</label>` : ''}
    <div id="form-err" class="full" style="color:var(--bad-text);font-size:13px"></div>
    <div class="btn-row"><button class="btn" type="submit">${editing ? 'Enregistrer les modifications' : 'Enregistrer la semaine'}</button></div>
    ${editing ? `<div class="btn-row"><button class="btn danger" type="button" id="btn-del">Supprimer cette semaine</button></div>` : ''}
  </form>`;
}

function readForm(form, base) {
  const fd = new FormData(form);
  const o = Object.fromEntries(fd.entries());
  o.account = $('#acc-seg .on', form).dataset.v;
  return sanitizeWeek({ ...base, ...o, id: base?.id });
}

function bindForm(view, existing) {
  const form = $('#wform', view);
  $('#acc-seg', form).addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $$('#acc-seg button', form).forEach((x) => x.classList.toggle('on', x === b));
    if (!existing) { // nouvelle saisie : préremplit le capital du bon compte
      const prev = store.weeks.filter((w) => w.account === b.dataset.v).pop();
      form.capital.value = prev ? round2(prev.capital + prev.deposits + prev.pnl) : '';
      if (prev) form.date.value = addDays(prev.date, 7);
      update();
    }
  });
  const update = () => {
    const w = weekRow(readForm(form, existing));
    const p = (label, val, g) => `<div>${label}<b class="${g === undefined ? '' : cls(g)}">${val}</b></div>`;
    $('#preview', form).innerHTML = p('Rendement', fmt.pct(w.ret, true), w.pnl > 0 ? true : w.pnl < 0 ? false : null)
      + p('Win rate', fmt.pct(w.winRate)) + p('P&L/trade', fmt.money(w.avgTrade, true));
  };
  form.addEventListener('input', update);
  update();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const w = readForm(form, existing);
    const errs = [];
    $$('input', form).forEach((i) => i.classList.remove('err'));
    const bad = (name, msg) => { errs.push(msg); form[name]?.classList.add('err'); };
    if (!w.date || w.date.length !== 10) bad('date', 'Indique la date de début de semaine.');
    if (form.capital.value === '') bad('capital', 'Indique le capital de début.');
    if (form.pnl.value === '') bad('pnl', 'Indique le P&L net.');
    if (w.wins > w.trades) bad('wins', 'Les trades gagnants ne peuvent pas dépasser le nombre de trades.');
    if (w.grossLoss !== null && w.grossLoss > 0) w.grossLoss = -w.grossLoss;
    const dup = store.weeks.find((x) => x.date === w.date && x.account === w.account && x.id !== w.id);
    if (dup) errs.push(`Une semaine du ${weekLabel(w.date)} existe déjà sur ce compte : modifie-la depuis l’historique.`);
    if (errs.length) { $('#form-err', form).innerHTML = errs.map(esc).join('<br>'); return; }
    store.upsertWeek(w, { propagate: !!(existing && form.propagate?.checked) });
    toast(existing ? 'Semaine mise à jour' : 'Semaine enregistrée');
    location.hash = existing ? '#historique' : '#dashboard';
  });
  $('#btn-del', form)?.addEventListener('click', () => {
    if (!confirm(`Supprimer définitivement la semaine du ${weekLabel(existing.date)} ?`)) return;
    store.deleteWeek(existing.id);
    toast('Semaine supprimée');
    location.hash = '#historique';
  });
}

// ================= ANALYSE =================
const A = { acc: 'all', a: '4w', b: 'prev4w', ca: {}, cb: {}, unit: 'month' };

function periodOptions(weeks) {
  const opts = [['all', 'Tout l’historique'], ['4w', '4 dernières semaines'], ['prev4w', '4 semaines d’avant'], ['12w', '12 dernières semaines'], ['prev12w', '12 semaines d’avant'], ['52w', '52 dernières semaines'], ['acc:demo', 'Compte démo'], ['acc:real', 'Compte réel']];
  const years = [...new Set(weeks.map((w) => w.date.slice(0, 4)))].sort().reverse();
  const quarters = [...new Set(weeks.map((w) => `${w.date.slice(0, 4)}-T${Math.ceil(+w.date.slice(5, 7) / 3)}`))].sort().reverse();
  const months = [...new Set(weeks.map((w) => w.date.slice(0, 7)))].sort().reverse();
  years.forEach((y) => opts.push(['y:' + y, 'Année ' + y]));
  quarters.forEach((q) => opts.push(['q:' + q, q.replace('-', ' ')]));
  months.forEach((mo) => opts.push(['m:' + mo, periodLabel(mo, 'month')]));
  opts.push(['custom', 'Dates personnalisées…']);
  return opts;
}

function renderAnalyse(view) {
  const all = byAccount(store.weeks, A.acc);
  const accSeg = `<div class="filters"><div class="tabsel" id="an-acc">${[['all', 'Tous'], ['demo', 'Démo'], ['real', 'Réel']].map(([v, l]) => `<button data-v="${v}" class="${v === A.acc ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
  if (!store.weeks.length) { view.innerHTML = `<div class="empty">Saisis des semaines pour voir l’analyse.</div>`; return; }
  const opts = periodOptions(all);
  const sel = (k) => `<select data-k="${k}">${opts.map(([v, l]) => `<option value="${v}" ${A[k] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="custom-range" ${A[k] === 'custom' ? '' : 'hidden'}><input type="date" data-c="${k}" data-e="from" value="${A['c' + k].from || ''}"><input type="date" data-c="${k}" data-e="to" value="${A['c' + k].to || ''}"></div>`;
  const wa = byPeriod(all, A.a, A.ca), wb = byPeriod(all, A.b, A.cb);
  const ma = compute(wa), mb = compute(wb), mAll = compute(all);

  let html = accSeg + `<h2>Comparer deux périodes</h2><div class="card">
    <div class="cmp-sel"><div class="a">${sel('a')}<div class="hint">${ma.n} sem.</div></div><div class="b">${sel('b')}<div class="hint">${mb.n} sem.</div></div></div>
    <div class="chart" id="an-cmp"></div><div class="legend"><span><i style="background:${C.accent}"></i>Période A</span><span><i style="background:${C.blue}"></i>Période B</span><span>P&L cumulé</span></div>
    <div class="table-wrap" style="margin-top:12px">${compareTable(ma, mb)}</div></div>`;

  html += `<h2>Évolution par période</h2><div class="card">
    <div class="tabsel" id="an-unit" style="margin:-4px 0 10px">${[['week', 'Semaine'], ['month', 'Mois'], ['quarter', 'Trimestre'], ['year', 'Année']].map(([v, l]) => `<button data-v="${v}" class="${v === A.unit ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="table-wrap">${evolutionTable(all, A.unit)}</div></div>`;

  html += `<h2>Graphiques (tout l’historique)</h2>` + CHARTS.filter((c) => c.id !== 'chart_tv').map((c) => `<div class="card"><div class="card-t">${c.label}<small>${chartSub(c.id)}</small></div><div class="chart" id="an-${c.id}"></div>${c.id === 'chart_rates' ? legendRates() : ''}</div>`).join('');

  html += `<h2>Tous les indicateurs (tout l’historique)</h2>`;
  const groups = [...new Set(INDICATORS.map((i) => i.group))];
  for (const g of groups) html += `<div class="card"><div class="card-t">${g}</div><div class="grid" style="margin:0">${INDICATORS.filter((i) => i.group === g).map((i) => kpiTile(i, mAll)).join('')}</div></div>`;
  view.innerHTML = html;

  // Courbe comparative
  const cumA = [], cumB = [];
  wa.reduce((s, w) => (cumA.push(s + w.pnl), s + w.pnl), 0);
  wb.reduce((s, w) => (cumB.push(s + w.pnl), s + w.pnl), 0);
  const len = Math.max(cumA.length, cumB.length);
  lineChart($('#an-cmp', view), { labels: Array.from({ length: len }, (_, i) => `Semaine ${i + 1}`), series: [
    { name: 'A', color: C.accent, values: Array.from({ length: len }, (_, i) => cumA[i] ?? null) },
    { name: 'B', color: C.blue, values: Array.from({ length: len }, (_, i) => cumB[i] ?? null) }], fmtY: (v) => fmt.money(v).replace(/,00 /, ' '), tipFmt: (v) => fmt.money(v, true) });
  CHARTS.filter((c) => c.id !== 'chart_tv').forEach((c) => drawChart(c.id, $('#an-' + c.id, view), mAll));

  $('#an-acc', view).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { A.acc = b.dataset.v; route(); } });
  $('#an-unit', view).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { A.unit = b.dataset.v; route(); } });
  $$('select[data-k]', view).forEach((s) => s.addEventListener('change', () => { A[s.dataset.k] = s.value; route(); }));
  $$('input[data-c]', view).forEach((i) => i.addEventListener('change', () => { A['c' + i.dataset.c][i.dataset.e] = i.value; route(); }));
}

function compareTable(ma, mb) {
  if (!ma.n && !mb.n) return '<div class="hint">Aucune donnée sur ces périodes.</div>';
  let rows = '';
  for (const ind of INDICATORS) {
    const va = ma.n ? ind.get(ma) : null, vb = mb.n ? ind.get(mb) : null;
    if ((va === null || va === undefined) && (vb === null || vb === undefined)) continue;
    let delta = '', dc = '';
    if (typeof va === 'number' && typeof vb === 'number' && isFinite(va) && isFinite(vb)) {
      const d = va - vb;
      const isPct = ind.f === 'pct' || ind.f === 'pctS';
      const isMoney = ind.f === 'money' || ind.f === 'moneyS';
      delta = isPct ? `${d > 0 ? '+' : ''}${fmt.num(d * 100, 1)} pts` : isMoney ? fmt.money(d, true) : `${d > 0 ? '+' : ''}${fmt.num(d, ind.f === 'int' || ind.f === 'weeks' ? 0 : 2)}`;
      if (ind.better && Math.abs(d) > 1e-9) dc = (d > 0) === (ind.better > 0) ? 'good' : 'bad';
    }
    rows += `<tr><td>${esc(ind.label)}</td><td class="${ma.n ? cls(ind.good(ma)) : ''}">${ma.n ? formatValue(ind, ma) : '—'}</td><td class="${mb.n ? cls(ind.good(mb)) : ''}">${mb.n ? formatValue(ind, mb) : '—'}</td><td><span class="delta ${dc}">${delta || '—'}</span></td></tr>`;
  }
  return `<table><thead><tr><th>Indicateur</th><th style="color:${C.accent}">A</th><th style="color:${C.blue}">B</th><th>A − B</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function evolutionTable(weeks, unit) {
  const g = groupBy(weeks, unit).reverse();
  if (!g.length) return '<div class="hint">Aucune donnée.</div>';
  const c = (v) => (v > 0 ? 'good' : v < 0 ? 'bad' : '');
  const th = store.settings.disciplineThreshold;
  return `<table><thead><tr><th>Période</th><th>P&L</th><th>Rend.</th><th>Trades</th><th>Win rate</th><th>P&L/trade</th><th>Discipline</th><th>Sem. vertes</th><th>DD max</th></tr></thead><tbody>
    ${g.map(({ label, m }) => `<tr><td>${label}</td><td class="${c(m.totalPnl)}">${fmt.money(m.totalPnl, true)}</td><td class="${c(m.twr)}">${fmt.pct(m.twr, true)}</td><td>${m.trades}</td>
      <td class="${m.winRate === null ? '' : m.winRate >= 0.5 ? 'good' : 'bad'}">${fmt.pct(m.winRate)}</td><td class="${c(m.avgTrade)}">${fmt.money(m.avgTrade, true)}</td>
      <td class="${m.discipline === null ? '' : m.discipline >= th ? 'good' : 'bad'}">${fmt.pct(m.discipline)}</td><td>${m.greenWeeks}/${m.n}</td><td class="${m.maxDD < 0 ? 'bad' : ''}">${fmt.pct(m.maxDD)}</td></tr>`).join('')}
  </tbody></table>`;
}

// ================= ACTUALITÉS =================
const N = { cat: 'Toutes', sent: 'all', data: null, err: null };

async function loadNews(force) {
  if (N.data && !force) return;
  try {
    // Dans l'appli Android (widget), les news peuvent venir du pont natif
    if (window.TJBridge?.fetchNews) N.data = JSON.parse(await window.TJBridge.fetchNews());
    else {
      const r = await fetch('news.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      N.data = await r.json();
    }
    // Recalcule le sentiment côté appli (mêmes règles que le script)
    N.data.items.forEach((it) => Object.assign(it, analyze(`${it.title} ${it.summary || ''}`)));
    N.err = null;
  } catch (e) { N.err = e.message; }
}

async function renderNews(view) {
  view.innerHTML = '<div class="empty">Chargement des actualités…</div>';
  await loadNews();
  if ($('#view-news').hidden) return;
  const s = store.settings;
  let html = '';
  if (N.err || !N.data) {
    html += `<div class="card"><b>Actualités indisponibles</b><p class="hint">Le fichier des news n’a pas pu être chargé (${esc(N.err)}). Il est mis à jour automatiquement toutes les heures une fois l’appli en ligne.</p></div>`;
  } else {
    // Les news neutres ne sont pas affichées : seules les haussières et les baissières comptent
    const items = N.data.items.filter((i) => i.sentiment !== 'neutral');
    const bull = items.filter((i) => i.sentiment === 'bull').length, bear = items.length - bull;
    const net = bull - bear;
    const overall = net > 1 ? ['up', 'Plutôt haussier'] : net < -1 ? ['down', 'Plutôt baissier'] : ['flat', 'Équilibré'];
    const age = Math.round((Date.now() - new Date(N.data.generatedAt)) / 60000);
    html += `<div class="hero" style="margin-bottom:22px"><div class="lbl" style="display:flex;justify-content:space-between">Sentiment · ${esc(s.symbolLabel || 'S&P 500')}<button id="news-refresh" class="tabsel" style="background:none;border:0;color:var(--accent);font:inherit;font-size:11px;letter-spacing:.08em;cursor:pointer;padding:0">ACTUALISER</button></div>
      <div class="verdict ${overall[0]}">${overall[1]}</div>
      <div class="gauge"><div style="flex:${bull};background:var(--good-text)"></div><div style="flex:${bear};background:var(--bad-text)"></div></div>
      <div class="legend"><span><i style="background:var(--good-text)"></i>${bull} haussières</span><span><i style="background:var(--bad-text)"></i>${bear} baissières</span></div>
      <p class="hint" style="margin:10px 0 0">Il y a ${age < 60 ? age + ' min' : Math.round(age / 60) + ' h'} · analyse par mots-clés, indicative.</p></div>`;
    const cats = ['Toutes', ...new Set(items.map((i) => i.category))];
    html += `<div class="chips" id="n-sent">${[['all', 'Toutes'], ['bull', 'Haussières'], ['bear', 'Baissières']].map(([v, l]) => `<button data-v="${v}" class="${N.sent === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    html += `<div class="chips" id="n-cat">${cats.map((c) => `<button data-v="${esc(c)}" class="${N.cat === c ? 'on' : ''}">${esc(c)}</button>`).join('')}</div>`;
    const list = items.filter((i) => (N.cat === 'Toutes' || i.category === N.cat) && (N.sent === 'all' || i.sentiment === N.sent));
    html += list.length ? `<div class="list">${list.map((i) => `<a class="news ${i.sentiment}" href="${esc(i.link)}" target="_blank" rel="noopener"><div class="n-t">${esc(i.title)}</div>
      <div class="n-m"><span class="n-s">${i.sentiment === 'bull' ? 'Haussier' : 'Baissier'}</span><span>${esc(i.category)}</span><span>${esc(i.source || '')}</span><span>${timeAgo(i.date)}</span></div></a>`).join('')}</div>` : '<div class="empty">Aucune news pour ce filtre.</div>';
  }
  if (s.newsTv) html += `<h2>Calendrier économique (US)</h2><div class="tv-embed" id="tv-cal"></div><h2>Fil TradingView · ${esc(s.symbol)}</h2><div class="tv-embed" id="tv-tl"></div>`;
  view.innerHTML = html;
  $('#news-refresh', view)?.addEventListener('click', async () => { N.data = null; await loadNews(true); route(); });
  $('#n-sent', view)?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { N.sent = b.dataset.v; route(); } });
  $('#n-cat', view)?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { N.cat = b.dataset.v; route(); } });
  if (s.newsTv) {
    tvWidget($('#tv-cal', view), 'events', { colorTheme: 'dark', isTransparent: true, width: '100%', height: 450, locale: 'fr', importanceFilter: '0,1', countryFilter: 'us' });
    tvWidget($('#tv-tl', view), 'timeline', { feedMode: 'symbol', symbol: s.symbol, colorTheme: 'dark', isTransparent: true, displayMode: 'regular', width: '100%', height: 500, locale: 'fr' });
  }
}
function timeAgo(d) {
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (isNaN(m)) return '';
  if (m < 60) return `il y a ${m} min`;
  if (m < 1440) return `il y a ${Math.round(m / 60)} h`;
  return `il y a ${Math.round(m / 1440)} j`;
}

// ================= PARAMÈTRES =================
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });

function renderSettings(view) {
  const s = store.settings;
  const toggle = (id, label, hint) => `<label class="toggle"><span>${esc(label)}${hint ? `<small>${esc(hint)}</small>` : ''}</span><input type="checkbox" data-ind="${id}" ${isVisible(id) ? 'checked' : ''}></label>`;
  const groups = [...new Set(INDICATORS.map((i) => i.group))];
  let html = `<h2>Indicateurs visibles sur l’accueil</h2>
    <div class="card"><div class="set-group">${toggle('insights', 'Points clés (résumé automatique)')}</div></div>
    ${groups.map((g) => `<div class="card"><div class="card-t">${g}</div>${INDICATORS.filter((i) => i.group === g && !HERO_IDS.has(i.id)).map((i) => toggle(i.id, i.label, i.hint)).join('')}</div>`).join('')}
    <div class="card"><div class="card-t">Graphiques</div>${CHARTS.map((c) => toggle(c.id, c.label)).join('')}</div>
    <div class="btn-row" style="margin-bottom:12px"><button class="btn secondary" id="ind-all">Tout afficher</button><button class="btn secondary" id="ind-def">Par défaut</button></div>

    <h2>Couleur secondaire</h2>
    <div class="card">
      <div class="swatches">${ACCENTS.map(([hex, name]) => `<button type="button" class="sw ${s.accent === hex ? 'on' : ''}" data-accent="${hex}" style="background:${hex}" aria-label="${esc(name)}" title="${esc(name)}"></button>`).join('')}</div>
      <div class="hint" style="margin-top:12px">${esc((ACCENTS.find(([h]) => h === s.accent) || ['', 'Personnalisée'])[1])} · appliquée à l’appli et aux widgets.</div>
    </div>

    <h2>Widget Résultats <small>appli Android</small></h2>
    <div class="card form">
      ${[0, 1, 2].map((i) => `<label class="f full">Case ${i + 1} (en bas, ${['à gauche', 'au milieu', 'à droite'][i]})<select data-cell="${i}">${WIDGET_CELLS.map((c) => `<option value="${c.id}" ${(s.widgetCells || [])[i] === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>`).join('')}
      <div class="hint full">Le widget se met à jour chaque fois que l’appli enregistre des données.</div>
    </div>

    <h2>Marché, TradingView et broker</h2>
    <div class="card form">
      <label class="f full">Symbole TradingView<input name="symbol" value="${esc(s.symbol)}" placeholder="ICMARKETS:US500"></label>
      <label class="f">Nom affiché<input name="symbolLabel" value="${esc(s.symbolLabel)}"></label>
      <label class="f">Devise<input name="currency" value="${esc(s.currency)}"></label>
      <label class="f full">Nom du broker<input name="brokerName" value="${esc(s.brokerName)}"></label>
      <label class="f full">Lien du broker (vide = TradingView)<input name="brokerUrl" type="url" value="${esc(s.brokerUrl)}" placeholder="https://…"></label>
      <div class="full"><div class="hint" style="margin-bottom:6px">Compte utilisé par défaut pour une nouvelle semaine</div>
        <div class="seg" data-set="defaultAccount">${[['demo', 'Démo'], ['real', 'Réel']].map(([v, l]) => `<button type="button" data-v="${v}" class="${s.defaultAccount === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <label class="f full">Seuil de discipline (%)<input name="disciplineThreshold" type="number" min="0" max="100" value="${Math.round(s.disciplineThreshold * 100)}"></label>
      <label class="check"><input type="checkbox" name="newsTv" ${s.newsTv ? 'checked' : ''}> Afficher le calendrier économique et le fil TradingView dans les news</label>
      <div class="btn-row"><button class="btn" id="save-set" type="button">Enregistrer</button><a class="btn secondary" style="text-align:center;text-decoration:none" href="${esc(tvUrl())}" target="_blank" rel="noopener">Tester le lien</a></div>
    </div>

    <h2>Widget Marché <small>appli Android</small></h2>
    <div class="card form">
      <label class="f full">Source du cours<select name="feedSymbol">
        ${[['ES=F', 'S&P 500 futures (ES=F) · presque 24 h/24, jusqu’à 10 min de retard'], ['^GSPC', 'Indice S&P 500 (^GSPC) · séance US seulement'], ['NQ=F', 'Nasdaq 100 futures (NQ=F)'], ['YM=F', 'Dow Jones futures (YM=F)']].map(([v, l]) => `<option value="${v}" ${s.feedSymbol === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f">Unité de temps<select name="chartTf">${TF.map(([v, l]) => `<option value="${v}" ${s.chartTf === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f">Actualisation auto<select name="autoRefresh">${[[0, 'Désactivée'], [15, '15 min'], [30, '30 min'], [60, '1 h']].map(([v, l]) => `<option value="${v}" ${+s.autoRefresh === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f">Échelle du temps<select name="chartTime">${[['tight', 'Serrée · plus de bougies'], ['normal', 'Normale'], ['wide', 'Aérée · moins de bougies']].map(([v, l]) => `<option value="${v}" ${s.chartTime === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f">Échelle des prix<select name="chartValue">${[['zoom', 'Zoomée'], ['normal', 'Normale'], ['wide', 'Large'], ['auto', 'Ajustée à la hauteur']].map(([v, l]) => `<option value="${v}" ${s.chartValue === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f full">TradingView s’ouvre en<select name="tvInterval">${TV_INTERVALS.map(([v, l]) => `<option value="${v}" ${s.tvInterval === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="check full"><input type="checkbox" name="chartGrid" ${s.chartGrid ? 'checked' : ''}> Grille légère derrière la courbe</label>
      <label class="check full"><input type="checkbox" name="chartPrev" ${s.chartPrev ? 'checked' : ''}> Ligne de la clôture précédente</label>
      <label class="check full"><input type="checkbox" name="chartFill" ${s.chartFill ? 'checked' : ''}> Dégradé sous la courbe</label>
      <label class="check full"><input type="checkbox" name="refreshOnUnlock" ${s.refreshOnUnlock ? 'checked' : ''}> Actualiser au déverrouillage du téléphone</label>
      <div class="hint full">La courbe garde toujours les mêmes proportions : un widget plus grand montre plus de bougies, et si le marché bouge trop pour la hauteur, les plus anciennes sont masquées plutôt que d’aplatir la courbe. « Ajustée à la hauteur » fait tenir toutes les bougies, quitte à l’aplatir.</div>
      <label class="f full">Écart avec ton broker (points)<input name="feedOffset" type="number" inputmode="decimal" step="any" value="${esc(s.feedOffset)}"></label>
      <div class="hint full">Cours affiché = source + écart. Compare une fois avec ${esc(s.symbolLabel)} sur TradingView et note la différence (ex. -70) pour que le prix colle à ton broker. Android limite l’actualisation automatique à 15 min minimum ; le bouton du widget actualise tout de suite.</div>
      <div class="btn-row"><button class="btn" id="save-mkt" type="button">Enregistrer</button></div>
    </div>

    ${syncSection()}

    <h2>Données</h2>
    <div class="card stack">
      <div class="hint">${store.weeks.length} semaine(s) enregistrée(s), stockées uniquement sur ce téléphone.</div>
      <label class="btn secondary" style="text-align:center">Importer (Excel .xlsx ou sauvegarde .json)<input type="file" id="imp" accept=".xlsx,.json,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></label>
      <button class="btn secondary" id="exp-json">Sauvegarder (.json)</button>
      <button class="btn secondary" id="exp-csv">Exporter en CSV (Excel)</button>
    </div>

    <h2>Application</h2>
    <div class="card stack">
      <button class="btn secondary" id="install" ${installPrompt ? '' : 'hidden'}>Installer l’appli sur l’écran d’accueil</button>
      <div class="hint">Raccourcis : appui long sur l’icône de l’appli → « ${esc(s.symbolLabel)} sur TradingView » ou « Nouvelle semaine ». Tu peux glisser ces raccourcis sur l’écran d’accueil.</div>
      ${window.TJBridge ? '' : `<a class="btn secondary" href="https://github.com/HaraldJager/trading-journal/releases/download/apk/trading-journal.apk">Télécharger l’appli Android (avec widget)</a>`}
      ${window.TJBridge?.appVersion ? `<button class="btn ${UPD.available ? '' : 'secondary'}" id="upd-btn">${UPD.available ? `Mettre à jour (build ${UPD.build})` : 'Rechercher une mise à jour'}</button>
      <div class="hint">Appli Android · build ${window.TJBridge.appVersion()}${UPD.available === false ? ' · à jour' : ''}</div>` : ''}
      <button class="btn danger" id="uninstall">Désinstaller et effacer toutes les données</button>
      <div class="hint">Version 1.8 · Données 100 % locales, aucun compte, aucun serveur.</div>
    </div>`;
  view.innerHTML = html;

  $$('input[data-ind]', view).forEach((i) => i.addEventListener('change', () => {
    store.setSettings({ hidden: { ...store.settings.hidden, [i.dataset.ind]: !i.checked } });
  }));
  $('#ind-all', view).addEventListener('click', () => { const h = {}; [...INDICATORS.map((i) => i.id), ...CHARTS.map((c) => c.id), 'insights'].forEach((id) => (h[id] = false)); store.setSettings({ hidden: h }); route(); });
  $('#ind-def', view).addEventListener('click', () => { store.setSettings({ hidden: {} }); route(); });
  $$('[data-accent]', view).forEach((b) => b.addEventListener('click', () => {
    applyAccent(b.dataset.accent);
    store.setSettings({ accent: b.dataset.accent });
    route();
  }));
  $$('[data-cell]', view).forEach((sel) => sel.addEventListener('change', () => {
    const cells = [...(store.settings.widgetCells || ['weekPnl', 'weekWinRate', 'weekWins'])];
    cells[+sel.dataset.cell] = sel.value;
    store.setSettings({ widgetCells: cells });
    toast('Widget Résultats mis à jour');
  }));
  $('[data-set="defaultAccount"]', view).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { store.setSettings({ defaultAccount: b.dataset.v }); route(); } });
  $('#save-set', view).addEventListener('click', () => {
    const g = (n) => $(`[name="${n}"]`, view);
    store.setSettings({
      symbol: g('symbol').value.trim().toUpperCase() || 'ICMARKETS:US500',
      symbolLabel: g('symbolLabel').value.trim() || g('symbol').value.split(':').pop(),
      currency: g('currency').value.trim() || '€',
      brokerName: g('brokerName').value.trim(),
      brokerUrl: g('brokerUrl').value.trim(),
      disciplineThreshold: Math.min(100, Math.max(0, +g('disciplineThreshold').value || 80)) / 100,
      newsTv: g('newsTv').checked,
    });
    refreshHeader();
    toast('Paramètres enregistrés');
    route();
  });
  $('#save-mkt', view).addEventListener('click', () => {
    const g = (n) => $(`[name="${n}"]`, view);
    store.setSettings({
      feedSymbol: g('feedSymbol').value, chartTf: g('chartTf').value, autoRefresh: +g('autoRefresh').value, feedOffset: +g('feedOffset').value || 0,
      chartTime: g('chartTime').value, chartValue: g('chartValue').value, tvInterval: g('tvInterval').value,
      chartGrid: g('chartGrid').checked, chartPrev: g('chartPrev').checked, chartFill: g('chartFill').checked, refreshOnUnlock: g('refreshOnUnlock').checked,
    });
    refreshHeader();
    toast('Widget Marché mis à jour');
  });
  bindSync(view);
  $('#imp', view).addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      if (f.name.toLowerCase().endsWith('.json')) {
        if (!confirm('Remplacer toutes les données actuelles par cette sauvegarde ?')) return;
        store.importJson(await f.text());
        toast('Sauvegarde restaurée');
      } else {
        const weeks = await readXlsx(f);
        if (!weeks.length) throw new Error('Aucune semaine trouvée dans l’onglet « Saisie hebdo ».');
        const acc = confirm(`${weeks.length} semaine(s) trouvée(s).\n\nOK = compte DÉMO, Annuler = compte RÉEL`) ? 'demo' : 'real';
        store.mergeWeeks(weeks.map((w) => ({ ...w, account: acc })));
        toast(`${weeks.length} semaine(s) importée(s)`);
      }
      route();
    } catch (err) { alert('Import impossible : ' + err.message); }
  });
  $('#exp-json', view).addEventListener('click', () => download(`trading-journal-${todayIso()}.json`, store.exportJson(), 'application/json'));
  $('#exp-csv', view).addEventListener('click', () => {
    const head = ['Début de semaine', 'Compte', 'Capital début', 'Apports nets', 'P&L net', 'Nb trades', 'Trades gagnants', 'Trades respectant le plan', 'Rendement (%)', 'Win rate (%)', 'P&L moyen / trade', 'Discipline (%)', 'Gains bruts', 'Pertes brutes', 'Meilleur trade', 'Pire trade', 'État mental', 'Notes'];
    const n = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
    const rows = store.weeks.map(weekRow).map((w) => [frDate(w.date), w.account === 'real' ? 'Réel' : 'Démo', w.capital, w.deposits, w.pnl, w.trades, w.wins, w.planOk, w.ret === null ? '' : round2(w.ret * 100), w.winRate === null ? '' : round2(w.winRate * 100), w.avgTrade === null ? '' : round2(w.avgTrade), w.discipline === null ? '' : round2(w.discipline * 100), w.grossWin, w.grossLoss, w.bestTrade, w.worstTrade, w.mood, `"${(w.note || '').replace(/"/g, '""')}"`].map((v, i) => (i < 2 || i === 17 ? v : n(v))).join(';'));
    download(`trading-journal-${todayIso()}.csv`, '\ufeff' + [head.join(';'), ...rows].join('\n'), 'text/csv');
  });
  $('#install', view).addEventListener('click', async () => { if (installPrompt) { installPrompt.prompt(); installPrompt = null; route(); } });
  $('#uninstall', view).addEventListener('click', uninstall);
  $('#upd-btn', view)?.addEventListener('click', async () => {
    if (UPD.available) return installUpdate();
    toast('Recherche…');
    await checkUpdate();
    toast(UPD.available ? `Build ${UPD.build} disponible` : UPD.available === false ? 'L’appli est à jour' : 'Vérification impossible (hors ligne ?)');
    route();
  });
}

function download(name, content, type) {
  // Dans l'appli Android, le fichier est écrit dans Téléchargements par le pont natif
  if (window.TJBridge?.saveFile) { toast(window.TJBridge.saveFile(name, content, type) ? `${name} enregistré dans Téléchargements` : 'Enregistrement impossible'); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function uninstall() {
  if (!confirm('Effacer TOUTES tes données de trading, les paramètres et les fichiers de l’appli ?\n\nPense à faire une sauvegarde .json avant si tu veux les garder.')) return;
  if (prompt('Pour confirmer, écris SUPPRIMER') !== 'SUPPRIMER') { toast('Désinstallation annulée'); return; }
  window.TJBridge?.clearWidget?.();
  await wipeEverything();
  // Appli Android : ouvre directement la fenêtre de désinstallation du système
  if (window.TJBridge?.uninstallApp) { window.TJBridge.uninstallApp(); document.body.innerHTML = '<div class="empty" style="padding-top:80px"><div class="mark"></div><p>Données effacées. Confirme la désinstallation dans la fenêtre d’Android.</p></div>'; return; }
  document.body.innerHTML = `<div class="empty" style="padding-top:80px"><div class="mark"></div>
    <h3 style="color:var(--text)">Toutes les données ont été effacées</h3>
    <p>Données, paramètres, cache et fichiers hors ligne de l’appli ont été supprimés de ce téléphone.</p>
    <p><b style="color:var(--text)">Dernière étape :</b> Android n’autorise pas une appli web à retirer elle-même son icône. Fais un appui long sur l’icône « Trading Journal » puis <b style="color:var(--text)">Désinstaller</b> (ou « Supprimer »).</p></div>`;
}

// ---------- Trades automatiques (cTrader) ----------
function syncSection() {
  const c = ct.cfg();
  let body;
  if (!ct.available()) {
    body = `<div class="hint">La récupération automatique des trades fonctionne dans l’appli Android : cTrader n’autorise pas la connexion depuis une simple page web.</div>`;
  } else if (!ct.connected()) {
    body = `<ol class="steps full">
        <li>Sur <a href="https://openapi.ctrader.com/apps" target="_blank" rel="noopener">openapi.ctrader.com</a>, connecte-toi avec ton identifiant cTrader (celui de ton compte IC Markets) et crée une application (gratuit).</li>
        <li>Dans « Redirect URIs » de cette application, ajoute exactement :<code class="redir">${ct.REDIRECT}</code><button type="button" class="mini" id="ct-copy">Copier</button></li>
        <li>Quand cTrader a validé l’application, ouvre « Credentials » et colle ici le Client ID et le Secret.</li></ol>
      <label class="f full">Client ID<input name="ctId" value="${esc(c.clientId || '')}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <label class="f full">Secret<input name="ctSecret" type="password" value="${esc(c.clientSecret || '')}" autocomplete="off"></label>
      <div class="btn-row"><button class="btn" id="ct-login" type="button">Se connecter à cTrader</button></div>
      <div class="hint full">Accès en lecture seule : l’appli lit tes trades fermés et ton solde, elle ne peut passer aucun ordre. Tout reste sur ce téléphone.</div>`;
  } else {
    const acc = c.accounts || [];
    body = `<label class="f full">Compte à suivre<select name="ctAccount"><option value="">Choisir…</option>${acc.map((a) => `<option value="${a.id}" ${a.id === c.accountId ? 'selected' : ''}>${esc(a.broker || 'cTrader')} · ${esc(a.login ?? a.id)} · ${a.isLive ? 'Réel' : 'Démo'}</option>`).join('')}</select></label>
      ${c.accountId ? `<div class="hint full">Trades enregistrés dans le compte <b>${c.journal === 'real' ? 'Réel' : 'Démo'}</b> du journal. ${c.lastSync ? 'Dernière synchro ' + timeAgo(c.lastSync) : 'Pas encore synchronisé'}${c.balance != null ? ' · solde ' + fmt.money(c.balance) : ''}.<br>Synchro automatique à l’ouverture de l’appli et toutes les 15 min tant qu’elle est ouverte. Les semaines se remplissent seules ; une semaine déjà saisie à la main n’est jamais remplacée.</div>` : `<div class="hint full">Choisis le compte dont les trades doivent remplir le journal.</div>`}
      <div class="btn-row"><button class="btn" id="ct-sync" type="button" ${c.accountId ? '' : 'disabled'}>Synchroniser maintenant</button><button class="btn secondary" id="ct-out" type="button">Déconnecter</button></div>`;
  }
  return `<h2>Trades automatiques <small>cTrader</small></h2><div class="card form">${body}</div>`;
}

function bindSync(view) {
  $('#ct-copy', view)?.addEventListener('click', () => { navigator.clipboard?.writeText(ct.REDIRECT).then(() => toast('Adresse copiée'), () => toast(ct.REDIRECT)); });
  $('#ct-login', view)?.addEventListener('click', () => {
    const id = $('[name="ctId"]', view).value.trim(), secret = $('[name="ctSecret"]', view).value.trim();
    if (!id || !secret) { toast('Colle le Client ID et le Secret de ton application cTrader'); return; }
    ct.saveCfg({ clientId: id, clientSecret: secret });
    location.href = ct.authUrl(id);
  });
  $('[name="ctAccount"]', view)?.addEventListener('change', (e) => { if (!e.target.value) return; ct.chooseAccount(e.target.value); route(); runSync(true); });
  $('#ct-sync', view)?.addEventListener('click', () => runSync(true));
  $('#ct-out', view)?.addEventListener('click', () => {
    if (!confirm('Se déconnecter de cTrader ? Les trades déjà récupérés restent dans le journal.')) return;
    ct.forget();
    toast('Déconnecté de cTrader');
    route();
  });
}

async function runSync(manual) {
  if (!ct.ready()) return;
  try {
    if (manual) toast('Synchronisation cTrader…');
    const r = await ct.syncNow((p) => { if (manual) toast(`Récupération de l’historique… ${Math.round(p * 100)} %`); });
    const pl = r.added > 1 ? 's' : '';
    if (manual || r.added) toast(r.added ? `${r.added} nouveau${r.added > 1 ? 'x' : ''} trade${pl} récupéré${pl}` : 'Trades déjà à jour');
    if (manual && r.skipped) setTimeout(() => toast(`${r.skipped} semaine(s) déjà saisie(s) à la main : non remplacée(s)`), 2800);
    ct.saveCfg({ lastError: null });
    if (manual || (r.added && ['', '#dashboard', '#historique', '#analyse'].includes(location.hash))) route();
  } catch (e) {
    ct.saveCfg({ lastError: e.message });
    if (manual) toast(e.message);
  }
}

// ---------- Mise à jour de l'appli Android (depuis les « Releases » GitHub) ----------
const UPD = { available: null, build: null, url: null };
async function checkUpdate() {
  try {
    const r = await fetch('https://api.github.com/repos/HaraldJager/trading-journal/releases/tags/apk', { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rel = await r.json();
    const build = +((rel.name || '').match(/build (\d+)/) || [])[1];
    const asset = (rel.assets || []).find((a) => a.name.endsWith('.apk'));
    if (!build || !asset) throw new Error('release incomplète');
    Object.assign(UPD, { build, url: asset.browser_download_url, available: build > window.TJBridge.appVersion() });
  } catch (e) { UPD.available = null; }
  return UPD;
}
function installUpdate() {
  if (!UPD.url) return;
  window.TJBridge.installUpdate(UPD.url);
}

// ---------- Widget Android (étape 2) : publie un résumé si l'appli tourne dans le conteneur Android ----------
// Cases du bas du widget Résultats : libellé court (majuscules), valeur, teinte
const WIDGET_CELLS = [
  { id: 'weekPnl', name: 'P&L de la dernière semaine', l: 'SEMAINE', get: (m) => [fmt.money(m.lastWeek?.pnl ?? null, true), m.lastWeek?.pnl] },
  { id: 'weekWinRate', name: 'Win rate de la dernière semaine', l: 'WR SEMAINE', get: (m) => [fmt.pct(m.lastWeek?.winRate ?? null)] },
  { id: 'wowPnl', name: 'Évolution vs semaine précédente', l: 'VS SEM. PRÉC.', get: (m) => [fmt.money(m.wowPnl ?? null, true), m.wowPnl] },
  { id: 'weekWins', name: 'Trades gagnants depuis lundi', l: 'GAGNANTS SEM.', get: (m, c) => [String(c.wins)] },
  { id: 'weekTrades', name: 'Trades depuis lundi', l: 'TRADES SEM.', get: (m, c) => [String(c.trades)] },
  { id: 'weekRet', name: 'Rendement de la dernière semaine', l: 'REND. SEM.', get: (m) => [fmt.pct(m.lastWeek?.ret ?? null, true), m.lastWeek?.ret] },
  { id: 'winRate', name: 'Win rate global', l: 'WIN RATE', get: (m) => [fmt.pct(m.winRate ?? null)] },
  { id: 'avgTrade', name: 'P&L moyen par trade', l: 'P&L / TRADE', get: (m) => [fmt.money(m.avgTrade ?? null, true), m.avgTrade] },
  { id: 'discipline', name: 'Discipline', l: 'DISCIPLINE', get: (m) => [fmt.pct(m.discipline ?? null)] },
  { id: 'mood', name: 'État mental (3 dernières semaines)', l: 'ÉTAT MENTAL', get: (m) => [m.mood == null ? '—' : m.mood.toFixed(1).replace('.', ',') + ' / 5'] },
  { id: 'totalPnl', name: 'P&L total', l: 'P&L TOTAL', get: (m) => [fmt.money(m.totalPnl ?? null, true), m.totalPnl] },
];

/** Semaine en cours (depuis lundi) : la semaine saisie si elle existe, sinon les trades récupérés automatiquement. */
function currentWeek(m, acc) {
  const monday = weekOfMs(Date.now());
  const w = m.weeks.find((x) => x.date === monday);
  if (w) return { wins: w.wins || 0, trades: w.trades || 0 };
  const t = store.trades.filter((x) => (acc === 'all' || x.account === acc) && weekOfMs(x.close) === monday);
  return { wins: t.filter((x) => x.net > 0).length, trades: t.length };
}

function publishWidget() {
  if (!window.TJBridge?.updateWidget) return;
  const s = store.settings;
  const m = compute(byAccount(store.weeks, s.defaultAccount));
  const cw = currentWeek(m, s.defaultAccount);
  const cells = (s.widgetCells || []).slice(0, 3).map((id) => {
    const c = WIDGET_CELLS.find((x) => x.id === id) || WIDGET_CELLS[0];
    const [v, n] = c.get(m, cw);
    return { l: c.l, v, tone: n > 0 ? 'good' : n < 0 ? 'bad' : '' };
  });
  const accent = validHex(s.accent) ? s.accent : '#f0a23a';
  window.TJBridge.updateWidget(JSON.stringify({
    symbol: s.symbol, label: s.symbolLabel, url: brokerUrl(), currency: s.currency,
    capital: m.capitalNow ?? null, lastPnl: m.lastWeek?.pnl ?? null, lastDate: m.lastWeek?.date ?? null, weekWinRate: m.lastWeek?.winRate ?? null, wowPnl: m.wowPnl ?? null,
    totalPnl: m.totalPnl ?? null, winRate: m.winRate ?? null, discipline: m.discipline ?? null, account: s.defaultAccount,
    cells, accent, accentDeep: deep(accent),
    chartTime: s.chartTime, chartValue: s.chartValue, chartGrid: !!s.chartGrid, chartPrev: !!s.chartPrev, chartFill: !!s.chartFill,
    tvInterval: s.tvInterval || 'auto', refreshOnUnlock: !!s.refreshOnUnlock,
    tvUrl: tvUrl(), feedSymbol: s.feedSymbol, feedOffset: +s.feedOffset || 0, chartTf: s.chartTf, autoRefresh: +s.autoRefresh || 0,
  }));
}
store.onChange(publishWidget);

// ---------- Démarrage ----------
applyAccent(store.settings.accent);
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
refreshHeader();
publishWidget();
const ctRedirect = ct.handleRedirect(); // retour de la page de connexion cTrader (?code=…)
route();
ctRedirect.then((acc) => {
  if (acc === null) return;
  toast(acc.length === 1 ? 'Connecté à cTrader' : 'Connecté : choisis le compte à suivre');
  route();
  if (ct.ready()) runSync(true);
}).catch((e) => { toast('Connexion cTrader : ' + e.message); route(); });
// Synchro automatique : au démarrage, au retour dans l'appli et toutes les 15 min
if (ct.ready()) setTimeout(() => runSync(false), 1500);
setInterval(() => { if (document.visibilityState === 'visible') runSync(false); }, 15 * 60000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - (ct.cfg().lastSync || 0) > 5 * 60000) runSync(false); });
// Appli Android : vérifie au démarrage si une nouvelle version est publiée
if (window.TJBridge?.appVersion) checkUpdate().then(() => { if (UPD.available && (location.hash || '#dashboard') === '#dashboard') route(); });
