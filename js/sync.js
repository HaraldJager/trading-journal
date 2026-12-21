// Trades automatiques cTrader : synchronisation et section des paramètres
import * as ct from './ctrader.js';
import { fmt } from './metrics.js';
import { $, esc, toast, route, timeAgo } from './ui.js';

export async function runSync(manual) {
  if (!ct.ready()) return;
  try {
    if (manual) toast('Synchronisation cTrader…');
    const r = await ct.syncNow((p) => { if (manual) toast(`Récupération de l’historique… ${Math.round(p * 100)} %`); });
    const pl = r.added > 1 ? 's' : '';
    if (manual || r.added) toast(r.added ? `${r.added} nouveau${r.added > 1 ? 'x' : ''} trade${pl} récupéré${pl}` : 'Trades déjà à jour');
    if (manual && r.skipped) setTimeout(() => toast(`${r.skipped} semaine(s) déjà saisie(s) à la main : non remplacée(s)`), 2800);
    ct.saveCfg({ lastError: null });
    if (manual || (r.added && ['', '#dashboard', '#historique', '#analyse'].includes(location.hash))) route();
  } catch (e) {
    ct.saveCfg({ lastError: e.message });
    if (manual) toast(e.message);
  }
}

/** Synchro automatique : au démarrage, au retour dans l'appli (après 5 min) et toutes les 15 min. */
export function startAutoSync() {
  const ctRedirect = ct.handleRedirect(); // retour de la page de connexion cTrader (?code=…)
  ctRedirect.then((acc) => {
    if (acc === null) return;
    toast(acc.length === 1 ? 'Connecté à cTrader' : 'Connecté : choisis le compte à suivre');
    route();
    if (ct.ready()) runSync(true);
  }).catch((e) => { toast('Connexion cTrader : ' + e.message); route(); });
  if (ct.ready()) setTimeout(() => runSync(false), 1500);
  setInterval(() => { if (document.visibilityState === 'visible') runSync(false); }, 15 * 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - (ct.cfg().lastSync || 0) > 5 * 60000) runSync(false); });
}

/** Ligne « Trades cTrader · il y a … » de l'historique (vide si cTrader n'est pas relié). */
export const syncLine = () => (ct.ready() ? `<div class="sync-line"><span>Trades cTrader · ${ct.cfg().lastSync ? timeAgo(ct.cfg().lastSync) : 'jamais synchronisé'}</span><button type="button" id="h-sync">Synchroniser</button></div>` : '');

export function syncSection() {
  const c = ct.cfg();
  let body;
  if (!ct.available()) {
    body = `<div class="hint">La récupération automatique des trades fonctionne dans l’appli Android : cTrader n’autorise pas la connexion depuis une simple page web.</div>`;
  } else if (!ct.connected()) {
    body = `<ol class="steps full">
        <li>Sur <a href="https://openapi.ctrader.com/apps" target="_blank" rel="noopener">openapi.ctrader.com</a>, connecte-toi avec ton identifiant cTrader (celui de ton compte IC Markets) et crée une application (gratuit).</li>
        <li>Dans « Redirect URIs » de cette application, ajoute exactement :<code class="redir">${ct.REDIRECT}</code><button type="button" class="mini" id="ct-copy">Copier</button></li>
        <li>Quand cTrader a validé l’application, ouvre « Credentials » et colle ici le Client ID et le Secret.</li></ol>
      <label class="f full">Client ID<input name="ctId" value="${esc(c.clientId || '')}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <label class="f full">Secret<input name="ctSecret" type="password" value="${esc(c.clientSecret || '')}" autocomplete="off"></label>
      <div class="btn-row"><button class="btn" id="ct-login" type="button">Se connecter à cTrader</button></div>
      <div class="hint full">Accès en lecture seule : l’appli lit tes trades fermés et ton solde, elle ne peut passer aucun ordre. Tout reste sur ce téléphone.</div>`;
  } else {
    const acc = c.accounts || [];
    body = `<label class="f full">Compte à suivre<select name="ctAccount"><option value="">Choisir…</option>${acc.map((a) => `<option value="${a.id}" ${a.id === c.accountId ? 'selected' : ''}>${esc(a.broker || 'cTrader')} · ${esc(a.login ?? a.id)} · ${a.isLive ? 'Réel' : 'Démo'}</option>`).join('')}</select></label>
      ${c.accountId ? `<div class="hint full">Trades enregistrés dans le compte <b>${c.journal === 'real' ? 'Réel' : 'Démo'}</b> du journal. ${c.lastSync ? 'Dernière synchro ' + timeAgo(c.lastSync) : 'Pas encore synchronisé'}${c.balance != null ? ' · solde ' + fmt.money(c.balance) : ''}.<br>Synchro automatique à l’ouverture de l’appli et toutes les 15 min tant qu’elle est ouverte. Les semaines se remplissent seules ; une semaine déjà saisie à la main n’est jamais remplacée.</div>` : `<div class="hint full">Choisis le compte dont les trades doivent remplir le journal.</div>`}
      <div class="btn-row"><button class="btn" id="ct-sync" type="button" ${c.accountId ? '' : 'disabled'}>Synchroniser maintenant</button><button class="btn secondary" id="ct-out" type="button">Déconnecter</button></div>`;
  }
  return `<h2>Trades automatiques <small>cTrader</small></h2><div class="card form">${body}</div>`;
}

export function bindSync(view) {
  $('#ct-copy', view)?.addEventListener('click', () => { navigator.clipboard?.writeText(ct.REDIRECT).then(() => toast('Adresse copiée'), () => toast(ct.REDIRECT)); });
  $('#ct-login', view)?.addEventListener('click', () => {
    const id = $('[name="ctId"]', view).value.trim(), secret = $('[name="ctSecret"]', view).value.trim();
    if (!id || !secret) { toast('Colle le Client ID et le Secret de ton application cTrader'); return; }
    ct.saveCfg({ clientId: id, clientSecret: secret });
    location.href = ct.authUrl(id);
  });
  $('[name="ctAccount"]', view)?.addEventListener('change', (e) => { if (!e.target.value) return; ct.chooseAccount(e.target.value); route(); runSync(true); });
  $('#ct-sync', view)?.addEventListener('click', () => runSync(true));
  $('#h-sync', view)?.addEventListener('click', () => runSync(true));
  $('#ct-out', view)?.addEventListener('click', () => {
    if (!confirm('Se déconnecter de cTrader ? Les trades déjà récupérés restent dans le journal.')) return;
    ct.forget();
    toast('Déconnecté de cTrader');
    route();
  });
}
