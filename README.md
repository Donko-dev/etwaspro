# ETWAS — Own Your Commerce. (démo publique)

Démonstration de **Etwas** : caisse professionnelle + marketplace + page EMPIRE CODE HUB, en PWA, **100 % à plat** (aucun sous-dossier).
*Powered by EMPIRE CODE HUB (TransTech Dynamic), Bénin.*

## Ce que contient ce dépôt
Uniquement l'application web de démonstration. **Aucune clé, aucun secret, aucun serveur, aucune page d'administration.** Les paiements (KKiaPay, Plisio) sont désactivés ; un bouton « Simuler l'activation (démo, 24 h) » permet d'essayer toutes les fonctions.

## Publier la démo avec GitHub Pages
Settings › Pages › *Deploy from a branch* › `main` / racine (`/`). Le fichier `.nojekyll` est déjà là.
Remplace ensuite `REMPLACE-PAR-TON-DOMAINE` dans `index.html` et `etwas.html` par l'adresse publique de la démo.

## Essayer en local
```bash
python3 -m http.server 8080     # puis http://localhost:8080
```
(Le service worker et l'installation PWA demandent `https://` ou `localhost`.)

## Fichiers
`index.html` (app) · `EtwasShell.js/.css` · `etwas-theme.css` · `etwas-kalcul.html` (Caisse) · `etwas-marketplace.html` · `empire-code-hub.html` · `etwas.html` · `EtwasCloud.js` · `etwas-config.js` (mode démo) · `config.json` (contenu par défaut, lecture seule) · `sw.js` · `manifest.json` · images.

© EMPIRE CODE HUB — Tous droits réservés. Voir `LICENSE`.
