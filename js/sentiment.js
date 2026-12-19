// Analyse de sentiment gratuite, par mots-clés financiers (anglais + français).
// Utilisée à la fois par l'appli et par le script qui récupère les news.
// Score > 0 : la news augmente plutôt la probabilité de hausse du S&P 500. Score < 0 : de baisse.
// C'est un indicateur simple, pas une prédiction.

const RULES = [
  // --- Banque centrale / taux (poids fort) ---
  [/\b(rate cuts?|cuts? (interest )?rates|cutting rates|dovish|easing cycle|pivot to cuts?)\b/, 3],
  [/\b(rate hikes?|hikes? (interest )?rates|raising rates|hawkish|higher for longer|tightening)\b/, -3],
  [/\b(baisse des taux|baisser (ses|les) taux|assouplissement)\b/, 3],
  [/\b(hausse des taux|relever (ses|les) taux|resserrement|resserre)\b/, -3],
  // --- Inflation ---
  [/\binflation (cools|cooled|eases|eased|slows|slowed|falls|fell|retreats)\b|\bcooler[- ]than[- ]expected\b|\bsofter[- ]than[- ]expected\b/, 3],
  [/\binflation (heats|heated|rises|rose|jumps|jumped|accelerates|surges|sticky)\b|\bhotter[- ]than[- ]expected\b|\bhot (cpi|inflation|pce)\b/, -3],
  [/\binflation (ralentit|recule|baisse)\b/, 3],
  [/\binflation (accélère|grimpe|bondit|repart)\b/, -3],
  // --- Économie / emploi ---
  [/\b(soft landing|strong (economy|growth|gdp)|consumer spending (rises|jumps)|retail sales (beat|jump|rise))\b/, 2],
  [/\b(recession|stagflation|slowdown|contraction|weak (jobs|data|gdp|economy)|jobless claims (jump|rise|surge)|unemployment (rises|jumps))\b/, -2],
  [/\b(récession|ralentissement économique|chômage (augmente|grimpe))\b/, -2],
  // --- Résultats d'entreprises ---
  [/\b(beats? (estimates|expectations|forecasts)|tops? (estimates|expectations)|record (revenue|profit|earnings)|raises? (guidance|outlook|forecast)|strong earnings)\b/, 2],
  [/\b(miss(es|ed)? (estimates|expectations)|cuts? (guidance|outlook|forecast)|profit warning|weak (earnings|guidance|outlook))\b/, -2],
  [/\b(dépasse les attentes|relève ses prévisions|résultats solides)\b/, 2],
  [/\b(déçoit|abaisse ses prévisions|avertissement sur résultats)\b/, -2],
  // --- Mouvements de marché ---
  [/\b(record high|all[- ]time high|rall(y|ies|ied)|surg(e|es|ed)|soar(s|ed)?|jump(s|ed)?|climb(s|ed)?|rise[sn]?|rose|rising|rebound(s|ed)?|bull(ish)?|gains?|higher|advance[sd]?|upgrade[sd]?|rolls on)\b/, 1],
  [/\b(sell-?off|plunge[sd]?|tumble[sd]?|slump(s|ed)?|crash(es|ed)?|sink(s)?|sank|slide[sd]?|drop(s|ped)?|fall(s)?|fell|lower|losses|bear(ish)?|downgrade[sd]?|correction|fades?|fading|stall(s|ed)?)\b/, -1],
  [/\b(yields? (fall|fell|drop|dropped|ease|eased|retreat)|les taux se détendent)\b/, 2],
  [/\b(yields? (rise|rose|jump|jumped|surge|surged|climb)|les taux (montent|grimpent|se tendent))\b/, -2],
  [/\b(record|rebond|bondit|grimpe|progresse|hausse de wall street|optimisme)\b/, 1],
  [/\b(chute|recule|plonge|dégringole|repli|baisse de wall street|pessimisme)\b/, -1],
  // --- Risques / géopolitique ---
  [/\b(trade deal|ceasefire|truce|stimulus|tax cuts?|buybacks?|de-?escalat\w*)\b/, 2],
  [/\b(tariffs?|trade war|sanctions|war|escalat\w*|invasion|missile|shutdown|default|downgrade of us|bank (run|failure)|layoffs|job cuts)\b/, -2],
  [/\b(accord commercial|cessez-le-feu|plan de relance)\b/, 2],
  [/\b(droits de douane|guerre commerciale|guerre|sanctions|licenciements|shutdown|faillite)\b/, -2],
  // --- Peur / volatilité ---
  [/\b(fears?|worr(y|ies|ied)|concerns?|panic|uncertainty|vix (jumps|spikes|surges))\b/, -1],
  [/\b(craintes?|inquiétudes?|incertitude|panique)\b/, -1],
  // Peurs qui s'apaisent = positif (compense la règle précédente)
  [/\b(fears?|worries|concerns) (ease|eased|fade|faded|recede|abate)\b|\b(craintes|inquiétudes) s'apaisent\b/, 3],
];

const CATEGORIES = [
  ['Fed / taux', /\b(fed|fomc|powell|federal reserve|rate|rates|taux|bce|ecb|treasury|yields?|bond)\b/],
  ['Inflation', /\b(inflation|cpi|pce|ppi|prices)\b/],
  ['Emploi', /\b(jobs?|payrolls?|nfp|unemployment|jobless|emploi|chômage|labor)\b/],
  ['Résultats', /\b(earnings|revenue|guidance|résultats|chiffre d'affaires|quarter|profit)\b/],
  ['Géopolitique', /\b(tariffs?|war|china|russia|iran|israel|ukraine|sanctions|trade|douane|guerre|élection|election)\b/],
  ['Tech', /\b(nvidia|apple|microsoft|amazon|alphabet|google|meta|tesla|ai|chip|semiconductor|magnificent)\b/],
];

export function analyze(text) {
  const t = ' ' + String(text).toLowerCase() + ' ';
  let score = 0;
  const hits = [];
  for (const [re, w] of RULES) {
    const m = t.match(re);
    if (m) { score += w; hits.push(m[0].trim()); }
  }
  const category = (CATEGORIES.find(([, re]) => re.test(t)) || ['Marché'])[0];
  const sentiment = score >= 1 ? 'bull' : score <= -1 ? 'bear' : 'neutral';
  return { score, sentiment, category, hits: [...new Set(hits)].slice(0, 4), strength: Math.min(1, Math.abs(score) / 5) };
}
