# Trading Journal

Web-app installable (PWA) pour suivre et analyser son trading semaine par semaine. Elle est gratuite, fonctionne hors ligne, et toutes les données restent sur le téléphone.

## Onglets
- **Accueil** : capital, P&L, rendement cumulé, points clés automatiques, indicateurs colorés (vert / rouge) et graphiques. Chaque élément peut être masqué dans ⚙️.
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
| `android/` | Appli Android : affiche la web-app et fournit le widget natif |
| `.github/workflows/android.yml` | Compile l'APK et le publie dans *Releases* |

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

## Appli Android et widget
Le dossier `android/` contient une petite appli native (Java, sans bibliothèque) :
- elle affiche la web-app en ligne et garde les données sur le téléphone ;
- elle alimente un **widget d'écran d'accueil** (capital, P&L total, dernière semaine, win rate, discipline) ;
- un appui sur le widget ouvre l'instrument sur TradingView (ou le lien du broker), les boutons ouvrent le journal ou la saisie ;
- les sauvegardes vont dans *Téléchargements*, et « Désinstaller » ouvre la vraie désinstallation d'Android.

Chaque modification de `android/` relance la compilation sur GitHub. L'APK se télécharge ici :
https://github.com/HaraldJager/trading-journal/releases/download/apk/trading-journal.apk

La clé de signature (`android/keystore.p12`) est créée au premier build et gardée dans le dépôt, pour que les mises à jour s'installent par-dessus.
