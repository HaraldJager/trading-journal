// Outils d'affichage partagés par tous les onglets : DOM, messages, dates, routeur
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Classe CSS d'une valeur jugée bonne / mauvaise / neutre. */
export const cls = (good) => (good === true ? 'good' : good === false ? 'bad' : 'neutral');
/** Classe CSS d'un nombre : hausse / baisse / stable. */
export const dir = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat');
/** Classe CSS d'un résultat : gain / perte. */
export const tone = (v) => (v > 0 ? 'good' : v < 0 ? 'bad' : '');

// ---------- Routeur : chaque onglet se redessine via route() ----------
let renderer = () => {};
export const setRenderer = (fn) => { renderer = fn; };
export const route = () => renderer();

/** Groupe de boutons à choix unique (ex. Tous / Démo / Réel). */
export const tabsel = (id, opts, cur, attr = 'id') => `<div class="tabsel" ${attr}="${id}">${opts.map(([v, l]) => `<button data-v="${v}" class="${v === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
/** Appelle fn(valeur) quand on touche un bouton du groupe. */
export const onPick = (el, fn) => el?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) fn(b.dataset.v); });
export const options = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`).join('');

export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600);
}

// ---------- Dates (format jour/mois/année) ----------
export const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const addDays = (iso, d) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
export const mondayOf = (iso) => { const t = new Date(iso + 'T00:00:00Z'); return addDays(iso, -((t.getUTCDay() + 6) % 7)); };
export const shortLabel = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y.slice(2)}`; };
export function timeAgo(d) {
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (isNaN(m)) return '';
  if (m < 60) return `il y a ${m} min`;
  if (m < 1440) return `il y a ${Math.round(m / 60)} h`;
  return `il y a ${Math.round(m / 1440)} j`;
}

/** Intègre un widget TradingView (graphique, calendrier, fil d'actualité). */
export function tvWidget(box, type, config) {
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
