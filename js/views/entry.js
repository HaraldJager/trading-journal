// Onglet Saisie, et formulaire d'une semaine (aussi utilisé pour la modifier depuis l'historique)
import { store, sanitizeWeek, round2 } from '../store.js';
import { weekRow, fmt, weekLabel } from '../metrics.js';
import { $, $$, esc, cls, toast, todayIso, addDays, mondayOf } from '../ui.js';

const capitalAfter = (w) => round2(w.capital + w.deposits + w.pnl);
const lastWeekOf = (acc) => store.weeks.filter((w) => w.account === acc).pop();

export function renderSaisie(view) {
  const acc = store.settings.defaultAccount;
  const prev = lastWeekOf(acc);
  const draft = {
    date: prev ? addDays(prev.date, 7) : mondayOf(todayIso()),
    account: acc,
    capital: prev ? capitalAfter(prev) : '',
    deposits: 0,
  };
  view.innerHTML = `<div class="card">${weekForm(draft, false)}</div>
    <p class="hint">Le capital de début est prérempli avec le capital de fin de ta semaine précédente sur ce compte.</p>`;
  bindForm(view, null);
}

export function weekForm(w, editing) {
  const cur = store.settings.currency;
  const v = (k) => (w[k] === null || w[k] === undefined ? '' : esc(w[k]));
  const num = (k, label, extra = '') => `<label class="f">${label}<input type="number" inputmode="decimal" step="any" name="${k}" value="${v(k)}" ${extra}></label>`;
  const int = (k, label) => `<label class="f">${label}<input type="number" inputmode="numeric" min="0" step="1" name="${k}" value="${v(k)}" required></label>`;
  const hasAdv = ['grossWin', 'grossLoss', 'bestTrade', 'worstTrade', 'mood', 'note'].some((k) => w[k] !== null && w[k] !== undefined && w[k] !== '');
  return `<form class="form" id="wform" novalidate>
    <div class="full seg" id="acc-seg">${[['demo', 'Compte démo'], ['real', 'Compte réel']].map(([a, l]) => `<button type="button" data-v="${a}" class="${(w.account || 'demo') === a ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${w.source === 'ctrader' ? `<div class="hint full auto-note">Semaine remplie automatiquement à partir de tes trades cTrader : les chiffres sont recalculés à chaque synchro. Tu peux y ajouter ton état mental et tes notes.</div>` : ''}
    <label class="f full">Début de semaine<input type="date" name="date" value="${v('date')}" required></label>
    ${num('capital', `Capital début (${cur})`, 'required')}
    ${num('deposits', `Apports nets (${cur})`)}
    ${num('pnl', `P&L net (${cur})`, 'required')}
    ${int('trades', 'Nb trades')}
    ${int('wins', 'Trades gagnants')}
    <div class="preview" id="preview"></div>
    <details class="adv" ${hasAdv ? 'open' : ''}><summary>Détails avancés (facultatif, débloque plus d’indicateurs)</summary>
      <div class="form">
        ${num('grossWin', 'Gains bruts', 'min="0"')}
        ${num('grossLoss', 'Pertes brutes', 'max="0" placeholder="ex : -35"')}
        ${num('bestTrade', 'Meilleur trade')}
        ${num('worstTrade', 'Pire trade')}
        <label class="f full">État mental / émotions (1 = mauvais, 5 = excellent)<select name="mood"><option value="">—</option>${[1, 2, 3, 4, 5].map((i) => `<option ${+w.mood === i ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
        <label class="f full">Notes de la semaine<textarea name="note" rows="3" placeholder="Erreurs, leçons, contexte de marché…">${esc(w.note || '')}</textarea></label>
      </div>
    </details>
    ${editing ? `<label class="check"><input type="checkbox" name="propagate" checked> Recalculer le capital de début des semaines suivantes</label>` : ''}
    <div id="form-err" class="full" style="color:var(--bad-text);font-size:13px"></div>
    <div class="btn-row"><button class="btn" type="submit">${editing ? 'Enregistrer les modifications' : 'Enregistrer la semaine'}</button></div>
    ${editing ? `<div class="btn-row"><button class="btn danger" type="button" id="btn-del">Supprimer cette semaine</button></div>` : ''}
  </form>`;
}

function readForm(form, base) {
  const o = Object.fromEntries(new FormData(form).entries());
  o.account = $('#acc-seg .on', form).dataset.v;
  return sanitizeWeek({ ...base, ...o, id: base?.id });
}

export function bindForm(view, existing) {
  const form = $('#wform', view);
  const update = () => {
    const w = weekRow(readForm(form, existing));
    const p = (label, val, g) => `<div>${label}<b class="${g === undefined ? '' : cls(g)}">${val}</b></div>`;
    $('#preview', form).innerHTML = p('Rendement', fmt.pct(w.ret, true), w.pnl > 0 ? true : w.pnl < 0 ? false : null)
      + p('Win rate', fmt.pct(w.winRate)) + p('P&L/trade', fmt.money(w.avgTrade, true));
  };
  $('#acc-seg', form).addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $$('#acc-seg button', form).forEach((x) => x.classList.toggle('on', x === b));
    if (!existing) { // nouvelle saisie : préremplit le capital du bon compte
      const prev = lastWeekOf(b.dataset.v);
      form.capital.value = prev ? capitalAfter(prev) : '';
      if (prev) form.date.value = addDays(prev.date, 7);
      update();
    }
  });
  form.addEventListener('input', update);
  update();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const w = readForm(form, existing);
    const errs = [];
    $$('input', form).forEach((i) => i.classList.remove('err'));
    const bad = (name, msg) => { errs.push(msg); form[name]?.classList.add('err'); };
    if (!w.date || w.date.length !== 10) bad('date', 'Indique la date de début de semaine.');
    if (form.capital.value === '') bad('capital', 'Indique le capital de début.');
    if (form.pnl.value === '') bad('pnl', 'Indique le P&L net.');
    if (w.wins > w.trades) bad('wins', 'Les trades gagnants ne peuvent pas dépasser le nombre de trades.');
    if (w.grossLoss !== null && w.grossLoss > 0) w.grossLoss = -w.grossLoss;
    const dup = store.weeks.find((x) => x.date === w.date && x.account === w.account && x.id !== w.id);
    if (dup) errs.push(`Une semaine du ${weekLabel(w.date)} existe déjà sur ce compte : modifie-la depuis l’historique.`);
    if (errs.length) { $('#form-err', form).innerHTML = errs.map(esc).join('<br>'); return; }
    store.upsertWeek(w, { propagate: !!(existing && form.propagate?.checked) });
    toast(existing ? 'Semaine mise à jour' : 'Semaine enregistrée');
    location.hash = existing ? '#historique' : '#dashboard';
  });
  $('#btn-del', form)?.addEventListener('click', () => {
    if (!confirm(`Supprimer définitivement la semaine du ${weekLabel(existing.date)} ?`)) return;
    store.deleteWeek(existing.id);
    toast('Semaine supprimée');
    location.hash = '#historique';
  });
}
