# CCloset

App Windows qui installe et range toute seule le contenu personnalisé (CC) des Sims 4 : surveillance des Téléchargements, rangement par catégorie dans `Mods`, bibliothèque avec aperçus, assistant 50/50 pour trouver un CC fautif.

Dépôt public sous licence MIT : tout ce qui est versionné est lisible par tous, ce fichier compris.

## Stack

- Electron, JavaScript, HTML et CSS, sans framework ni étape de build
- `src/main.js` : processus principal. `src/core/` : logique, testable sans Electron. `src/renderer/` : interface. `src/preload.js` : seul pont entre les deux
- Archives : `7zip-bin`, `adm-zip`, `node-unrar-js`. Mises à jour : `electron-updater`, par les releases GitHub

Le rôle de chaque fichier, le bac à sable et la publication sont dans `CONTRIBUTING.md`.

## Commandes

```bash
npm start       # lance l'app
npm test        # une dizaine de secondes, sans Electron ni réseau
npm run dist    # installeur local, sans publier (Windows)
```

- Texte, style ou doc : un coup d'œil au rendu suffit.
- Logique : `node test/run.js` (rangement) ou `node test/browse.js` (sites, listes) selon ce qui change, puis `npm test` une fois en fin de tâche.
- Sur Mac, les tests « installe un .7z » et « la bibliothèque est persistée » échouent tant que 7-Zip n'est pas exécutable : `chmod +x node_modules/7zip-bin/mac/*/7za`.
- La CI rejoue les tests sous Windows sur `main` et sur les pull requests. L'app elle-même ne se vérifie que sous Windows : dire ce qui n'a pas été vu.

## À ne jamais casser

### Les fichiers du joueur

- **Essayer seulement dans le bac à sable** : `node test/sandbox.js init <dossier>`, puis `npm start` avec `RCC_SANDBOX=<dossier>`. Sans cette variable, l'app travaille sur les vrais dossiers `Mods` et `Téléchargements`.
- Supprimer veut dire mettre à la corbeille (`shell.trashItem`), jamais effacer.
- Désactiver un CC le déplace dans `Mods désactivés`. L'assistant 50/50 doit pouvoir tout remettre en place à n'importe quel moment.
- `Options.ini` ne s'écrit que jeu fermé, après une sauvegarde `Options.ini.ccloset.bak`.
- Un `.ts4script` reste à un dossier de profondeur au plus dans `Mods`, sinon le jeu l'ignore.
- Une archive vient d'internet : aucun fichier extrait ne sort du dossier prévu.

### Les installations existantes

- `appId` (`fr.rangeurcc.app`) ne change jamais : il relie les mises à jour aux apps installées.
- La bibliothèque et les réglages déjà enregistrés doivent toujours se relire, y compris ceux de l'ancien nom « Rangeur CC ».
- Les catégories gardent leur nom français comme identifiant, même en anglais.

### Sécurité et sites

- `contextIsolation` et `sandbox` restent actifs, `nodeIntegration` reste coupé. L'interface passe par `preload.js` ; `main.js` revérifie ce qu'elle envoie.
- Les noms et textes lus sur les sites s'affichent comme du texte, jamais comme du HTML.
- Sites de CC : pages permises par leur `robots.txt`, une requête à la fois, avec cache. CurseForge : son API officielle seulement.
- `src/core/cf-key.json` et la clé CurseForge ne se commitent jamais.
- Aucun compte, aucune statistique. Une nouvelle connexion à un service se déclare dans la partie Confidentialité du `README.md`.

## Conventions

- Tout texte d'interface existe en français et en anglais, dans `src/renderer/i18n.js`.
- `DESIGN.md` fait foi pour l'interface, `PRODUCT.md` pour la cible et le ton. Couleurs par les jetons de `src/renderer/style.css`, un seul accent rose, thèmes clair et sombre égaux. Écran à créer ou à refaire : skill `design-nrw` s'il est disponible.
- Aucun élément de marque EA ou Les Sims dans le logo ou les visuels.
- Une nouvelle règle de rangement ou de catégorie arrive avec son test dans `test/`.

## Suivi des tâches (Hub NRW)

Les tâches de ce projet sont dans le Hub NRW, commun au Mac, au PC fixe et au cloud. Le plugin `taches-nrw` donne au début de la session les tâches ouvertes et les commandes.

- Vrai travail (code, maquette, réglage) : prendre la tâche qui correspond, sinon la créer. Pas pour une simple question.
- Avant de finir : écrire la suite dans la tâche et pousser son code. Ce qui reste sur une seule machine ne se reprend pas ailleurs.
- Tâche marquée « NE PAS REPRENDRE ICI » : prévenir NRW, ne pas forcer.
- Après la mise en production d'une version : lancer `version <nom>`, qui y range les tâches finies.
- Pas de liste au début de la session : le plugin ou le hub manque. Continuer sans, et le dire à la fin.

## Publication

Un tag `vX.Y.Z` construit une release en brouillon ; la publier l'envoie à toutes les apps installées. Tag, `npm run release` et publication : seulement avec un accord. Étapes dans `CONTRIBUTING.md`.
