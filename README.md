<p align="center">
  <img src="assets/brand/ccloset-logo-rose.svg" alt="CCloset" width="300">
</p>

<p align="center">
  <strong>Le rangement de ton CC Sims 4, sans y penser.</strong><br>
  Tu télécharges comme d'habitude. CCloset installe chaque CC au bon endroit, le classe par catégorie et te le montre avec son aperçu.
</p>

<p align="center">
  <a href="https://github.com/Nerow75/ccloset/releases/latest"><strong>Télécharger CCloset pour Windows</strong></a>
  ·
  <a href="#english">English</a>
</p>

<p align="center">
  <img src="docs/capture.png" alt="La bibliothèque de CCloset" width="820">
</p>

## Pourquoi CCloset

Installer du contenu personnalisé dans Les Sims 4 finit toujours de la même façon : un dossier `Mods` de plusieurs centaines de fichiers aux noms illisibles, des archives à décompresser à la main, et le jour où le jeu plante, aucune idée de quel fichier en est la cause.

CCloset s'occupe de tout ça à ta place. Il tourne discrètement en arrière-plan, repère le CC que tu télécharges et le range proprement. Tu gardes une vue claire de ce que tu as installé, et quand quelque chose ne va pas, il t'aide à trouver d'où ça vient.

## Fonctionnalités

### Rangement automatique

Dès qu'un fichier `.package`, `.ts4script`, `.zip`, `.rar` ou `.7z` arrive dans tes Téléchargements, CCloset l'installe dans le dossier du jeu, classé par catégorie : `Mods/Cheveux/Femme/`, `Mods/Meubles et objets/Cuisine/`, etc. Les archives sont décompressées, les doublons écartés, et les lots, maisons et Sims partent dans `Tray/`. Tu peux aussi glisser des fichiers directement dans la fenêtre.

### Une bibliothèque lisible

Chaque CC apparaît avec son image, son créateur et sa catégorie. Tu peux chercher, filtrer, trier par date, par nom ou par taille, et désactiver un CC sans le supprimer (il est mis de côté dans `Mods désactivés`, le jeu ne le charge plus).

Pour un grand ménage, le mode **Sélectionner** permet d'activer, de désactiver ou de mettre à la corbeille plusieurs CC d'un coup.

### Trouver d'où vient un problème

Un bug, un plantage, un objet qui s'affiche mal ? L'**assistant 50/50** retrouve le CC responsable sans que tu aies à tout trier à la main. Il désactive la moitié de ton CC, tu lances le jeu et tu dis si le problème est toujours là. Il garde la bonne moitié et recommence. Avec 500 CC, il faut environ 9 essais. À la fin, tu choisis de laisser le coupable désactivé, de le mettre à la corbeille ou de le réactiver, et tout le reste revient exactement comme avant.

### Prévenu après une mise à jour du jeu

Les mods de script cassent souvent quand EA publie un patch. CCloset remarque le changement de version et, si tu as des mods de script actifs, te propose de les désactiver le temps que leurs créateurs les mettent à jour. Il garde ensuite la liste des mods coupés, avec un lien vers la page de chacun pour vérifier s'il existe une nouvelle version, et les réactive d'un clic.

### Doublons, conflits et packs manquants

CCloset compare le contenu de tes fichiers. Il repère le CC présent en double (ou en deux versions) et te laisse garder le bon, et il signale deux mods qui modifient les mêmes éléments du jeu, la cause classique d'un mod qui « ne marche pas ». Il lit aussi sur la page de chaque CC les packs qu'il demande et te prévient quand il t'en manque un.

### Trouver du nouveau CC

L'onglet **Trouver du CC** parcourt **The Sims Resource**, **Mod The Sims** et **CurseForge** avec les mêmes rayons clairs (Cheveux › Homme, Meubles › Cuisine, Vêtements › Enfant…). Tu choisis le site en haut de la page, un clic ouvre la fiche du CC, tu télécharges sur le site, et CCloset range le fichier dès qu'il arrive.

Le CC publié sur Patreon, Tumblr ou le site d'un créateur n'a pas de catalogue commun à parcourir, mais il est rangé exactement de la même façon quand tu le télécharges.

### Le jeu bien réglé

Si « Contenu personnalisé et mods » ou « Mods de script » sont désactivés dans les options des Sims 4, CCloset te le signale et peut cocher la case pour toi (une fois le jeu fermé, car il réécrit ses options en quittant).

### Et le reste

- **Ton CC déjà installé** est repris dans la bibliothèque : CCloset le repère dans `Mods`, crée une carte pour chacun et peut le ranger par catégorie.
- Le **cache du jeu** est vidé après chaque changement de CC, pour éviter les vignettes fausses et le CC qui n'apparaît pas.
- Une **visite guidée** au premier lancement, à revoir quand tu veux depuis les réglages.
- Un **historique** de tout ce qui a été rangé, supprimé ou refusé, jour par jour, avec la possibilité d'annuler un rangement.
- Un **écran d'accueil** au premier lancement, qui montre ce qui a été détecté et propose de ranger les téléchargements déjà présents.
- **Français et anglais**, selon la langue de Windows, modifiable dans les réglages.
- **Mises à jour automatiques**, installées au prochain redémarrage de l'app.

## Installation

1. Télécharge `CCloset-Setup-x.y.z.exe` depuis la [dernière version](https://github.com/Nerow75/ccloset/releases/latest).
2. Lance l'installeur. Si Windows affiche « Windows a protégé votre ordinateur », clique sur **Informations complémentaires** puis sur **Exécuter quand même** (l'explication est dans les questions fréquentes).
3. Au premier lancement, CCloset te montre le dossier du jeu qu'il a trouvé et le dossier qu'il va surveiller. Vérifie, puis clique sur **C'est parti**.

**Configuration requise :** Windows 10 ou 11, Les Sims 4 installé via l'EA app ou Steam.

## Confidentialité

CCloset n'a pas de compte, pas de publicité et ne collecte aucune statistique. Il se connecte uniquement à la page d'où vient un CC (pour récupérer son aperçu et sa catégorie), au site que tu parcours dans l'onglet Trouver du CC (The Sims Resource, Mod The Sims, ou l'API officielle de CurseForge), et à GitHub pour vérifier les mises à jour. Le diagnostic que tu peux copier pour signaler un problème retire ton nom d'utilisateur Windows.

## Questions fréquentes

<details>
<summary><strong>Pourquoi Windows dit que l'application n'est pas reconnue ?</strong></summary>

L'installeur n'est pas signé : un certificat de signature coûte plusieurs centaines d'euros par an, ce qui n'a pas de sens pour une application gratuite. Windows SmartScreen affiche alors un avertissement pour toute application encore peu téléchargée. Le code source est entièrement public, et chaque installeur est construit automatiquement par GitHub à partir de ce code.
</details>

<details>
<summary><strong>Où est rangé mon CC ?</strong></summary>

Dans `Documents\Electronic Arts\Les Sims 4\Mods\<Catégorie>\<Sous-catégorie>\<Nom du CC>\`. Les mods de script font exception et vont dans `Mods\[Script] <Nom>\`, car le jeu ignore un fichier `.ts4script` placé à plus d'un dossier de profondeur. Le classement par catégorie peut être désactivé dans les réglages.
</details>

<details>
<summary><strong>Et le CC que j'avais déjà installé ?</strong></summary>

CCloset le repère tout seul et te propose de le reprendre (bandeau en haut de la bibliothèque, ou Réglages › Entretien). Il crée alors une carte pour chaque CC, avec son aperçu et sa catégorie. Tu choisis : le ranger par catégorie comme le reste (jeu fermé), ou le laisser exactement où il est. Rien n'est jamais supprimé, et les doublons exacts de CC déjà connus sont ignorés.
</details>

<details>
<summary><strong>L'assistant 50/50 peut-il abîmer mon CC ?</strong></summary>

Non. Il se contente de déplacer des dossiers entre `Mods` et `Mods désactivés`, exactement comme l'interrupteur d'une carte. Rien n'est supprimé sans ton accord, et le bouton **Arrêter** remet tout comme avant à n'importe quel moment. Il ne travaille que sur le CC installé par CCloset.
</details>

<details>
<summary><strong>Ça marche avec quels sites ?</strong></summary>

Le rangement fonctionne quel que soit le site : The Sims Resource, Mod The Sims, CurseForge, Patreon, Tumblr, SimsFinds, le site d'un créateur… L'aperçu et la catégorie sont les plus précis pour The Sims Resource. Ailleurs, CCloset lit l'image et le nom dans la page de téléchargement ou dans le fichier lui-même.
</details>

<details>
<summary><strong>Comment désinstaller CCloset ?</strong></summary>

Paramètres Windows › Applications › CCloset › Désinstaller. Ton CC reste en place dans le dossier `Mods`.
</details>

<details>
<summary><strong>J'ai un problème, qui contacter ?</strong></summary>

Dans CCloset, ouvre les réglages et clique sur **Copier le diagnostic**, puis [ouvre un signalement](https://github.com/Nerow75/ccloset/issues/new/choose) et colle le texte copié. Une phrase sur ce que tu faisais au moment du problème aide beaucoup.
</details>

## English

CCloset keeps your Sims 4 custom content organised without you thinking about it. Download CC as usual: CCloset installs each file in the right place under `Mods`, sorted by category, and shows it in a visual library with its preview.

- **Automatic sorting** of `.package`, `.ts4script`, `.zip`, `.rar` and `.7z` files from your Downloads folder, with duplicates skipped and lots, houses and Sims sent to `Tray`.
- **A clear library** you can search, filter and sort by date, name or size, with bulk actions to turn on, turn off or delete many CC at once.
- **A 50/50 helper** that finds the CC behind a bug or crash in a handful of tries, then puts everything else back the way it was.
- **A heads-up after game patches**, offering to turn off script mods until their creators update them, with a link to each mod's page to check for updates.
- **Duplicates, conflicts and missing packs**: CCloset spots CC installed twice, mods that change the same game items, and CC that need a pack you don't have.
- **Find CC**, a tab to browse The Sims Resource, Mod The Sims and CurseForge with the same clear sections.
- Brings in the CC already in your Mods folder, clears the game cache after every change, and a guided tour.
- History with undo, a first-launch check, automatic updates, French and English.

[Download the latest version](https://github.com/Nerow75/ccloset/releases/latest). Requires Windows 10 or 11 and The Sims 4 (EA app or Steam). The app follows your Windows language and can be switched in Settings.

## Contribuer

Les signalements et suggestions sont les bienvenus dans les [issues](https://github.com/Nerow75/ccloset/issues). Pour travailler sur le code, voir [CONTRIBUTING.md](CONTRIBUTING.md). L'historique des versions est dans [CHANGELOG.md](CHANGELOG.md).

## Licence

Distribué sous [licence MIT](LICENSE).

CCloset est un projet indépendant. Il n'est ni affilié à Electronic Arts, Maxis ou The Sims Resource, ni approuvé par eux. Les Sims est une marque d'Electronic Arts. Les images de CC appartiennent à leurs créateurs.
