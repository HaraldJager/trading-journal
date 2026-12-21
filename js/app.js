// Point d'entrée : routeur des onglets et démarrage. Voir docs/ARCHITECTURE.md pour le plan des fichiers.
import { store } from './store.js';
import { hideTip } from './charts.js';
import { applyAccent } from './theme.js';
import { $, $$, setRenderer } from './ui.js';
import { refreshHeader } from './market.js';
import { UPD, checkUpdate, appBuild } from './bridge.js';
import { publishWidget } from './widget.js';
import { startAutoSync } from './sync.js';
import { renderDashboard } from './views/dashboard.js';
import { renderSaisie } from './views/entry.js';
import { renderHistorique } from './views/history.js';
import { renderAnalyse } from './views/analysis.js';
import { renderNews } from './views/news.js';
import { renderSettings } from './views/settings.js';

// Onglet (#dashboard, #historique/<id>…) → titre et fonction d'affichage
const VIEWS = {
  dashboard: ['Accueil', renderDashboard],
  saisie: ['Nouvelle semaine', renderSaisie],
  historique: ['Historique', renderHistorique],
  analyse: ['Analyse', renderAnalyse],
  news: ['Actualités', renderNews],
  settings: ['Paramètres', renderSettings],
};

function route() {
  hideTip();
  const [tab, arg] = (location.hash.slice(1) || 'dashboard').split('/');
  const name = VIEWS[tab] ? tab : 'dashboard';
  $$('.view').forEach((v) => (v.hidden = v.id !== 'view-' + name));
  $$('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === name));
  $('#btn-settings').classList.toggle('on', name === 'settings');
  $('#title').textContent = arg && name === 'historique' ? 'Modifier la semaine' : VIEWS[name][0];
  VIEWS[name][1]($('#view-' + name), arg);
  window.scrollTo(0, 0);
}
setRenderer(route);

window.addEventListener('hashchange', route);
$('#btn-settings').addEventListener('click', () => (location.hash = location.hash === '#settings' ? '#dashboard' : '#settings'));
// Redessine les graphiques à la rotation de l'écran (pas pendant une saisie)
let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (!$('#view-saisie').hidden || !$('#view-settings').hidden) return; route(); }, 250); });

// ---------- Démarrage ----------
store.onChange(publishWidget);
applyAccent(store.settings.accent);
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
refreshHeader();
publishWidget();
startAutoSync();
route();
// Appli Android : vérifie au démarrage si une nouvelle version est publiée
if (appBuild() !== null) checkUpdate().then(() => { if (UPD.available && (location.hash || '#dashboard') === '#dashboard') route(); });
