// Pont avec l'appli Android (window.TJBridge, défini dans MainActivity.java).
// Hors de l'appli Android, chaque fonction retombe sur l'équivalent web.
import { wipeEverything } from './store.js';
import { toast } from './ui.js';

const B = () => window.TJBridge;
export const inApp = () => !!B();
export const appBuild = () => (B()?.appVersion ? B().appVersion() : null);

// ---------- Mise à jour de l'appli (depuis les « Releases » GitHub) ----------
export const UPD = { available: null, build: null, url: null };
export async function checkUpdate() {
  try {
    const r = await fetch('https://api.github.com/repos/HaraldJager/trading-journal/releases/tags/apk', { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rel = await r.json();
    const build = +((rel.name || '').match(/build (\d+)/) || [])[1];
    const asset = (rel.assets || []).find((a) => a.name.endsWith('.apk'));
    if (!build || !asset) throw new Error('release incomplète');
    Object.assign(UPD, { build, url: asset.browser_download_url, available: build > B().appVersion() });
  } catch (e) { UPD.available = null; }
  return UPD;
}
export function installUpdate() {
  if (UPD.url) B().installUpdate(UPD.url);
}

/** Enregistre un fichier : dossier Téléchargements dans l'appli, téléchargement du navigateur sinon. */
export function download(name, content, type) {
  if (B()?.saveFile) { toast(B().saveFile(name, content, type) ? `${name} enregistré dans Téléchargements` : 'Enregistrement impossible'); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Envoie le résumé (JSON) aux widgets de l'écran d'accueil. */
export const sendWidget = (json) => B()?.updateWidget?.(json);
export const canSendWidget = () => !!B()?.updateWidget;
// (la connexion cTrader passe par TJBridge.ctraderToken, voir js/ctrader.js)

export async function uninstall() {
  if (!confirm('Effacer TOUTES tes données de trading, les paramètres et les fichiers de l’appli ?\n\nPense à faire une sauvegarde .json avant si tu veux les garder.')) return;
  if (prompt('Pour confirmer, écris SUPPRIMER') !== 'SUPPRIMER') { toast('Désinstallation annulée'); return; }
  B()?.clearWidget?.();
  await wipeEverything();
  // Appli Android : ouvre directement la fenêtre de désinstallation du système
  if (B()?.uninstallApp) { B().uninstallApp(); document.body.innerHTML = '<div class="empty" style="padding-top:80px"><div class="mark"></div><p>Données effacées. Confirme la désinstallation dans la fenêtre d’Android.</p></div>'; return; }
  document.body.innerHTML = `<div class="empty" style="padding-top:80px"><div class="mark"></div>
    <h3 style="color:var(--text)">Toutes les données ont été effacées</h3>
    <p>Données, paramètres, cache et fichiers hors ligne de l’appli ont été supprimés de ce téléphone.</p>
    <p><b style="color:var(--text)">Dernière étape :</b> Android n’autorise pas une appli web à retirer elle-même son icône. Fais un appui long sur l’icône « Trading Journal » puis <b style="color:var(--text)">Désinstaller</b> (ou « Supprimer »).</p></div>`;
}
