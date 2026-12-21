// Calculs : formules de l'Excel, indicateurs avancés, filtres de période, catalogue des indicateurs et mise en forme
import { store } from './store.js';

const sum = (a) => a.reduce((s, v) => s + v, 0);
const mean = (a) => (a.length ? sum(a) / a.length : null);
const std = (a) => {
  if (a.length < 2) return null;
  const m = mean(a);
  return Math.sqrt(sum(a.map((v) => (v - m) ** 2)) / (a.length - 1));
};
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const k = Math.floor(s.length / 2);
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
};
const div = (a, b) => (b ? a / b : null);

// Valeurs par semaine (colonnes calculées de l'Excel)
export function weekRow(w) {
  const base = w.capital + w.deposits;
  return {
    ...w,
    ret: div(w.pnl, base),                 // Rendement (%) = P&L / (capital + apports)
    winRate: div(w.wins, w.trades),        // Win rate = gagnants / trades
    avgTrade: div(w.pnl, w.trades),        // P&L moyen / trade
    discipline: w.planOk === null || w.planOk === undefined ? null : div(w.planOk, w.trades), // Discipline = trades respectant le plan / trades
    capitalEnd: base + w.pnl,
  };
}

export function compute(weeksIn, threshold = store.settings.disciplineThreshold) {
  const weeks = [...weeksIn].sort((a, b) => a.date.localeCompare(b.date)).map(weekRow);
  const n = weeks.length;
  const m = { n, weeks };
  if (!n) return m;

  const pnls = weeks.map((w) => w.pnl);
  const rets = weeks.map((w) => w.ret ?? 0);
  m.totalPnl = sum(pnls);
  m.trades = sum(weeks.map((w) => w.trades));
  m.wins = sum(weeks.map((w) => w.wins));
  m.losses = m.trades - m.wins;
  const withPlan = weeks.filter((w) => w.planOk !== null && w.planOk !== undefined);
  m.planOk = sum(withPlan.map((w) => w.planOk));
  m.winRate = div(m.wins, m.trades);
  m.avgTrade = div(m.totalPnl, m.trades);
  m.discipline = div(m.planOk, sum(withPlan.map((w) => w.trades)));
  m.tradesPerWeek = m.trades / n;
  m.deposits = sum(weeks.map((w) => w.deposits));
  m.capitalStart = weeks[0].capital;
  m.capitalNow = weeks[n - 1].capitalEnd;
  m.lastWeek = weeks[n - 1];
  m.prevWeek = n > 1 ? weeks[n - 2] : null;

  // Rendement composé (indépendant des apports) et courbe d'indice
  let idx = 1, peak = 1, maxDD = 0;
  let cum = 0, peakCum = 0, maxDDEur = 0;
  m.curve = weeks.map((w, i) => {
    idx *= 1 + rets[i];
    peak = Math.max(peak, idx);
    const dd = idx / peak - 1;
    maxDD = Math.min(maxDD, dd);
    cum += w.pnl;
    peakCum = Math.max(peakCum, cum);
    maxDDEur = Math.min(maxDDEur, cum - peakCum);
    return { date: w.date, index: idx, dd, cum, equity: w.capitalEnd };
  });
  m.twr = idx - 1;
  m.maxDD = maxDD;
  m.currentDD = m.curve[n - 1].dd;
  m.maxDDEur = maxDDEur;
  m.avgRet = mean(rets);
  m.medianRet = median(rets);
  m.volRet = std(rets);
  m.sharpe = m.volRet ? (m.avgRet / m.volRet) * Math.sqrt(52) : null;
  const downside = rets.filter((r) => r < 0);
  const dDev = downside.length ? Math.sqrt(sum(downside.map((r) => r * r)) / rets.length) : null;
  m.sortino = dDev ? (m.avgRet / dDev) * Math.sqrt(52) : null;
  m.annualized = n >= 2 ? Math.pow(1 + m.twr, 52 / n) - 1 : null;
  m.calmar = m.annualized !== null && maxDD < 0 ? m.annualized / Math.abs(maxDD) : null;
  m.recovery = maxDDEur < 0 ? m.totalPnl / Math.abs(maxDDEur) : null;

  // Semaines
  const greenW = weeks.filter((w) => w.pnl > 0), redW = weeks.filter((w) => w.pnl < 0);
  m.greenWeeks = greenW.length;
  m.redWeeks = redW.length;
  m.greenWeeksRate = m.greenWeeks / n;
  m.best = weeks.reduce((a, b) => (b.pnl > a.pnl ? b : a));
  m.worst = weeks.reduce((a, b) => (b.pnl < a.pnl ? b : a));
  m.avgGreenWeek = mean(greenW.map((w) => w.pnl));
  m.avgRedWeek = mean(redW.map((w) => w.pnl));
  const gp = sum(greenW.map((w) => w.pnl)), gl = Math.abs(sum(redW.map((w) => w.pnl)));
  m.weekProfitFactor = gl ? gp / gl : (gp > 0 ? Infinity : null);

  // Séries de semaines gagnantes / perdantes
  let cur = 0, maxW = 0, maxL = 0;
  for (const w of weeks) {
    if (w.pnl > 0) cur = cur > 0 ? cur + 1 : 1;
    else if (w.pnl < 0) cur = cur < 0 ? cur - 1 : -1;
    else cur = 0;
    maxW = Math.max(maxW, cur);
    maxL = Math.min(maxL, cur);
  }
  m.streak = cur;
  m.maxWinStreak = maxW;
  m.maxLossStreak = Math.abs(maxL);

  // Champs optionnels (gains / pertes bruts, meilleur / pire trade)
  const withGross = weeks.filter((w) => w.grossWin !== null && w.grossLoss !== null);
  if (withGross.length) {
    const gW = sum(withGross.map((w) => w.grossWin));
    const gL = Math.abs(sum(withGross.map((w) => w.grossLoss)));
    const wins = sum(withGross.map((w) => w.wins));
    const losses = sum(withGross.map((w) => w.trades - w.wins));
    m.profitFactor = gL ? gW / gL : (gW > 0 ? Infinity : null);
    m.avgWin = div(gW, wins);
    m.avgLoss = losses ? -gL / losses : null;
    m.payoff = m.avgWin !== null && m.avgLoss ? m.avgWin / Math.abs(m.avgLoss) : null;
    const wr = div(wins, wins + losses);
    m.expectancy = wr !== null && m.avgWin !== null && m.avgLoss !== null ? wr * m.avgWin + (1 - wr) * m.avgLoss : null;
    m.kelly = wr !== null && m.payoff ? wr - (1 - wr) / m.payoff : null;
    m.breakevenWR = m.payoff ? 1 / (1 + m.payoff) : null;
  }
  const bests = weeks.map((w) => w.bestTrade).filter((v) => v !== null);
  const worsts = weeks.map((w) => w.worstTrade).filter((v) => v !== null);
  m.bestTrade = bests.length ? Math.max(...bests) : null;
  m.worstTrade = worsts.length ? Math.min(...worsts) : null;
  // État mental : moyenne pondérée des 3 dernières semaines renseignées (poids 3, 2, 1, la plus récente compte le plus)
  const moods = weeks.map((w) => w.mood).filter((v) => v !== null).slice(-3).reverse();
  const mw = [3, 2, 1].slice(0, moods.length);
  m.mood = moods.length ? sum(moods.map((v, i) => v * mw[i])) / sum(mw) : null;

  // Impact de la discipline
  const disc = weeks.filter((w) => w.discipline !== null);
  const hi = disc.filter((w) => w.discipline >= threshold), lo = disc.filter((w) => w.discipline < threshold);
  m.retDiscHigh = mean(hi.map((w) => w.ret ?? 0));
  m.retDiscLow = mean(lo.map((w) => w.ret ?? 0));
  m.pnlDiscHigh = mean(hi.map((w) => w.pnl));
  m.pnlDiscLow = mean(lo.map((w) => w.pnl));
  m.discCorr = corr(disc.map((w) => w.discipline), disc.map((w) => w.ret ?? 0));
  m.wrCorr = corr(disc.map((w) => w.winRate ?? 0), disc.map((w) => w.ret ?? 0));

  // Variation semaine vs semaine précédente
  if (m.prevWeek) m.wowPnl = m.lastWeek.pnl - m.prevWeek.pnl;

  // Détail par trade (trades récupérés automatiquement depuis cTrader) sur les mêmes semaines
  const keys = new Set(weeks.map((w) => w.date + '|' + w.account));
  const tl = store.trades.filter((t) => keys.has(tradeWeek(t) + '|' + t.account)).sort((a, b) => a.close - b.close);
  m.tradeList = tl;
  if (tl.length) tradeStats(m, tl);
  return m;
}

// Lundi (date locale) de la semaine d'un horodatage
export function weekOfMs(ms) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}
// Semaine d'un trade, mémorisée : compute() est appelé souvent (par mois, par période…)
const weekCache = new Map();
export const tradeWeek = (t) => { let w = weekCache.get(t.close); if (!w) weekCache.set(t.close, (w = weekOfMs(t.close))); return w; };

// ---------- Filtres ----------
export const byAccount = (weeks, acc) => (acc === 'all' ? weeks : weeks.filter((w) => w.account === acc));
/** Semaines d'une période : all, 4w, 12w, 26w, 52w, prev4w, prev12w, year, custom, y:2026, q:2026-T1, m:2026-03, acc:demo. */
export function byPeriod(weeks, key, custom) {
  if (!key || key === 'all') return weeks;
  const n = { '4w': 4, '12w': 12, '26w': 26, '52w': 52 }[key];
  if (n) return weeks.slice(-n);
  const p = { 'prev4w': [8, 4], 'prev12w': [24, 12] }[key];
  if (p) return weeks.slice(-p[0], -p[1] || undefined).slice(0, p[0] - p[1]);
  if (key === 'year') return weeks.filter((w) => w.date.startsWith(String(new Date().getFullYear())));
  if (key === 'custom') return weeks.filter((w) => (!custom?.from || w.date >= custom.from) && (!custom?.to || w.date <= custom.to));
  const [type, val] = key.split(':');
  if (type === 'y' || type === 'm') return weeks.filter((w) => w.date.startsWith(val));
  if (type === 'q') { const [y, q] = val.split('-T'); return weeks.filter((w) => w.date.startsWith(y) && Math.ceil(+w.date.slice(5, 7) / 3) === +q); }
  if (type === 'acc') return weeks.filter((w) => w.account === val);
  return weeks;
}

export const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
function tradeStats(m, tl) {
  const nets = tl.map((t) => t.net);
  const win = tl.filter((t) => t.net > 0), loss = tl.filter((t) => t.net < 0);
  const dur = (l) => mean(l.filter((t) => t.open).map((t) => (t.close - t.open) / 60000));
  m.tdCount = tl.length;
  m.avgDuration = dur(tl);
  m.avgDurWin = dur(win);
  m.avgDurLoss = dur(loss);
  m.medianTrade = median(nets);
  m.fees = sum(tl.map((t) => (t.fees || 0) + Math.min(0, t.swap || 0)));
  const side = (s) => { const l = tl.filter((t) => t.side === s); return { n: l.length, pnl: sum(l.map((t) => t.net)), wr: div(l.filter((t) => t.net > 0).length, l.length) }; };
  m.long = side('long');
  m.short = side('short');
  // Séries de trades
  let cur = 0, maxL = 0, maxW = 0;
  for (const v of nets) { cur = v > 0 ? (cur > 0 ? cur + 1 : 1) : v < 0 ? (cur < 0 ? cur - 1 : -1) : 0; maxW = Math.max(maxW, cur); maxL = Math.min(maxL, cur); }
  m.maxWinTrades = maxW;
  m.maxLossTrades = -maxL;
  // Par heure et par jour de clôture (heure du téléphone)
  m.byHour = Array.from({ length: 24 }, () => ({ pnl: 0, n: 0, w: 0 }));
  m.byDay = Array.from({ length: 7 }, () => ({ pnl: 0, n: 0, w: 0 }));
  tl.forEach((t) => {
    const d = new Date(t.open || t.close);
    for (const [arr, k] of [[m.byHour, d.getHours()], [m.byDay, d.getDay()]]) { arr[k].pnl += t.net; arr[k].n++; if (t.net > 0) arr[k].w++; }
  });
  const pick = (arr, better) => arr.reduce((b, x, i) => (x.n && (b < 0 || (better ? x.pnl > arr[b].pnl : x.pnl < arr[b].pnl)) ? i : b), -1);
  m.bestHour = pick(m.byHour, true); m.worstHour = pick(m.byHour, false);
  m.bestDay = pick(m.byDay, true); m.worstDay = pick(m.byDay, false);
}

export function fmtDuration(min) {
  if (min === null || min === undefined || isNaN(min)) return '—';
  if (min < 1) return Math.round(min * 60) + ' s';
  if (min < 60) return Math.round(min) + ' min';
  if (min < 1440) { const h = Math.floor(min / 60), r = Math.round(min % 60); return `${h} h ${String(r).padStart(2, '0')}`; }
  const d = Math.floor(min / 1440), h = Math.round((min % 1440) / 60); return `${d} j ${h} h`;
}

function corr(x, y) {
  if (x.length < 3) return null;
  const mx = mean(x), my = mean(y);
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < x.length; i++) { a += (x[i] - mx) * (y[i] - my); b += (x[i] - mx) ** 2; c += (y[i] - my) ** 2; }
  return b && c ? a / Math.sqrt(b * c) : null;
}

// Regroupement par mois / trimestre / année / semaine
export function groupBy(weeks, unit) {
  const key = (d) => {
    const [y, mo] = d.split('-').map(Number);
    if (unit === 'year') return `${y}`;
    if (unit === 'quarter') return `${y}-T${Math.ceil(mo / 3)}`;
    if (unit === 'month') return `${y}-${String(mo).padStart(2, '0')}`;
    return d;
  };
  const map = new Map();
  for (const w of weeks) {
    const k = key(w.date);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(w);
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, ws]) => ({ key: k, label: periodLabel(k, unit), m: compute(ws) }));
}

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export function periodLabel(k, unit) {
  if (unit === 'month') { const [y, mo] = k.split('-'); return `${MONTHS[+mo - 1]} ${y}`; }
  if (unit === 'quarter') return k.replace('-', ' ');
  if (unit === 'week') return weekLabel(k);
  return k;
}

export function isoWeek(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - firstThu) / 86400000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
}
// Dates toujours au format jour/mois/année
export function frDate(iso) {
  const [y, mo, da] = String(iso).slice(0, 10).split('-');
  return `${da}/${mo}/${y}`;
}
export function weekLabel(dateStr) {
  return `S${isoWeek(dateStr)} · ${frDate(dateStr)}`;
}

// ---------- Formatage ----------
const nf2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
export const fmt = {
  money: (v, sign = false) => (v === null || v === undefined || isNaN(v) ? '—' : (sign && v > 0 ? '+' : '') + nf2.format(v) + ' ' + store.settings.currency),
  pct: (v, sign = false) => (v === null || v === undefined || isNaN(v) ? '—' : (sign && v > 0 ? '+' : '') + nf1.format(v * 100) + ' %'),
  num: (v, d = 2) => (v === null || v === undefined || isNaN(v) ? '—' : v === Infinity ? '∞' : (d === 0 ? nf0 : d === 1 ? nf1 : nf2).format(v)),
  int: (v) => (v === null || v === undefined ? '—' : nf0.format(v)),
};

// ---------- Catalogue des indicateurs ----------
// good : true = vert, false = rouge, null = neutre. better : sens de l'amélioration pour les comparaisons.
const pos = (v) => (v === null || v === undefined ? null : v > 0 ? true : v < 0 ? false : null);
const above = (t) => (v) => (v === null || v === undefined ? null : v >= t);

export const INDICATORS = [
  // Résultats
  { id: 'capitalNow', group: 'Résultats', label: 'Capital actuel', get: (m) => m.capitalNow, f: 'money', good: (m) => pos(m.capitalNow - m.capitalStart - m.deposits), better: 1, hint: 'Capital en fin de dernière semaine' },
  { id: 'totalPnl', group: 'Résultats', label: 'P&L net total', get: (m) => m.totalPnl, f: 'moneyS', good: (m) => pos(m.totalPnl), better: 1 },
  { id: 'twr', group: 'Résultats', label: 'Rendement cumulé', get: (m) => m.twr, f: 'pctS', good: (m) => pos(m.twr), better: 1, hint: 'Rendements hebdo composés (hors apports)' },
  { id: 'lastPnl', group: 'Résultats', label: 'P&L dernière semaine', get: (m) => m.lastWeek?.pnl, f: 'moneyS', good: (m) => pos(m.lastWeek?.pnl), better: 1 },
  { id: 'lastRet', group: 'Résultats', label: 'Rendement dernière semaine', get: (m) => m.lastWeek?.ret, f: 'pctS', good: (m) => pos(m.lastWeek?.ret), better: 1 },
  { id: 'wowPnl', group: 'Résultats', label: 'Évolution vs semaine préc.', get: (m) => m.wowPnl, f: 'moneyS', good: (m) => pos(m.wowPnl), better: 1 },
  { id: 'avgRet', group: 'Résultats', label: 'Rendement hebdo moyen', get: (m) => m.avgRet, f: 'pctS', good: (m) => pos(m.avgRet), better: 1 },
  { id: 'medianRet', group: 'Résultats', label: 'Rendement hebdo médian', get: (m) => m.medianRet, f: 'pctS', good: (m) => pos(m.medianRet), better: 1 },
  { id: 'annualized', group: 'Résultats', label: 'Projection annuelle', get: (m) => m.annualized, f: 'pctS', good: (m) => pos(m.annualized), better: 1, hint: 'Si le rythme actuel continuait sur 52 semaines (peu fiable avec peu de semaines)' },
  { id: 'deposits', group: 'Résultats', label: 'Apports nets cumulés', get: (m) => m.deposits, f: 'money', good: () => null, better: 0 },
  // Trades
  { id: 'trades', group: 'Trades', label: 'Nombre de trades', get: (m) => m.trades, f: 'int', good: () => null, better: 0 },
  { id: 'tradesPerWeek', group: 'Trades', label: 'Trades / semaine', get: (m) => m.tradesPerWeek, f: 'num1', good: () => null, better: 0 },
  { id: 'winRate', group: 'Trades', label: 'Win rate', get: (m) => m.winRate, f: 'pct', good: (m) => (m.breakevenWR ? m.winRate >= m.breakevenWR : above(0.5)(m.winRate)), better: 1, hint: 'Vert si au-dessus du win rate d’équilibre (ou 50 % sans gains/pertes bruts)' },
  { id: 'avgTrade', group: 'Trades', label: 'P&L moyen / trade', get: (m) => m.avgTrade, f: 'moneyS', good: (m) => pos(m.avgTrade), better: 1 },
  { id: 'profitFactor', group: 'Trades', label: 'Profit factor (trades)', get: (m) => m.profitFactor, f: 'num', good: (m) => (m.profitFactor == null ? null : m.profitFactor >= 1), better: 1, hint: 'Gains bruts / pertes brutes. Nécessite les champs avancés.' },
  { id: 'avgWin', group: 'Trades', label: 'Gain moyen', get: (m) => m.avgWin, f: 'money', good: () => null, better: 1, hint: 'Nécessite les champs avancés.' },
  { id: 'avgLoss', group: 'Trades', label: 'Perte moyenne', get: (m) => m.avgLoss, f: 'money', good: () => null, better: 1, hint: 'Nécessite les champs avancés.' },
  { id: 'payoff', group: 'Trades', label: 'Ratio gain / perte', get: (m) => m.payoff, f: 'num', good: (m) => (m.payoff == null ? null : m.payoff >= 1), better: 1, hint: 'Gain moyen / perte moyenne' },
  { id: 'expectancy', group: 'Trades', label: 'Espérance / trade', get: (m) => m.expectancy, f: 'moneyS', good: (m) => pos(m.expectancy), better: 1 },
  { id: 'breakevenWR', group: 'Trades', label: 'Win rate d’équilibre', get: (m) => m.breakevenWR, f: 'pct', good: () => null, better: -1, hint: 'Win rate minimum pour ne pas perdre avec ton ratio gain/perte' },
  { id: 'kelly', group: 'Trades', label: 'Kelly (indicatif)', get: (m) => m.kelly, f: 'pct', good: (m) => pos(m.kelly), better: 1, hint: 'Part théorique du capital à risquer. Indicatif, ne pas appliquer tel quel.' },
  { id: 'bestTrade', group: 'Trades', label: 'Meilleur trade', get: (m) => m.bestTrade, f: 'moneyS', good: () => null, better: 1 },
  { id: 'worstTrade', group: 'Trades', label: 'Pire trade', get: (m) => m.worstTrade, f: 'moneyS', good: () => null, better: 1 },
  // Discipline
  { id: 'discipline', group: 'Discipline', label: 'Discipline', get: (m) => m.discipline, f: 'pct', good: (m) => above(store.settings.disciplineThreshold)(m.discipline), better: 1, hint: 'Trades respectant le plan / trades' },
  { id: 'discImpact', group: 'Discipline', label: 'Rendement semaines disciplinées', get: (m) => m.retDiscHigh, f: 'pctS', good: (m) => pos(m.retDiscHigh), better: 1, hint: 'Rendement moyen quand la discipline dépasse ton seuil' },
  { id: 'discImpactLow', group: 'Discipline', label: 'Rendement semaines indisciplinées', get: (m) => m.retDiscLow, f: 'pctS', good: (m) => pos(m.retDiscLow), better: 1 },
  { id: 'discCorr', group: 'Discipline', label: 'Corrélation discipline ↔ rendement', get: (m) => m.discCorr, f: 'num', good: (m) => pos(m.discCorr), better: 1, hint: 'De -1 à +1. Positif = plus tu respectes ton plan, plus tu gagnes.' },
  { id: 'mood', group: 'Discipline', label: 'État mental (3 dernières sem., 1-5)', get: (m) => m.mood, f: 'num1', good: (m) => (m.mood == null ? null : m.mood >= 3), better: 1 },
  // Régularité
  { id: 'greenWeeksRate', group: 'Régularité', label: 'Semaines gagnantes', get: (m) => m.greenWeeksRate, f: 'pct', good: (m) => above(0.5)(m.greenWeeksRate), better: 1, sub: (m) => `${m.greenWeeks} vertes / ${m.redWeeks} rouges` },
  { id: 'streak', group: 'Régularité', label: 'Série en cours', get: (m) => m.streak, f: 'streak', good: (m) => pos(m.streak), better: 1 },
  { id: 'maxWinStreak', group: 'Régularité', label: 'Plus longue série gagnante', get: (m) => m.maxWinStreak, f: 'weeks', good: () => null, better: 1 },
  { id: 'maxLossStreak', group: 'Régularité', label: 'Plus longue série perdante', get: (m) => m.maxLossStreak, f: 'weeks', good: () => null, better: -1 },
  { id: 'best', group: 'Régularité', label: 'Meilleure semaine', get: (m) => m.best?.pnl, f: 'moneyS', good: (m) => pos(m.best?.pnl), better: 1, sub: (m) => m.best && weekLabel(m.best.date) },
  { id: 'worst', group: 'Régularité', label: 'Pire semaine', get: (m) => m.worst?.pnl, f: 'moneyS', good: (m) => pos(m.worst?.pnl), better: 1, sub: (m) => m.worst && weekLabel(m.worst.date) },
  { id: 'avgGreenWeek', group: 'Régularité', label: 'Semaine verte moyenne', get: (m) => m.avgGreenWeek, f: 'moneyS', good: () => null, better: 1 },
  { id: 'avgRedWeek', group: 'Régularité', label: 'Semaine rouge moyenne', get: (m) => m.avgRedWeek, f: 'moneyS', good: () => null, better: 1 },
  { id: 'weekProfitFactor', group: 'Régularité', label: 'Profit factor (semaines)', get: (m) => m.weekProfitFactor, f: 'num', good: (m) => (m.weekProfitFactor == null ? null : m.weekProfitFactor >= 1), better: 1, hint: 'Somme des semaines vertes / somme des semaines rouges' },
  // Détail des trades (cTrader)
  { id: 'avgDuration', group: 'Détail des trades', label: 'Durée moyenne d’un trade', get: (m) => m.avgDuration, f: 'dur', good: () => null, better: 0, hint: 'Calculée sur les trades récupérés de cTrader' },
  { id: 'avgDurWin', group: 'Détail des trades', label: 'Durée moyenne des gagnants', get: (m) => m.avgDurWin, f: 'dur', good: () => null, better: 0 },
  { id: 'avgDurLoss', group: 'Détail des trades', label: 'Durée moyenne des perdants', get: (m) => m.avgDurLoss, f: 'dur', good: (m) => (m.avgDurLoss == null || m.avgDurWin == null ? null : m.avgDurLoss <= m.avgDurWin), better: -1, hint: 'Vert si tu coupes tes pertes plus vite que tu ne laisses courir tes gains' },
  { id: 'medianTrade', group: 'Détail des trades', label: 'Trade médian', get: (m) => m.medianTrade, f: 'moneyS', good: (m) => pos(m.medianTrade), better: 1, hint: 'La moitié des trades fait mieux, l’autre moitié moins bien' },
  { id: 'longPnl', group: 'Détail des trades', label: 'Achats : P&L', get: (m) => m.long?.pnl, f: 'moneyS', good: (m) => pos(m.long?.pnl), better: 1, sub: (m) => m.long && `${m.long.n} trades · WR ${fmt.pct(m.long.wr)}` },
  { id: 'shortPnl', group: 'Détail des trades', label: 'Ventes : P&L', get: (m) => m.short?.pnl, f: 'moneyS', good: (m) => pos(m.short?.pnl), better: 1, sub: (m) => m.short && `${m.short.n} trades · WR ${fmt.pct(m.short.wr)}` },
  { id: 'bestHour', group: 'Détail des trades', label: 'Meilleure heure', get: (m) => (m.bestHour >= 0 ? `${m.bestHour} h` : null), f: 'text', good: () => null, better: 0, sub: (m) => m.bestHour >= 0 && fmt.money(m.byHour[m.bestHour].pnl, true), hint: 'Heure d’ouverture des trades (heure du téléphone)' },
  { id: 'worstHour', group: 'Détail des trades', label: 'Pire heure', get: (m) => (m.worstHour >= 0 ? `${m.worstHour} h` : null), f: 'text', good: () => null, better: 0, sub: (m) => m.worstHour >= 0 && fmt.money(m.byHour[m.worstHour].pnl, true) },
  { id: 'bestDay', group: 'Détail des trades', label: 'Meilleur jour', get: (m) => (m.bestDay >= 0 ? DAYS[m.bestDay] : null), f: 'text', good: () => null, better: 0, sub: (m) => m.bestDay >= 0 && fmt.money(m.byDay[m.bestDay].pnl, true) },
  { id: 'worstDay', group: 'Détail des trades', label: 'Pire jour', get: (m) => (m.worstDay >= 0 ? DAYS[m.worstDay] : null), f: 'text', good: () => null, better: 0, sub: (m) => m.worstDay >= 0 && fmt.money(m.byDay[m.worstDay].pnl, true) },
  { id: 'maxLossTrades', group: 'Détail des trades', label: 'Plus longue série de trades perdants', get: (m) => m.maxLossTrades, f: 'int', good: () => null, better: -1 },
  { id: 'fees', group: 'Détail des trades', label: 'Frais payés', get: (m) => m.fees, f: 'money', good: () => null, better: 1, hint: 'Commissions, frais de conversion et swaps payés' },
  // Risque
  { id: 'maxDD', group: 'Risque', label: 'Drawdown max', get: (m) => m.maxDD, f: 'pct', good: (m) => m.maxDD > -0.1, better: 1, hint: 'Plus forte baisse depuis un sommet (rendements composés). Vert si moins de 10 %.' },
  { id: 'maxDDEur', group: 'Risque', label: 'Drawdown max (€)', get: (m) => m.maxDDEur, f: 'money', good: () => null, better: 1 },
  { id: 'currentDD', group: 'Risque', label: 'Drawdown actuel', get: (m) => m.currentDD, f: 'pct', good: (m) => m.currentDD >= -0.0001, better: 1 },
  { id: 'volRet', group: 'Risque', label: 'Volatilité hebdo', get: (m) => m.volRet, f: 'pct', good: () => null, better: -1, hint: 'Écart-type des rendements hebdomadaires' },
  { id: 'sharpe', group: 'Risque', label: 'Ratio de Sharpe (annualisé)', get: (m) => m.sharpe, f: 'num', good: (m) => (m.sharpe == null ? null : m.sharpe >= 1), better: 1, hint: 'Rendement / volatilité. Au-dessus de 1 = bon.' },
  { id: 'sortino', group: 'Risque', label: 'Ratio de Sortino', get: (m) => m.sortino, f: 'num', good: (m) => (m.sortino == null ? null : m.sortino >= 1), better: 1, hint: 'Comme Sharpe mais ne pénalise que les baisses' },
  { id: 'calmar', group: 'Risque', label: 'Ratio de Calmar', get: (m) => m.calmar, f: 'num', good: (m) => (m.calmar == null ? null : m.calmar >= 1), better: 1, hint: 'Projection annuelle / drawdown max' },
  { id: 'recovery', group: 'Risque', label: 'Facteur de récupération', get: (m) => m.recovery, f: 'num', good: (m) => (m.recovery == null ? null : m.recovery >= 1), better: 1, hint: 'P&L total / drawdown max en €' },
];

export const CHARTS = [
  { id: 'chart_equity', label: 'Courbe du capital' },
  { id: 'chart_weekly', label: 'P&L par semaine' },
  { id: 'chart_monthly', label: 'P&L par mois' },
  { id: 'chart_drawdown', label: 'Drawdown' },
  { id: 'chart_rates', label: 'Win rate et discipline' },
  { id: 'chart_dist', label: 'Répartition des rendements' },
  { id: 'chart_scatter', label: 'Discipline vs rendement' },
  { id: 'chart_hours', label: 'P&L par heure' },
  { id: 'chart_days', label: 'P&L par jour de la semaine' },
  { id: 'chart_tv', label: 'Cours en direct (TradingView)' },
];

// Indicateurs affichés par défaut sur le dashboard (les autres sont masqués mais activables)
export const DEFAULT_VISIBLE = new Set(['insights', 'capitalNow', 'totalPnl', 'twr', 'lastPnl', 'winRate', 'avgTrade', 'discipline', 'maxDD', 'weekProfitFactor',
  'chart_weekly', 'chart_monthly']);

export function isVisible(id) {
  const h = store.settings.hidden;
  if (id in h) return !h[id];
  return DEFAULT_VISIBLE.has(id);
}

export function formatValue(ind, m) {
  const v = ind.get(m);
  switch (ind.f) {
    case 'money': return fmt.money(v);
    case 'moneyS': return fmt.money(v, true);
    case 'pct': return fmt.pct(v);
    case 'pctS': return fmt.pct(v, true);
    case 'int': return fmt.int(v);
    case 'num1': return fmt.num(v, 1);
    case 'dur': return fmtDuration(v);
    case 'text': return v ?? '—';
    case 'weeks': return v == null ? '—' : `${v} sem.`;
    case 'streak': { if (v == null) return '—'; if (v === 0) return '0'; const a = Math.abs(v); return `${a} ${v > 0 ? 'verte' : 'rouge'}${a > 1 ? 's' : ''}`; }
    default: return fmt.num(v);
  }
}
