// Liens vers TradingView / le broker et unités de temps
import { store } from './store.js';

/** Unités de temps : code de la courbe (Yahoo), libellé, intervalle TradingView. */
export const TF = [['1m', '1 min', '1'], ['5m', '5 min', '5'], ['15m', '15 min', '15'], ['30m', '30 min', '30'], ['1h', '1 h', '60'], ['1d', '1 jour', 'D'], ['1wk', '1 sem.', 'W']];
export const TV_INTERVALS = [['auto', 'Comme la courbe du widget'], ['1', '1 min'], ['5', '5 min'], ['15', '15 min'], ['30', '30 min'], ['60', '1 h'], ['240', '4 h'], ['D', '1 jour'], ['W', '1 semaine']];

const tvInterval = (s) => (s.tvInterval && s.tvInterval !== 'auto' ? s.tvInterval : (TF.find((t) => t[0] === s.chartTf) || TF[1])[2]);
export const tvUrl = () => `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(store.settings.symbol)}&interval=${tvInterval(store.settings)}`;
export const brokerUrl = () => store.settings.brokerUrl || tvUrl();

/** Met à jour le lien TradingView / broker de l'en-tête. */
export function refreshHeader() {
  document.getElementById('tv-link').href = brokerUrl();
  document.getElementById('tv-symbol').textContent = store.settings.symbolLabel || store.settings.symbol;
}
