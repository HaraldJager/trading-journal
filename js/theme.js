// Couleur secondaire (accent) choisie dans les paramètres : appli + widgets Android
import { C } from './charts.js';

// Teintes lisibles sur le fond sombre ; ni vert ni rouge purs (réservés aux gains / pertes)
export const ACCENTS = [
  ['#f0a23a', 'Ambre'], ['#ff8a3d', 'Orange'], ['#ffab85', 'Pêche'], ['#ff8fab', 'Corail rose'],
  ['#f472b6', 'Rose'], ['#e879f9', 'Orchidée'], ['#c084fc', 'Mauve'], ['#a78bfa', 'Violet'],
  ['#818cf8', 'Indigo'], ['#5ab8f5', 'Bleu ciel'], ['#38bdf8', 'Azur'], ['#22d3ee', 'Cyan'],
  ['#2dd4bf', 'Turquoise'], ['#e5e55c', 'Citron'], ['#e8c547', 'Or'], ['#d6c3a1', 'Sable'],
  ['#c8b6a6', 'Taupe'], ['#9ca3af', 'Gris'], ['#e8e8e6', 'Blanc'],
];
export const DEFAULT_ACCENT = '#f0a23a';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const valid = (hex) => /^#[0-9a-f]{6}$/i.test(hex || '');

/** Version un peu plus soutenue, utilisée pour les courbes. */
export function deep(hex) {
  if (hex.toLowerCase() === DEFAULT_ACCENT) return '#e0841a'; // ambre d'origine
  return toHex(rgb(hex).map((v) => v * 0.9));
}

function hue(hex) {
  const [r, g, b] = rgb(hex).map((v) => v / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return -1;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

export function applyAccent(hex) {
  if (!valid(hex)) hex = DEFAULT_ACCENT;
  const st = document.documentElement.style, [r, g, b] = rgb(hex);
  st.setProperty('--accent', hex);
  st.setProperty('--accent-deep', deep(hex));
  st.setProperty('--accent-bg', `rgba(${r}, ${g}, ${b}, .1)`);
  C.accent = C.orange = deep(hex);
  // La 2e série des graphiques est bleue : si l'accent est déjà bleu, elle passe en ambre
  const h = hue(hex);
  C.blue = h >= 185 && h <= 250 ? '#f0a23a' : '#338ced';
}
