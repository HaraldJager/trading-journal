// Stockage local (uniquement sur le téléphone) : localStorage
const KEY = 'tj.v1';

export const DEFAULT_SETTINGS = {
  currency: '€',
  symbol: 'ICMARKETS:US500',
  symbolLabel: 'US500',
  brokerName: 'TradingView Paper Trading',
  brokerUrl: '',            // vide = même lien que TradingView
  defaultAccount: 'demo',   // compte utilisé par défaut pour une nouvelle semaine
  dashAccount: 'all',       // filtre du dashboard : all | demo | real
  dashPeriod: 'all',        // all | year | 12w | 26w
  disciplineThreshold: 0.8,
  hidden: {},               // id d'indicateur -> true si masqué sur le dashboard
  newsTv: true,             // widgets TradingView dans l'onglet actualités
  // Widget « Marché » (appli Android)
  feedSymbol: 'ES=F',       // cours Yahoo Finance : ES=F (contrat à terme, ~24 h/24) ou ^GSPC (indice, séance US)
  feedOffset: 0,            // écart en points entre ce cours et celui du broker (ajouté au cours affiché)
  chartTf: '5m',            // unité de temps de la courbe
  autoRefresh: 15,          // minutes entre deux actualisations automatiques (0 = désactivée)
  chartTime: 'normal',      // courbe du widget : écart entre bougies (tight | normal | wide)
  chartValue: 'normal',     // courbe du widget : échelle des prix (zoom | normal | wide | auto)
  chartGrid: true,          // grille légère derrière la courbe
  chartPrev: true,          // ligne de la clôture précédente
  chartFill: true,          // dégradé sous la courbe
  tvInterval: 'auto',       // unité de temps à l'ouverture de TradingView (auto = celle de la courbe)
  refreshOnUnlock: true,    // actualiser le widget Marché au déverrouillage du téléphone
  accent: '#f0a23a',        // couleur secondaire de l'appli et des widgets
  widgetCells: ['weekPnl', 'weekWinRate', 'weekWins'], // les 3 cases du bas du widget Résultats
  weekGoal: 0,              // objectif de P&L de la semaine (0 = non fixé)
};

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw && Array.isArray(raw.weeks)) {
      return { weeks: raw.weeks, trades: Array.isArray(raw.trades) ? raw.trades : [], settings: { ...DEFAULT_SETTINGS, ...raw.settings } };
    }
  } catch (e) { /* données illisibles : on repart de zéro */ }
  return { weeks: [], trades: [], settings: { ...DEFAULT_SETTINGS } };
}

const state = load();
const listeners = new Set();
let sorted = null; // semaines triées par date, recalculées seulement après une modification
const newId = () => 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function persist() {
  sorted = null;
  localStorage.setItem(KEY, JSON.stringify(state));
  listeners.forEach((fn) => fn(state));
}

export const store = {
  /** Semaines triées par date (copie : la modifier ne change pas les données). */
  get weeks() { return [...(sorted ||= [...state.weeks].sort((a, b) => a.date.localeCompare(b.date)))]; },
  get settings() { return state.settings; },
  get trades() { return state.trades; },

  // Trades importés de cTrader (fusion par identifiant de deal) ; renvoie le nombre de nouveaux trades
  mergeTrades(list) {
    const ids = new Map(state.trades.map((t, i) => [t.id, i]));
    let added = 0;
    for (const t of list) {
      if (ids.has(t.id)) state.trades[ids.get(t.id)] = { ...state.trades[ids.get(t.id)], ...t };
      else { state.trades.push(t); added++; }
    }
    persist();
    return added;
  },
  // Semaines calculées à partir des trades : met à jour les chiffres, garde « selon le plan », l'état mental et les notes.
  // Une semaine saisie à la main à la même date n'est jamais écrasée.
  applySyncedWeeks(account, rows) {
    let created = 0, updated = 0, skipped = 0;
    for (const r of rows) {
      const i = state.weeks.findIndex((w) => w.date === r.date && w.account === account);
      if (i >= 0 && state.weeks[i].source !== 'ctrader') { skipped++; continue; }
      if (i >= 0) { state.weeks[i] = { ...state.weeks[i], ...r }; updated++; }
      else {
        state.weeks.push({ id: newId(), account, source: 'ctrader', planOk: null, mood: null, note: '', ...r });
        created++;
      }
    }
    persist();
    return { created, updated, skipped };
  },
  onChange(fn) { listeners.add(fn); },

  upsertWeek(week, { propagate = false } = {}) {
    if (!week.id) week.id = newId();
    const i = state.weeks.findIndex((w) => w.id === week.id);
    if (i >= 0) state.weeks[i] = week; else state.weeks.push(week);
    if (propagate) propagateCapital(week.id);
    persist();
    return week;
  },
  deleteWeek(id) {
    state.weeks = state.weeks.filter((w) => w.id !== id);
    persist();
  },
  mergeWeeks(weeks) {
    // Fusion par date : une semaine importée remplace celle de la même date
    for (const w of weeks) {
      const i = state.weeks.findIndex((x) => x.date === w.date);
      if (i >= 0) state.weeks[i] = { ...w, id: state.weeks[i].id };
      else state.weeks.push({ ...w, id: w.id || newId() });
    }
    persist();
  },
  setSettings(patch) {
    Object.assign(state.settings, patch);
    persist();
  },
  exportJson() {
    return JSON.stringify({ app: 'trading-journal', version: 1, exportedAt: new Date().toISOString(), ...state }, null, 2);
  },
  importJson(text) {
    const data = JSON.parse(text);
    if (!Array.isArray(data.weeks)) throw new Error('Fichier invalide : pas de semaines trouvées.');
    state.weeks = data.weeks.map(sanitizeWeek);
    state.trades = Array.isArray(data.trades) ? data.trades : [];
    if (data.settings) state.settings = { ...DEFAULT_SETTINGS, ...data.settings };
    persist();
  },
};

// Recalcule le capital de début des semaines suivantes du même compte
function propagateCapital(fromId) {
  const sorted = [...state.weeks].sort((a, b) => a.date.localeCompare(b.date));
  const start = sorted.findIndex((w) => w.id === fromId);
  if (start < 0) return;
  const acc = sorted[start].account;
  let prev = sorted[start];
  for (let i = start + 1; i < sorted.length; i++) {
    const w = sorted[i];
    if (w.account !== acc) continue;
    w.capital = round2(prev.capital + prev.deposits + prev.pnl);
    prev = w;
  }
}

export function sanitizeWeek(w) {
  const num = (v) => (v === '' || v === null || v === undefined || isNaN(+v) ? null : +v);
  return {
    id: w.id,
    date: String(w.date).slice(0, 10),
    account: w.account === 'real' ? 'real' : 'demo',
    capital: num(w.capital) ?? 0,
    deposits: num(w.deposits) ?? 0,
    pnl: num(w.pnl) ?? 0,
    trades: num(w.trades) ?? 0,
    wins: num(w.wins) ?? 0,
    planOk: num(w.planOk), // vide = non renseigné (semaines remplies par cTrader)
    grossWin: num(w.grossWin),
    grossLoss: num(w.grossLoss),
    bestTrade: num(w.bestTrade),
    worstTrade: num(w.worstTrade),
    mood: num(w.mood),
    note: w.note ? String(w.note) : '',
    ...(w.source === 'ctrader' ? { source: 'ctrader' } : {}),
  };
}

export const round2 = (v) => Math.round(v * 100) / 100;

// Efface absolument tout ce que l'appli a stocké sur l'appareil
export async function wipeEverything() {
  try { localStorage.clear(); } catch (e) {}
  try { sessionStorage.clear(); } catch (e) {}
  try {
    if (indexedDB.databases) {
      const dbs = await indexedDB.databases();
      await Promise.all(dbs.map((d) => new Promise((r) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = r; })));
    }
  } catch (e) {}
  try {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
  } catch (e) {}
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
  } catch (e) {}
}
