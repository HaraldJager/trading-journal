# Architecture de Trading Journal

Deux parties : une **web-app** (HTML + JavaScript sans compilation, hébergée sur GitHub Pages) et une **appli Android** qui l'affiche et ajoute les widgets, les notifications et les mises à jour.

```
Données (localStorage)  →  Calculs  →  Onglets (affichage)
        store.js            metrics.js     views/*.js
            │                                   │
            └──── widget.js ── bridge.js ───────┴──→ appli Android (widgets)
```

## Web-app (`js/`)

| Fichier | Rôle |
|---|---|
| `app.js` | Point d'entrée : routeur des onglets (`#dashboard`, `#historique/<id>`…) et démarrage. |
| `ui.js` | Outils d'affichage partagés : `$`, `esc`, messages (`toast`), dates, boutons de choix, `route()`. |
| `store.js` | Seul endroit qui lit et écrit les données (`localStorage` clé `tj.v1` : semaines, trades, paramètres). Prévient les abonnés à chaque changement. |
| `metrics.js` | Tous les calculs (rendement, win rate, drawdown…), filtres compte / période, catalogue des indicateurs et mise en forme des nombres. |
| `charts.js` | Graphiques SVG (courbe, barres, histogramme, nuage de points) et leurs couleurs. |
| `theme.js` | Couleur secondaire (accent) choisie dans les paramètres. |
| `market.js` | Unités de temps et liens TradingView / broker. |
| `bridge.js` | Pont avec l'appli Android (`window.TJBridge`) : mises à jour, fichiers, désinstallation. |
| `widget.js` | Résumé envoyé aux widgets de l'écran d'accueil après chaque enregistrement. |
| `sync.js` | Synchronisation automatique des trades cTrader et sa section des paramètres. |
| `ctrader.js` | Connexion à l'API cTrader (lecture seule, clé `tj.sync`). |
| `sentiment.js` | Classement haussier / baissier des news par mots-clés (partagé avec `tools/fetch-news.mjs`). |
| `xlsx.js` | Import du fichier Excel. |

Un fichier par onglet dans `js/views/` :

| Fichier | Onglet |
|---|---|
| `dashboard.js` | Accueil (et tuiles / graphiques réutilisés par l'Analyse) |
| `entry.js` | Saisie et formulaire d'une semaine |
| `history.js` | Historique et détail d'une semaine |
| `analysis.js` | Analyse et comparaison de périodes |
| `news.js` | News |
| `settings.js` | Paramètres |

Pour ajouter un indicateur : une ligne dans `INDICATORS` (`metrics.js`), avec si besoin son calcul dans `compute()`. Il apparaît alors dans les paramètres, l'accueil, l'analyse et la comparaison.

Autres fichiers : `index.html` (squelette), `styles.css`, `sw.js` (fonctionnement hors ligne : à mettre à jour, version et liste, quand un fichier est ajouté), `news.json` (régénéré toutes les heures par `.github/workflows/news.yml`).

## Appli Android (`android/`)

Java, sans bibliothèque. Compilée par `.github/workflows/android.yml` et publiée dans la release « apk ».

| Classe | Rôle |
|---|---|
| `MainActivity` | Affiche la web-app et expose le pont `TJBridge`. |
| `App` | Actualise le widget Marché au déverrouillage. |
| `WidgetProvider` | Widget Résultats. |
| `MarketWidget`, `MarketJob`, `MarketData`, `MarketChart` | Widget Marché : affichage, actualisation programmée, téléchargement du cours, dessin de la courbe. |
| `OpenTv` | Ouvre TradingView depuis le widget (et l'actualise au passage). |
| `Reminder` | Rappel du vendredi 20 h. |
| `Updater` | Téléchargement et installation des mises à jour. |
| `Store`, `Theme`, `Net` | Préférences, couleurs et formats, requêtes réseau. |

Les noms des classes `WidgetProvider`, `MarketWidget`, `MarketJob`, `Updater`, `Reminder` et `MainActivity` ne doivent pas changer (les widgets déjà posés disparaîtraient), ni les préférences `widget` et `market`, ni les clés `tj.v1` et `tj.sync`.
