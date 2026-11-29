<p align="center">
  <img src="assets/brand/ccloset-logo-rose.svg" alt="CCloset" width="300">
</p>

<p align="center">
  <strong>Ton CC Sims 4, rangé tout seul.</strong><br>
  Tu télécharges comme d'habitude, CCloset le met dans le bon dossier <code>Mods</code>, trié par catégorie, avec un aperçu.
</p>

<p align="center">
  <a href="https://github.com/Nerow75/ccloset/releases/latest"><strong>⬇ Télécharger CCloset pour Windows</strong></a>
</p>

<p align="center">
  <img src="docs/capture.png" alt="La bibliothèque de CCloset" width="820">
</p>

## Ce que fait CCloset

- **Range tout seul.** Dès qu'un `.package`, `.ts4script`, `.zip`, `.rar` ou `.7z` arrive dans tes Téléchargements, CCloset le range dans `Mods/Cheveux/Femme/`, `Mods/Meubles et objets/Cuisine/`… Les lots, maisons et Sims vont dans `Tray/`.
- **Montre ton CC.** Une bibliothèque avec l'image de chaque CC, son créateur et sa catégorie. Tu peux chercher, désactiver un CC sans le supprimer, ou l'envoyer à la corbeille.
- **Trouve du CC.** Un onglet pour parcourir The Sims Resource par rayons clairs (Cheveux › Homme, Meubles › Cuisine, Vêtements › Enfant…). Un clic ouvre la fiche, tu télécharges là-bas, CCloset range.
- **Vérifie le jeu.** Il te prévient si « Contenu personnalisé et mods » ou « Mods de script » sont désactivés dans les options des Sims 4, et peut cocher la case pour toi.
- **Se fait oublier.** Il tourne en arrière-plan dans la zone de notification, se lance avec Windows et se met à jour tout seul.

Il ne contourne rien : tu télécharges normalement depuis le site du créateur, CCloset fait le reste.

## Installer

1. Télécharge `CCloset-Setup-x.y.z.exe` depuis la [dernière version](https://github.com/Nerow75/ccloset/releases/latest).
2. Lance-le. Si Windows affiche « Windows a protégé votre ordinateur », clique sur **Informations complémentaires** puis **Exécuter quand même** (voir la FAQ).
3. C'est tout : CCloset trouve ton dossier Les Sims 4 et commence à surveiller tes Téléchargements.

Windows 10 ou 11, Les Sims 4 installé (EA app ou Steam).

## Questions fréquentes

<details>
<summary><strong>Pourquoi Windows dit que l'application n'est pas reconnue ?</strong></summary>

L'installeur n'est pas signé : un certificat de signature coûte plusieurs centaines d'euros par an, ce qui n'a pas de sens pour une app gratuite. Windows SmartScreen affiche donc un avertissement pour toute app peu téléchargée. Clique sur **Informations complémentaires** puis **Exécuter quand même**. Le code est entièrement lisible ici, et chaque installeur est construit par GitHub à partir de ce code.
</details>

<details>
<summary><strong>Où va mon CC ?</strong></summary>

Dans `Documents\Electronic Arts\Les Sims 4\Mods\<Catégorie>\<Sous-catégorie>\<Nom du CC>\`. Les mods de script vont dans `Mods\[Script] <Nom>\`, parce que le jeu ignore un `.ts4script` rangé plus d'un dossier en dessous de `Mods`. Le rangement par catégorie se désactive dans les réglages.
</details>

<details>
<summary><strong>Et le CC que j'avais déjà ?</strong></summary>

CCloset ne touche pas à ce qui est déjà dans ton dossier `Mods` : il range seulement ce que tu télécharges à partir de maintenant.
</details>

<details>
<summary><strong>Un CC fait planter mon jeu, je fais comment ?</strong></summary>

Dans la bibliothèque, désactive-le avec l'interrupteur : il part dans `Mods désactivés` et le jeu ne le charge plus. Réactive-le quand tu veux.
</details>

<details>
<summary><strong>Ça marche avec quels sites ?</strong></summary>

Le rangement marche quel que soit le site. L'aperçu et la catégorie sont les plus précis pour The Sims Resource ; ailleurs, CCloset lit l'image et le nom dans la page ou dans le fichier lui-même.
</details>

<details>
<summary><strong>Comment désinstaller ?</strong></summary>

Paramètres Windows › Applications › CCloset › Désinstaller. Ton CC reste dans le dossier `Mods`.
</details>

<details>
<summary><strong>J'ai un problème</strong></summary>

Dans CCloset, ouvre les réglages et clique sur **Copier le diagnostic**, puis [ouvre un signalement](https://github.com/Nerow75/ccloset/issues/new/choose) et colle-le. Le diagnostic ne contient pas ton nom d'utilisateur Windows.
</details>

## Pour les développeurs

Voir [CONTRIBUTING.md](CONTRIBUTING.md). Historique des versions dans [CHANGELOG.md](CHANGELOG.md).

## Licence

[MIT](LICENSE). CCloset n'est ni affilié à Electronic Arts, Maxis ou The Sims Resource, ni approuvé par eux. Les Sims est une marque d'Electronic Arts. Les images de CC appartiennent à leurs créateurs.
