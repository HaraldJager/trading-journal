// Synchronisation automatique des trades fermés depuis cTrader (Open API officielle, JSON sur WebSocket).
// Un compte IC Markets relié à TradingView est un compte cTrader : ses trades arrivent ici.
// Les identifiants restent sur le téléphone (clé localStorage séparée, jamais dans les sauvegardes).
import { store, round2 } from './store.js';

const SKEY = 'tj.sync';
export const REDIRECT = 'https://haraldjager.github.io/trading-journal/';
const WEEK = 7 * 864e5;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Configuration locale ----------
export const cfg = () => { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { return {}; } };
export const saveCfg = (patch) => { const c = { ...cfg(), ...patch }; localStorage.setItem(SKEY, JSON.stringify(c)); return c; };
export const forget = () => { const c = cfg(); localStorage.setItem(SKEY, JSON.stringify({ clientId: c.clientId, clientSecret: c.clientSecret })); };
export const available = () => !!window.TJBridge?.ctraderToken; // l'échange de jetons passe par l'appli Android
export const connected = () => !!cfg().accessToken;
export const ready = () => connected() && !!cfg().accountId;

export function authUrl(clientId) {
  return `https://id.ctrader.com/my/settings/openapi/grantingaccess/?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(REDIRECT)}&scope=accounts&product=web`;
}

// ---------- Jetons (REST, via l'appli Android : l'API ne permet pas l'appel depuis une page web) ----------
function tokenCall(params) {
  const raw = window.TJBridge.ctraderToken(new URLSearchParams(params).toString());
  let j;
  try { j = JSON.parse(raw); } catch (e) { throw new Error('Réponse illisible de cTrader'); }
  const access = j.accessToken || j.access_token;
  if (!access) throw new Error(j.description || j.errorCode || j.error_description || j.error || 'cTrader a refusé la connexion');
  return { accessToken: access, refreshToken: j.refreshToken || j.refresh_token, expiresAt: Date.now() + 1000 * (+(j.expiresIn || j.expires_in) || 2628000) };
}

async function ensureToken() {
  const c = cfg();
  if (!c.accessToken) throw new Error('Pas connecté à cTrader');
  if (c.expiresAt && c.expiresAt - Date.now() > 3 * 864e5) return c;
  try {
    return saveCfg(tokenCall({ grant_type: 'refresh_token', refresh_token: c.refreshToken, client_id: c.clientId, client_secret: c.clientSecret }));
  } catch (e) {
    if (c.expiresAt && c.expiresAt > Date.now()) return c; // l'ancien jeton marche encore
    throw new Error('Connexion cTrader expirée : reconnecte-toi dans Paramètres');
  }
}

// Retour de la page de connexion cTrader : ?code=… dans l'adresse
export async function handleRedirect() {
  const code = new URLSearchParams(location.search).get('code');
  if (!code) return null;
  history.replaceState(null, '', location.pathname + '#settings');
  if (!available()) throw new Error('La connexion cTrader se fait depuis l’appli Android');
  const c = cfg();
  saveCfg(tokenCall({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: c.clientId, client_secret: c.clientSecret }));
  const accounts = await listAccounts();
  if (accounts.length === 1) chooseAccount(accounts[0].id);
  return accounts;
}

// ---------- Connexion WebSocket (JSON, port 5036) ----------
class Conn {
  constructor(host) {
    this.ws = new WebSocket(`wss://${host}:5036`);
    this.pending = new Map();
    this.n = 0;
    this.ready = new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = () => rej(new Error('Connexion à cTrader impossible (hors ligne ?)')); });
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      const p = this.pending.get(m.clientMsgId);
      if (!p) return; // battements de cœur et événements
      this.pending.delete(m.clientMsgId);
      if (m.payloadType === 2142 || m.payloadType === 50) p.rej(Object.assign(new Error(m.payload?.description || m.payload?.errorCode || 'Erreur cTrader'), { code: m.payload?.errorCode }));
      else p.res(m.payload || {});
    };
    this.ws.onclose = () => { this.pending.forEach((p) => p.rej(new Error('Connexion cTrader fermée'))); this.pending.clear(); clearInterval(this.hb); };
    this.hb = setInterval(() => { if (this.ws.readyState === 1) this.ws.send(JSON.stringify({ payloadType: 51, payload: {} })); }, 10000);
  }
  send(payloadType, payload, timeout = 20000) {
    const clientMsgId = 'tj' + ++this.n;
    return new Promise((res, rej) => {
      this.pending.set(clientMsgId, { res, rej });
      this.ws.send(JSON.stringify({ clientMsgId, payloadType, payload }));
      setTimeout(() => { if (this.pending.delete(clientMsgId)) rej(new Error('cTrader ne répond pas')); }, timeout);
    });
  }
  close() { clearInterval(this.hb); try { this.ws.close(); } catch (e) {} }
}

async function open(host) {
  const c = cfg();
  const conn = new Conn(host);
  await conn.ready;
  await conn.send(2100, { clientId: c.clientId, clientSecret: c.clientSecret }); // ProtoOAApplicationAuthReq
  return conn;
}

const friendly = (e) => {
  if (/ACCESS_TOKEN|ACCESS_DENIED|INVALID_TOKEN|NOT_AUTHORIZED|CANT_ROUTE/.test(e.code || '')) return new Error('Connexion cTrader expirée ou refusée : reconnecte-toi dans Paramètres');
  if (/CH_CLIENT_AUTH_FAILURE/.test(e.code || '')) return new Error('Client ID ou Secret incorrect');
  return e;
};

// Comptes liés à l'identifiant cTrader
export async function listAccounts() {
  const c = await ensureToken();
  const conn = await open('live.ctraderapi.com');
  try {
    const r = await conn.send(2149, { accessToken: c.accessToken }); // ProtoOAGetAccountListByAccessTokenReq
    const accounts = (r.ctidTraderAccount || []).map((a) => ({ id: +a.ctidTraderAccountId, isLive: !!a.isLive, login: a.traderLogin, broker: a.brokerTitleShort || '' }));
    saveCfg({ accounts });
    return accounts;
  } catch (e) { throw friendly(e); } finally { conn.close(); }
}

export function chooseAccount(id) {
  const a = (cfg().accounts || []).find((x) => x.id === +id);
  if (!a) return;
  const c = cfg();
  const changed = c.accountId !== a.id;
  saveCfg({ accountId: a.id, isLive: a.isLive, journal: a.isLive ? 'real' : 'demo', ...(changed ? { lastDeal: null, opens: {}, symbols: null, lastSync: null } : {}) });
}

// ---------- Synchronisation ----------
let running = null;
export function syncNow(onProgress) {
  if (!running) running = doSync(onProgress).finally(() => { running = null; });
  return running;
}

async function doSync(onProgress = () => {}) {
  let c = await ensureToken();
  if (!c.accountId) throw new Error('Choisis un compte cTrader dans Paramètres');
  const id = c.accountId;
  const conn = await open(c.isLive ? 'live.ctraderapi.com' : 'demo.ctraderapi.com');
  const deals = [];
  let trader, symbols = c.symbols;
  try {
    await conn.send(2102, { ctidTraderAccountId: id, accessToken: c.accessToken }); // ProtoOAAccountAuthReq
    trader = (await conn.send(2121, { ctidTraderAccountId: id })).trader; // ProtoOATraderReq
    if (!symbols) {
      const s = await conn.send(2114, { ctidTraderAccountId: id, includeArchivedSymbols: true });
      symbols = {};
      [...(s.symbol || []), ...(s.archivedSymbol || [])].forEach((x) => (symbols[x.symbolId] = x.symbolName || x.name));
    }
    const now = Date.now();
    const first = Math.max(+trader.registrationTimestamp || 0, now - 365 * 864e5);
    const from = c.lastDeal ? Math.max(first, c.lastDeal - 3 * 864e5) : first;
    const total = Math.ceil((now - from) / WEEK);
    for (let t = from, k = 1; t < now; t += WEEK, k++) {
      let a = t;
      const b = Math.min(t + WEEK, now);
      for (;;) {
        const r = await conn.send(2133, { ctidTraderAccountId: id, fromTimestamp: a, toTimestamp: b, maxRows: 1000 }); // ProtoOADealListReq
        const ds = r.deal || [];
        deals.push(...ds);
        if (!r.hasMore || !ds.length) break;
        a = Math.max(...ds.map((d) => +d.executionTimestamp)) + 1;
        await sleep(250);
      }
      if (total > 2) onProgress(k / total);
      await sleep(250); // limite de cTrader : 5 requêtes d'historique par seconde
    }
  } catch (e) { throw friendly(e); } finally { conn.close(); }

  const md = trader.moneyDigits ?? 2;
  const balance = +trader.balance / 10 ** md;
  const opens = { ...(c.opens || {}) };
  const trades = [];
  let lastDeal = c.lastDeal || 0;
  deals.sort((x, y) => +x.executionTimestamp - +y.executionTimestamp);
  for (const d of deals) {
    if (![2, 3].includes(+d.dealStatus)) continue; // exécutés (total ou partiel)
    const ts = +d.executionTimestamp;
    lastDeal = Math.max(lastDeal, ts);
    const cp = d.closePositionDetail;
    if (!cp) { if (!opens[d.positionId]) opens[d.positionId] = ts; continue; }
    const k = 10 ** (cp.moneyDigits ?? d.moneyDigits ?? md);
    const gross = +cp.grossProfit / k, swap = +(cp.swap || 0) / k;
    const commission = -Math.abs(+(cp.commission || 0) / k), fee = -Math.abs(+(cp.pnlConversionFee || 0) / k);
    trades.push({
      id: 'ct' + d.dealId, positionId: String(d.positionId), accountId: id, account: c.journal,
      symbol: symbols[d.symbolId] || '#' + d.symbolId,
      side: +d.tradeSide === 2 ? 'long' : 'short', // une vente ferme un achat
      volume: (+cp.closedVolume || +d.filledVolume) / 100,
      entry: +cp.entryPrice, exit: +d.executionPrice,
      open: opens[d.positionId] ?? null, close: ts,
      gross: round2(gross), swap: round2(swap), fees: round2(commission + fee),
      net: round2(gross + swap + commission + fee), balance: round2(+cp.balance / k),
    });
  }
  // On oublie les ouvertures très anciennes (positions fermées depuis longtemps)
  Object.keys(opens).forEach((p) => { if (opens[p] < Date.now() - 120 * 864e5) delete opens[p]; });
  symbols = symbols || {};
  saveCfg({ lastDeal, opens, symbols, lastSync: Date.now(), balance });
  const added = store.mergeTrades(trades);
  const res = rebuildWeeks(id, c.journal, balance);
  return { added, ...res };
}

// ---------- Semaines calculées à partir des trades ----------
const localDay = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const weekOf = (ms) => { const d = localDay(ms); const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); };

function rebuildWeeks(accountId, journal, balanceNow) {
  const ts = store.trades.filter((t) => t.accountId === accountId).sort((a, b) => a.close - b.close);
  const groups = new Map();
  ts.forEach((t) => { const k = weekOf(t.close); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); });
  const keys = [...groups.keys()].sort();
  const rows = keys.map((k) => {
    const list = groups.get(k);
    const nets = list.map((t) => t.net);
    const pnl = round2(nets.reduce((s, v) => s + v, 0));
    return {
      date: k, capital: round2(list[0].balance - list[0].net), pnl, trades: list.length, wins: nets.filter((v) => v > 0).length,
      grossWin: round2(nets.filter((v) => v > 0).reduce((s, v) => s + v, 0)), grossLoss: round2(nets.filter((v) => v < 0).reduce((s, v) => s + v, 0)),
      bestTrade: Math.max(...nets), worstTrade: Math.min(...nets),
    };
  });
  // Apports / retraits : écart entre la fin d'une semaine et le début de la suivante (ou le solde actuel)
  rows.forEach((r, i) => {
    const next = i + 1 < rows.length ? rows[i + 1].capital : balanceNow;
    const dep = round2(next - (r.capital + r.pnl));
    r.deposits = Math.abs(dep) < 0.01 ? 0 : dep;
  });
  return store.applySyncedWeeks(journal, rows);
}
