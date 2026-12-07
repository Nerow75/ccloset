# Contribuer à CCloset

App Electron (Windows) sans framework : JavaScript, HTML et CSS dans `src/`.

## Lancer le projet

```powershell
npm install
npm start          # lance l'app
npm test           # tests du circuit d'installation (sans Electron)
npm run dist       # génère dist\CCloset-Setup-x.y.z.exe (sans publier)
```

Bac à sable (aucun vrai dossier touché) :

```powershell
node test/sandbox.js init C:\temp\rcc-sb
$env:RCC_SANDBOX = 'C:\temp\rcc-sb'; npm start
node test/sandbox.js drop C:\temp\rcc-sb   # simule des téléchargements TSR
```

## Publier une version

1. Monter `version` dans `package.json`, compléter `CHANGELOG.md`, committer.
2. `git push`, puis `git tag vX.Y.Z` et `git push origin vX.Y.Z`.
3. L'action GitHub « Release » lance les tests, construit l'installeur et crée une release **brouillon** avec le `.exe`, le `.blockmap` et `latest.yml`.
4. Écrire les notes et publier le brouillon : les apps installées la téléchargent seules (vérification au démarrage puis toutes les 6 h) et l'installent au redémarrage.

L'`appId` (`fr.rangeurcc.app`) ne doit jamais changer : c'est lui qui relie les mises à jour aux installations existantes.

## Journal et diagnostic

Journal : `%APPDATA%\CCloset\logs\ccloset.log`. Les réglages de « Rangeur CC », l'ancien nom, sont repris au premier lancement. Réglages › « Copier le diagnostic » copie l'état de l'installation et la fin du journal, sans le nom d'utilisateur Windows.

## Fonctionnement

- Détecte chaque `.package`, `.ts4script`, `.zip`, `.rar` ou `.7z` téléchargé, attend la fin du téléchargement, puis :
  - range le CC dans `Mods/<Catégorie>/<Sous-catégorie>/<Nom du CC>/` (sous-catégorie omise si elle est inconnue) ; les mods de script vont dans `Mods/[Script] <Nom>/` ;
  - range les lots, foyers et pièces (`.trayitem`, `.blueprint`, `.bpi`, `.hhi`, `.sgi`, `.householdbinary`, `.room`, `.rmi`) dans `Tray/` ;
  - ignore les archives qui ne contiennent rien pour les Sims et refuse les doublons.
- Retrouve la page d'origine grâce au flux NTFS `Zone.Identifier` que Windows écrit sur chaque téléchargement, et récupère le titre, le créateur et l'image de la page. Sans page, il utilise la miniature contenue dans le `.package`.
- La catégorie vient de la fiche TSR, sinon du contenu du `.package` et du nom. Depuis fin 2023, TSR range la plupart des nouveautés dans des catégories larges : l'onglet « Trouver du CC » relit chaque fiche (catégorie, titre, description, mots-clés) et la reclasse.
- « Trouver du CC » ne lit que les pages de listes autorisées par le `robots.txt` de TSR, une requête à la fois, avec un cache de 10 minutes.
- Les options du jeu sont lues dans `Options.ini` ; avant de cocher une option (jeu fermé), une sauvegarde `Options.ini.ccloset.bak` est faite.
- Le dossier du jeu est trouvé quelle que soit la langue (le dossier français utilise des espaces insécables) ; s'il y en a plusieurs, le plus récemment utilisé l'emporte.

## Structure

- `src/main.js` : processus principal (fenêtre, zone de notification, IPC, file d'installation, mises à jour)
- `src/core/paths.js` : détection du dossier du jeu
- `src/core/watcher.js` : surveillance du dossier Téléchargements
- `src/core/installer.js` : extraction et rangement
- `src/core/taxonomy.js` : arborescence des rayons et reclassement (genre, âge, pièce de la maison)
- `src/core/categorize.js` : choix de la catégorie d'un fichier installé
- `src/core/tsr-browse.js` : lecture des listes TSR pour l'onglet « Trouver du CC »
- `src/core/dbpf.js` : lecture des miniatures dans les `.package`
- `src/core/preview.js` : aperçu depuis la page d'origine (TSR et balises `og:`)
- `src/core/mts-browse.js` : listes Mod The Sims pour l'onglet « Trouver du CC » (catégories du site associées à nos rayons)
- `src/core/cf-browse.js` : CurseForge via son API officielle (clé requise, voir plus bas)
- `src/core/options.js` : réglages mods de `Options.ini`, version du jeu (`GameVersion.txt`)
- `src/core/adopt.js` : reprise du CC déjà présent dans Mods (repérage, regroupement, rangement), testée seule
- `src/core/health.js` : doublons et conflits (index des `.package`, comparaison des ressources), testé seul
- `src/core/modscan.js` : état du dossier Mods (fichiers trop profonds, suspects, taille) et remontée des fichiers, testé seul
- `src/core/watch.js` : mises à jour des CC et créateurs suivis (dates lues sur les pages, file de requêtes espacée par site), testé seul
- `src/core/sharelist.js` : liste de CC partagée (page HTML avec ses données JSON), testé seul
- `src/core/packs.js` : packs du jeu (noms et codes, lecture sur les pages TSR et Mod The Sims, packs installés). `RCC_GAME_DIR` force le dossier du jeu en développement
- `src/core/fiftyfifty.js` : logique de l'assistant 50/50 (sans fichiers, testée seule)
- `src/core/log.js` : journal
- `src/renderer/i18n.js` : textes français et anglais, partagés par le processus principal et l'interface (les catégories gardent leur nom français comme identifiant)
- `src/renderer/` : interface
- `assets/brand/` : logo et déclinaisons ; `build/` : images et script de l'installeur
- `DESIGN.md` : système visuel ; `PRODUCT.md` : cible et ton

## Clé CurseForge

CurseForge n'autorise que son API officielle, avec une clé personnelle à demander sur https://console.curseforge.com (formulaire Overwolf, validation sous quelques jours). Sans clé, la source CurseForge est simplement masquée.

- En développement : `$env:CCLOSET_CF_KEY = '<clé>'` avant `npm start`.
- Pour les releases : ajouter la clé dans le secret GitHub `CF_API_KEY` du dépôt. Le workflow l'écrit dans `src/core/cf-key.json` (ignoré par git) juste avant le build.
