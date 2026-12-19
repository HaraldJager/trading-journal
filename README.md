# Trading Journal

Web-app installable (PWA) pour suivre et analyser son trading semaine par semaine. Elle est gratuite, fonctionne hors ligne, et toutes les données restent sur le téléphone.

## Onglets
- **Dashboard** : capital, P&L, rendement cumulé, points clés automatiques, indicateurs colorés (vert / rouge) et graphiques. Chaque élément peut être masqué dans ⚙️.
- **Saisie** : les 7 champs de l'Excel (date, capital, apports nets, P&L net, nb trades, gagnants, trades respectant le plan) + des détails facultatifs (gains et pertes bruts, meilleur et pire trade, état mental, notes) qui débloquent plus d'indicateurs. Chaque semaine est rattachée au compte **démo** ou **réel**.
- **Historique** : liste des semaines par mois. Un appui sur une semaine permet de la modifier ou de la supprimer, avec recalcul optionnel du capital des semaines suivantes.
- **Analyse** : comparaison de deux périodes (semaines, mois, trimestres, années, démo vs réel, dates personnalisées), tableau d'évolution, tous les graphiques et la quarantaine d'indicateurs.
- **News** : actualités qui influencent le S&P 500 (Fed, inflation, emploi, résultats, géopolitique). Chacune reçoit un sentiment haussier / baissier par mots-clés. S'y ajoutent le calendrier économique US et le fil TradingView.
- **⚙️ Paramètres** : choix des indicateurs visibles, symbole TradingView (`ICMARKETS:US500` par défaut), broker, devise, seuil de discipline, import Excel / JSON, export JSON / CSV, désinstallation complète.

## Fichiers
| Fichier | Rôle |
|---|---|
| `index.html`, `styles.css` | Interface |
| `js/app.js` | Écrans et navigation |
| `js/store.js` | Stockage local et effacement complet |
| `js/metrics.js` | Formules de l'Excel + indicateurs avancés |
| `js/charts.js` | Graphiques SVG (sans bibliothèque) |
| `js/sentiment.js` | Analyse haussier / baissier des news |
| `js/xlsx.js` | Import du fichier Excel |
| `tools/fetch-news.mjs` | Récupère les news (flux RSS gratuits) → `news.json` |
| `.github/workflows/news.yml` | Relance la récupération toutes les heures (GitHub Actions) |
| `go.html` | Raccourci d'écran d'accueil vers TradingView |

## Tester sur le PC
```
python -m http.server 8765
```
Puis ouvrir http://localhost:8765

## Mettre en ligne gratuitement (GitHub Pages)
1. Créer un dépôt **public** sur GitHub et y envoyer ce dossier.
2. Settings → Pages → Source : *Deploy from a branch*, branche `main`, dossier `/ (root)`.
3. Actions → « Mise à jour des news » → *Run workflow* (ensuite, la mise à jour se fait toute seule chaque heure).
4. Sur le téléphone Android, ouvrir l'adresse dans Chrome → menu ⋮ → *Installer l'application*.
5. Dans l'appli : ⚙️ → Données → Importer → choisir le fichier Excel.

## Widget Android (étape 2)
L'appli publie déjà un résumé (capital, dernière semaine, win rate, discipline, lien TradingView) via `window.TJBridge.updateWidget(...)`. Le petit conteneur Android avec son widget d'écran d'accueil viendra se brancher dessus. Il sera compilé gratuitement par GitHub Actions.
