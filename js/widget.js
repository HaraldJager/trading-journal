// Widgets Android : résumé publié vers l'écran d'accueil à chaque enregistrement (lu par WidgetProvider / MarketWidget)
import { store } from './store.js';
import { compute, fmt, byAccount, tradeWeek, weekOfMs } from './metrics.js';
import { deep, valid as validHex, DEFAULT_ACCENT } from './theme.js';
import { tvUrl, brokerUrl } from './market.js';
import { canSendWidget, sendWidget } from './bridge.js';

// Cases du bas du widget Résultats : libellé court (majuscules), valeur, nombre qui donne la teinte
export const WIDGET_CELLS = [
  { id: 'weekPnl', name: 'P&L de la dernière semaine', l: 'SEMAINE', get: (m) => [fmt.money(m.lastWeek?.pnl ?? null, true), m.lastWeek?.pnl] },
  { id: 'weekWinRate', name: 'Win rate de la dernière semaine', l: 'WR SEMAINE', get: (m) => [fmt.pct(m.lastWeek?.winRate ?? null)] },
  { id: 'wowPnl', name: 'Évolution vs semaine précédente', l: 'VS SEM. PRÉC.', get: (m) => [fmt.money(m.wowPnl ?? null, true), m.wowPnl] },
  { id: 'weekWins', name: 'Trades gagnants depuis lundi', l: 'GAGNANTS SEM.', get: (m, c) => [String(c.wins)] },
  { id: 'weekPnlNow', name: 'P&L en cours depuis lundi', l: 'P&L EN COURS', get: (m, c) => [fmt.money(c.pnl, true), c.pnl] },
  { id: 'weekGoal', name: 'Objectif de la semaine', l: 'OBJECTIF SEM.', get: () => [goal() ? fmt.money(goal()) : '—'] },
  { id: 'goalLeft', name: 'Objectif restant (objectif − P&L depuis lundi)', l: 'RESTANT', get: (m, c) => goalLeft(c.pnl) },
  { id: 'weekTrades', name: 'Trades depuis lundi', l: 'TRADES SEM.', get: (m, c) => [String(c.trades)] },
  { id: 'weekRet', name: 'Rendement de la dernière semaine', l: 'REND. SEM.', get: (m) => [fmt.pct(m.lastWeek?.ret ?? null, true), m.lastWeek?.ret] },
  { id: 'winRate', name: 'Win rate global', l: 'WIN RATE', get: (m) => [fmt.pct(m.winRate ?? null)] },
  { id: 'avgTrade', name: 'P&L moyen par trade', l: 'P&L / TRADE', get: (m) => [fmt.money(m.avgTrade ?? null, true), m.avgTrade] },
  { id: 'discipline', name: 'Discipline', l: 'DISCIPLINE', get: (m) => [fmt.pct(m.discipline ?? null)] },
  { id: 'mood', name: 'État mental (3 dernières semaines)', l: 'ÉTAT MENTAL', get: (m) => [m.mood == null ? '—' : m.mood.toFixed(1).replace('.', ',') + ' / 5'] },
  { id: 'totalPnl', name: 'P&L total', l: 'P&L TOTAL', get: (m) => [fmt.money(m.totalPnl ?? null, true), m.totalPnl] },
];
export const DEFAULT_CELLS = ['weekPnl', 'weekWinRate', 'weekWins'];

// Objectif de P&L de la semaine (0 = non fixé) et ce qu'il reste à faire depuis lundi
const goal = () => Math.max(0, +store.settings.weekGoal || 0);
function goalLeft(pnl) {
  if (!goal()) return ['—'];
  const left = goal() - pnl;
  return left <= 0 ? ['Atteint', 1] : [fmt.money(left), pnl < 0 ? -1 : 0]; // rouge si la semaine est en perte
}

/** Semaine en cours (depuis lundi) : la semaine saisie si elle existe, sinon les trades récupérés automatiquement. */
function currentWeek(m, acc) {
  const monday = weekOfMs(Date.now());
  const w = m.weeks.find((x) => x.date === monday);
  if (w) return { wins: w.wins || 0, trades: w.trades || 0, pnl: w.pnl || 0 };
  const t = store.trades.filter((x) => (acc === 'all' || x.account === acc) && tradeWeek(x) === monday);
  return { wins: t.filter((x) => x.net > 0).length, trades: t.length, pnl: t.reduce((s, x) => s + x.net, 0) };
}

export function publishWidget() {
  if (!canSendWidget()) return;
  const s = store.settings;
  const m = compute(byAccount(store.weeks, s.defaultAccount));
  const cw = currentWeek(m, s.defaultAccount);
  const cells = (s.widgetCells || []).slice(0, 3).map((id) => {
    const c = WIDGET_CELLS.find((x) => x.id === id) || WIDGET_CELLS[0];
    const [v, n] = c.get(m, cw);
    return { l: c.l, v, tone: n > 0 ? 'good' : n < 0 ? 'bad' : '' };
  });
  const accent = validHex(s.accent) ? s.accent : DEFAULT_ACCENT;
  sendWidget(JSON.stringify({
    symbol: s.symbol, label: s.symbolLabel, url: brokerUrl(), currency: s.currency,
    capital: m.capitalNow ?? null, lastPnl: m.lastWeek?.pnl ?? null, lastDate: m.lastWeek?.date ?? null, weekWinRate: m.lastWeek?.winRate ?? null, wowPnl: m.wowPnl ?? null,
    totalPnl: m.totalPnl ?? null, winRate: m.winRate ?? null, discipline: m.discipline ?? null, account: s.defaultAccount,
    cells, accent, accentDeep: deep(accent),
    chartTime: s.chartTime, chartValue: s.chartValue, chartGrid: !!s.chartGrid, chartPrev: !!s.chartPrev, chartFill: !!s.chartFill,
    tvInterval: s.tvInterval || 'auto', refreshOnUnlock: !!s.refreshOnUnlock,
    tvUrl: tvUrl(), feedSymbol: s.feedSymbol, feedOffset: +s.feedOffset || 0, chartTf: s.chartTf, autoRefresh: +s.autoRefresh || 0,
  }));
}
