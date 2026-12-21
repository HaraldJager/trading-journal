// Onglet Historique : semaines groupées par mois, et détail d'une semaine (#historique/<id>)
import { store } from '../store.js';
import { compute, weekRow, fmt, weekLabel, periodLabel, fmtDuration, DAYS, byAccount, tradeWeek } from '../metrics.js';
import { $, $$, esc, dir, tone, route, tabsel, onPick } from '../ui.js';
import { weekForm, bindForm } from './entry.js';
import { syncLine, bindSync } from '../sync.js';

let filter = 'all'; // compte affiché, gardé tant que l'appli est ouverte

export function renderHistorique(view, id) {
  if (id) {
    const w = store.weeks.find((x) => x.id === id);
    if (!w) { location.hash = '#historique'; return; }
    view.innerHTML = `<button class="back" onclick="location.hash='#historique'"><svg class="i"><use href="#i-back"/></svg>Historique</button><div class="card">${weekForm(w, true)}</div>${weekTrades(w)}`;
    bindForm(view, w);
    return;
  }
  const weeks = byAccount(store.weeks, filter).map(weekRow).reverse();
  let html = `<div class="filters">${tabsel('h-filter', [['all', 'Tous'], ['demo', 'Démo'], ['real', 'Réel']], filter)}</div>` + syncLine();
  if (!weeks.length) html += `<div class="empty">Aucune semaine.<br><a class="btn" href="#saisie">Ajouter une semaine</a></div>`;
  let month = '';
  for (const w of weeks) {
    const mk = w.date.slice(0, 7);
    if (mk !== month) {
      const mm = compute(weeks.filter((x) => x.date.startsWith(mk)));
      html += `${month ? '</div>' : ''}<h2><span>${periodLabel(mk, 'month')}</span><span class="${dir(mm.totalPnl)}" style="letter-spacing:0">${fmt.money(mm.totalPnl, true)}</span></h2><div class="list">`;
      month = mk;
    }
    html += `<div class="wk ${tone(w.pnl)}" data-id="${w.id}">
      <div class="w-main"><div class="w-d">${weekLabel(w.date)}<span class="tag ${w.account}">${w.account === 'real' ? 'Réel' : 'Démo'}</span>${w.source === 'ctrader' ? '<span class="tag">auto</span>' : ''}</div>
      <div class="w-s">${w.trades} trades · WR ${fmt.pct(w.winRate)} · Discipline ${fmt.pct(w.discipline)}</div></div>
      <div class="w-p">${fmt.money(w.pnl, true)}<div class="w-s">${fmt.pct(w.ret, true)}</div></div></div>`;
  }
  if (month) html += '</div>';
  view.innerHTML = html;
  onPick($('#h-filter', view), (v) => { filter = v; route(); });
  $$('.wk', view).forEach((el) => el.addEventListener('click', () => (location.hash = '#historique/' + el.dataset.id)));
  bindSync(view);
}

// Trades d'une semaine (récupérés de cTrader)
const dayTime = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${DAYS[d.getDay()].slice(0, 3)}. ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
function weekTrades(w) {
  const tl = store.trades.filter((t) => t.account === w.account && tradeWeek(t) === w.date).sort((a, b) => a.close - b.close);
  if (!tl.length) return '';
  return `<h2><span>Trades de la semaine</span><span style="letter-spacing:0">${tl.length}</span></h2><div class="list">${tl.map((t) => `<div class="wk ${tone(t.net)}">
    <div class="w-main"><div class="w-d">${t.side === 'long' ? 'Achat' : 'Vente'} ${esc(t.symbol)}<span class="tag">${fmt.num(t.volume, t.volume % 1 ? 2 : 0)}</span></div>
    <div class="w-s">${dayTime(t.close)} · ${fmt.num(t.entry)} → ${fmt.num(t.exit)}${t.open ? ' · ' + fmtDuration((t.close - t.open) / 60000) : ''}</div></div>
    <div class="w-p">${fmt.money(t.net, true)}${t.fees ? `<div class="w-s">frais ${fmt.money(t.fees)}</div>` : ''}</div></div>`).join('')}</div>`;
}
