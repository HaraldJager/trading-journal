// Paramètres : indicateurs de l'accueil, couleur, widgets, marché, cTrader, données, appli
import { store, round2 } from '../store.js';
import { weekRow, INDICATORS, CHARTS, isVisible, frDate } from '../metrics.js';
import { readXlsx } from '../xlsx.js';
import { ACCENTS, applyAccent } from '../theme.js';
import { $, $$, esc, toast, route, todayIso, options } from '../ui.js';
import { TF, TV_INTERVALS, tvUrl, refreshHeader } from '../market.js';
import { UPD, checkUpdate, installUpdate, download, uninstall, inApp, appBuild } from '../bridge.js';
import { WIDGET_CELLS, DEFAULT_CELLS } from '../widget.js';
import { syncSection, bindSync } from '../sync.js';
import { HERO_IDS } from './dashboard.js';

let installPrompt = null; // installation de la web-app (navigateur seulement)
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });

const FEEDS = [['ES=F', 'S&P 500 futures (ES=F) · presque 24 h/24, jusqu’à 10 min de retard'], ['^GSPC', 'Indice S&P 500 (^GSPC) · séance US seulement'], ['NQ=F', 'Nasdaq 100 futures (NQ=F)'], ['YM=F', 'Dow Jones futures (YM=F)']];
const REFRESH = [[0, 'Désactivée'], [15, '15 min'], [30, '30 min'], [60, '1 h']];
const TIME_SCALES = [['tight', 'Serrée · plus de bougies'], ['normal', 'Normale'], ['wide', 'Aérée · moins de bougies']];
const VALUE_SCALES = [['zoom', 'Zoomée'], ['normal', 'Normale'], ['wide', 'Large'], ['auto', 'Ajustée à la hauteur']];

export function renderSettings(view) {
  const s = store.settings;
  const toggle = (id, label, hint) => `<label class="toggle"><span>${esc(label)}${hint ? `<small>${esc(hint)}</small>` : ''}</span><input type="checkbox" data-ind="${id}" ${isVisible(id) ? 'checked' : ''}></label>`;
  const check = (name, label) => `<label class="check full"><input type="checkbox" name="${name}" ${s[name] ? 'checked' : ''}> ${label}</label>`;
  const groups = [...new Set(INDICATORS.map((i) => i.group))];
  const build = appBuild();
  view.innerHTML = `<h2>Indicateurs visibles sur l’accueil</h2>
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
      ${[0, 1, 2].map((i) => `<label class="f full">Case ${i + 1} (en bas, ${['à gauche', 'au milieu', 'à droite'][i]})<select data-cell="${i}">${options(WIDGET_CELLS.map((c) => [c.id, esc(c.name)]), (s.widgetCells || [])[i])}</select></label>`).join('')}
      <label class="f full">Objectif de la semaine (${esc(s.currency)}, pour les cases « Objectif » et « Restant »)<input name="weekGoal" type="number" inputmode="decimal" min="0" step="any" value="${+s.weekGoal || ''}" placeholder="ex : 100"></label>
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
      <label class="f full">Source du cours<select name="feedSymbol">${options(FEEDS, s.feedSymbol)}</select></label>
      <label class="f">Unité de temps<select name="chartTf">${options(TF, s.chartTf)}</select></label>
      <label class="f">Actualisation auto<select name="autoRefresh">${options(REFRESH, +s.autoRefresh)}</select></label>
      <label class="f">Échelle du temps<select name="chartTime">${options(TIME_SCALES, s.chartTime)}</select></label>
      <label class="f">Échelle des prix<select name="chartValue">${options(VALUE_SCALES, s.chartValue)}</select></label>
      <label class="f full">TradingView s’ouvre en<select name="tvInterval">${options(TV_INTERVALS, s.tvInterval)}</select></label>
      ${check('chartGrid', 'Grille légère derrière la courbe')}
      ${check('chartPrev', 'Ligne de la clôture précédente')}
      ${check('chartFill', 'Dégradé sous la courbe')}
      ${check('refreshOnUnlock', 'Actualiser au déverrouillage du téléphone')}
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
      ${inApp() ? '' : `<a class="btn secondary" href="https://github.com/HaraldJager/trading-journal/releases/download/apk/trading-journal.apk">Télécharger l’appli Android (avec widget)</a>`}
      ${build !== null ? `<button class="btn ${UPD.available ? '' : 'secondary'}" id="upd-btn">${UPD.available ? `Mettre à jour (build ${UPD.build})` : 'Rechercher une mise à jour'}</button>
      <div class="hint">Appli Android · build ${build}${UPD.available === false ? ' · à jour' : ''}</div>` : ''}
      <button class="btn danger" id="uninstall">Désinstaller et effacer toutes les données</button>
      <div class="hint">Version 1.9 · Données 100 % locales, aucun compte, aucun serveur.</div>
    </div>`;
  bindSettings(view);
}

function bindSettings(view) {
  const on = (sel, fn) => $(sel, view)?.addEventListener('click', fn);
  const field = (n) => $(`[name="${n}"]`, view);

  // Indicateurs de l'accueil
  $$('input[data-ind]', view).forEach((i) => i.addEventListener('change', () => {
    store.setSettings({ hidden: { ...store.settings.hidden, [i.dataset.ind]: !i.checked } });
  }));
  on('#ind-all', () => { const h = {}; [...INDICATORS.map((i) => i.id), ...CHARTS.map((c) => c.id), 'insights'].forEach((id) => (h[id] = false)); store.setSettings({ hidden: h }); route(); });
  on('#ind-def', () => { store.setSettings({ hidden: {} }); route(); });

  // Couleur et widget Résultats
  $$('[data-accent]', view).forEach((b) => b.addEventListener('click', () => {
    applyAccent(b.dataset.accent);
    store.setSettings({ accent: b.dataset.accent });
    route();
  }));
  $$('[data-cell]', view).forEach((sel) => sel.addEventListener('change', () => {
    const cells = [...(store.settings.widgetCells || DEFAULT_CELLS)];
    cells[+sel.dataset.cell] = sel.value;
    store.setSettings({ widgetCells: cells });
    toast('Widget Résultats mis à jour');
  }));

  field('weekGoal').addEventListener('change', (e) => {
    store.setSettings({ weekGoal: Math.max(0, +e.target.value || 0) });
    toast('Objectif enregistré');
  });

  // Marché, broker, widget Marché
  on('[data-set="defaultAccount"]', (e) => { const b = e.target.closest('button'); if (b) { store.setSettings({ defaultAccount: b.dataset.v }); route(); } });
  on('#save-set', () => {
    store.setSettings({
      symbol: field('symbol').value.trim().toUpperCase() || 'ICMARKETS:US500',
      symbolLabel: field('symbolLabel').value.trim() || field('symbol').value.split(':').pop(),
      currency: field('currency').value.trim() || '€',
      brokerName: field('brokerName').value.trim(),
      brokerUrl: field('brokerUrl').value.trim(),
      disciplineThreshold: Math.min(100, Math.max(0, +field('disciplineThreshold').value || 80)) / 100,
      newsTv: field('newsTv').checked,
    });
    refreshHeader();
    toast('Paramètres enregistrés');
    route();
  });
  on('#save-mkt', () => {
    const patch = { autoRefresh: +field('autoRefresh').value, feedOffset: +field('feedOffset').value || 0 };
    for (const n of ['feedSymbol', 'chartTf', 'chartTime', 'chartValue', 'tvInterval']) patch[n] = field(n).value;
    for (const n of ['chartGrid', 'chartPrev', 'chartFill', 'refreshOnUnlock']) patch[n] = field(n).checked;
    store.setSettings(patch);
    refreshHeader();
    toast('Widget Marché mis à jour');
  });
  bindSync(view);

  // Données
  $('#imp', view).addEventListener('change', (e) => importFile(e.target.files[0]));
  on('#exp-json', () => download(`trading-journal-${todayIso()}.json`, store.exportJson(), 'application/json'));
  on('#exp-csv', () => download(`trading-journal-${todayIso()}.csv`, toCsv(), 'text/csv'));

  // Application
  on('#install', async () => { if (installPrompt) { installPrompt.prompt(); installPrompt = null; route(); } });
  on('#uninstall', uninstall);
  on('#upd-btn', async () => {
    if (UPD.available) return installUpdate();
    toast('Recherche…');
    await checkUpdate();
    toast(UPD.available ? `Build ${UPD.build} disponible` : UPD.available === false ? 'L’appli est à jour' : 'Vérification impossible (hors ligne ?)');
    route();
  });
}

async function importFile(f) {
  if (!f) return;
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
}

// Export CSV lisible par Excel (séparateur « ; », virgule décimale)
function toCsv() {
  const head = ['Début de semaine', 'Compte', 'Capital début', 'Apports nets', 'P&L net', 'Nb trades', 'Trades gagnants', 'Trades respectant le plan', 'Rendement (%)', 'Win rate (%)', 'P&L moyen / trade', 'Discipline (%)', 'Gains bruts', 'Pertes brutes', 'Meilleur trade', 'Pire trade', 'État mental', 'Notes'];
  const n = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
  const pct = (v) => (v === null ? '' : round2(v * 100));
  const rows = store.weeks.map(weekRow).map((w) => [frDate(w.date), w.account === 'real' ? 'Réel' : 'Démo', w.capital, w.deposits, w.pnl, w.trades, w.wins, w.planOk, pct(w.ret), pct(w.winRate), w.avgTrade === null ? '' : round2(w.avgTrade), pct(w.discipline), w.grossWin, w.grossLoss, w.bestTrade, w.worstTrade, w.mood, `"${(w.note || '').replace(/"/g, '""')}"`].map((v, i) => (i < 2 || i === 17 ? v : n(v))).join(';'));
  return '\ufeff' + [head.join(';'), ...rows].join('\n');
}
