// Onglet News : sentiment du marché (haussier / baissier) à partir de news.json, mis à jour toutes les heures
import { store } from '../store.js';
import { analyze } from '../sentiment.js';
import { $, esc, route, timeAgo, tvWidget, onPick } from '../ui.js';

const N = { cat: 'Toutes', sent: 'all', data: null, err: null };

async function loadNews(force) {
  if (N.data && !force) return;
  try {
    const r = await fetch('news.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    N.data = await r.json();
    // Recalcule le sentiment côté appli (mêmes règles que le script tools/fetch-news.mjs)
    N.data.items.forEach((it) => Object.assign(it, analyze(`${it.title} ${it.summary || ''}`)));
    N.err = null;
  } catch (e) { N.err = e.message; }
}

const chips = (id, opts, cur) => `<div class="chips" id="${id}">${opts.map(([v, l]) => `<button data-v="${esc(v)}" class="${cur === v ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`;

export async function renderNews(view) {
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
    html += chips('n-sent', [['all', 'Toutes'], ['bull', 'Haussières'], ['bear', 'Baissières']], N.sent);
    html += chips('n-cat', cats.map((c) => [c, c]), N.cat);
    const list = items.filter((i) => (N.cat === 'Toutes' || i.category === N.cat) && (N.sent === 'all' || i.sentiment === N.sent));
    html += list.length ? `<div class="list">${list.map((i) => `<a class="news ${i.sentiment}" href="${esc(i.link)}" target="_blank" rel="noopener"><div class="n-t">${esc(i.title)}</div>
      <div class="n-m"><span class="n-s">${i.sentiment === 'bull' ? 'Haussier' : 'Baissier'}</span><span>${esc(i.category)}</span><span>${esc(i.source || '')}</span><span>${timeAgo(i.date)}</span></div></a>`).join('')}</div>` : '<div class="empty">Aucune news pour ce filtre.</div>';
  }
  if (s.newsTv) html += `<h2>Calendrier économique (US)</h2><div class="tv-embed" id="tv-cal"></div><h2>Fil TradingView · ${esc(s.symbol)}</h2><div class="tv-embed" id="tv-tl"></div>`;
  view.innerHTML = html;
  $('#news-refresh', view)?.addEventListener('click', async () => { N.data = null; await loadNews(true); route(); });
  onPick($('#n-sent', view), (v) => { N.sent = v; route(); });
  onPick($('#n-cat', view), (v) => { N.cat = v; route(); });
  if (s.newsTv) {
    tvWidget($('#tv-cal', view), 'events', { colorTheme: 'dark', isTransparent: true, width: '100%', height: 450, locale: 'fr', importanceFilter: '0,1', countryFilter: 'us' });
    tvWidget($('#tv-tl', view), 'timeline', { feedMode: 'symbol', symbol: s.symbol, colorTheme: 'dark', isTransparent: true, displayMode: 'regular', width: '100%', height: 500, locale: 'fr' });
  }
}
