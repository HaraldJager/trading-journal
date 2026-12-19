// Calculs : reprend les formules de l'Excel + indicateurs avancés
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
    discipline: div(w.planOk, w.trades),   // Discipline = trades respectant le plan / trades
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
  m.planOk = sum(weeks.map((w) => w.planOk));
  m.winRate = div(m.wins, m.trades);
  m.avgTrade = div(m.totalPnl, m.trades);
  m.discipline = div(m.planOk, m.trades);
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
  const moods = weeks.map((w) => w.mood).filter((v) => v !== null);
  m.mood = mean(moods);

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
  return m;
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
export function weekLabel(dateStr) {
  const [y, mo, da] = dateStr.split('-');
  return `S${isoWeek(dateStr)} · ${da}/${mo}/${y.slice(2)}`;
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
  { id: 'mood', group: 'Discipline', label: 'État mental moyen (1-5)', get: (m) => m.mood, f: 'num1', good: (m) => (m.mood == null ? null : m.mood >= 3), better: 1 },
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
  { id: 'chart_tv', label: 'Cours en direct (TradingView)' },
];

// Indicateurs affichés par défaut sur le dashboard (les autres sont masqués mais activables)
export const DEFAULT_VISIBLE = new Set(['insights', 'capitalNow', 'totalPnl', 'twr', 'lastPnl', 'winRate', 'avgTrade', 'discipline', 'greenWeeksRate', 'maxDD', 'streak', 'best', 'worst', 'weekProfitFactor', 'sharpe',
  'chart_equity', 'chart_weekly', 'chart_monthly', 'chart_drawdown', 'chart_rates', 'chart_tv']);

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
    case 'weeks': return v == null ? '—' : `${v} sem.`;
    case 'streak': { if (v == null) return '—'; if (v === 0) return '0'; const a = Math.abs(v); return `${a} ${v > 0 ? 'verte' : 'rouge'}${a > 1 ? 's' : ''}`; }
    default: return fmt.num(v);
  }
}
