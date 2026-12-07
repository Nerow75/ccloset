# Historique des versions

## 2.1.0 (07/12/2026)

- Vérifier mon CC (Réglages › Entretien, anciennement « Doublons et conflits ») repère aussi le CC rangé trop profond : le jeu ignore un `.package` à plus de 5 sous-dossiers de Mods et un `.ts4script` à plus d'un. Un bandeau le signale, « Remonter » ou « Tout remonter » le déplace à une place que le jeu lit, avec tous les fichiers de son dossier.
- Fichiers suspects dans Mods : `.package` ou `.ts4script` illisibles, archives jamais extraites (« Installer » les range comme un téléchargement), téléchargements incomplets. « Corbeille » pour chacun.
- Mises à jour du CC : CCloset compare la date de mise à jour de la page d'un CC (The Sims Resource, Mod The Sims) à sa date d'installation. Badge « Mise à jour » sur la carte, bandeau, notification, fenêtre « Mises à jour du CC » avec « Vérifier maintenant ». En arrière-plan, quelques CC à la fois, chacun une fois par semaine, en respectant le délai de 30 s demandé par Mod The Sims.
- Créateurs suivis : « Suivre » dans le menu d'un CC, ou un lien collé dans la fenêtre « Créateurs suivis » (bouton « Mes créateurs » dans Trouver du CC). Leurs nouveautés s'affichent dans un bandeau et une notification.
- Partager une liste : en mode Sélectionner, « Partager » enregistre une page HTML avec le lien de chaque CC, lisible par n'importe qui. Ouverte dans CCloset (Réglages › Ouvrir une liste partagée, ou glissée dans la fenêtre), elle montre ce qui est déjà installé et ouvre les pages de ce qui manque.
- Taille du dossier Mods dans Entretien, et fenêtre « Les plus lourds » avec les 10 CC qui pèsent le plus.

## 2.0.1 (01/12/2026)

- Trouver du CC : quand The Sims Resource ou Mod The Sims est en maintenance, CCloset le dit clairement au lieu d'afficher des rayons vides. Les rayons se remplissent à nouveau dès que le site revient.

## 2.0.0 (29/11/2026)

- Doublons et conflits : CCloset compare le contenu des `.package`. Deux copies ou deux versions du même CC forment un groupe « Doublon » (bandeau, « Garder celui-ci » met les autres à la corbeille). Deux CC actifs qui modifient les mêmes éléments du jeu sont signalés « Conflit », avec un interrupteur pour chacun et « Ignorer ». Badges sur les cartes, détail dans Réglages › Entretien.
- Après un patch : fenêtre « Mods de script » avec « Voir la page » pour chacun (recherche web si la page est inconnue) et un interrupteur. Les mods coupés à cause du patch sont retenus : un bandeau propose de vérifier leurs mises à jour, « Tout réactiver » les remet d'un coup.
- Packs requis : lus sur la page du CC (section « Packs Needed » de Mod The Sims, description sur The Sims Resource) à l'installation, puis une fois en arrière-plan pour le CC déjà rangé. Badge « 2 packs » sur les cartes de la bibliothèque et de Trouver du CC, ou « Pack manquant » quand le dossier du jeu (registre, Steam, EA app) montre qu'il ne l'a pas.
- Menu d'une carte : « Chercher sa page sur le web » quand la page d'origine est inconnue.
- Reprise du CC déjà installé : CCloset repère le CC de ton dossier Mods qu'il ne connaît pas encore (bandeau, écran d'accueil, Réglages › Entretien) et crée une carte pour chacun. Au choix, il le range par catégorie (jeu fermé) ou le laisse en place. Un dossier de quelques fichiers qui vont ensemble devient un seul CC, les doublons exacts sont ignorés.
- Cache du jeu : `localthumbcache.package` est vidé après chaque ajout, retrait ou désactivation de CC (dès que le jeu est fermé), et à la demande dans Réglages › Entretien. Réglage activé par défaut.
- Visite guidée en 7 étapes : après l'écran d'accueil, une fois pour les utilisateurs existants, et à revoir dans les réglages. Flèches et Échap au clavier.
- Trouver du CC : choix du site en haut de la page. **Mod The Sims** rejoint The Sims Resource, avec les mêmes rayons et sous-rayons (Nouveautés ou Populaires). **CurseForge** passe par son API officielle et n'apparaît que si l'installeur a été construit avec une clé (secret `CF_API_KEY`).
- Aperçus Mod The Sims : titre nettoyé, créateur lu dans la page.
- Assistant 50/50 (icône dans la barre latérale) : retrouve le CC qui pose problème en coupant les suspects en deux à chaque essai. À la fin : laisser le coupable désactivé, le mettre à la corbeille ou le réactiver ; le reste revient comme avant. « Arrêter » remet tout à tout moment.
- Alerte après un patch du jeu : si la version de `GameVersion.txt` change et que des mods de script sont actifs, un bandeau (et une notification) propose de les désactiver.
- Bibliothèque : tri (plus récents, plus anciens, nom, taille) et mode « Sélectionner » pour activer, désactiver ou supprimer plusieurs CC d'un coup (Ctrl A, Échap).
- README réécrit.
- Écran d'accueil au premier lancement : dossier du jeu, dossier surveillé, options du jeu (avec Activer) et téléchargements déjà présents (avec Les ranger), plus le choix de la langue.
- Onglet Historique : tout ce qui a été rangé, supprimé ou refusé, par jour, gardé entre deux lancements (300 derniers). « Annuler » retire un CC rangé (fichiers à la corbeille). L'activité récente quitte les réglages.
- Réglages : chemins tronqués au milieu, chemin complet au survol.
- Version anglaise : langue de Windows par défaut, réglable dans Réglages › Langue. En anglais, les nouveaux dossiers de catégorie sont en anglais (`Mods/Hair/Female/`), le CC déjà rangé ne bouge pas.
- Colonne latérale repliable en rail d'icônes (bouton à côté du nom), automatiquement sous 900 px de large, où elle s'ouvre par-dessus le contenu.
- Cartes : la catégorie et le créateur passent sur deux lignes, la date n'est plus coupée.
- Installeur assisté aux couleurs de CCloset (page d'accueil, page de fin avec « Lancer CCloset »), toujours installé pour l'utilisateur courant.
- Dépôt renommé `Nerow75/ccloset`.
- README pour les joueurs, FAQ, licence MIT, modèles de signalement.

## 1.4.0 (29/11/2026)

- Nouveau nom : **CCloset** (ex-Rangeur CC). Les réglages et la bibliothèque sont repris au premier lancement.
- Nouveau logo (le cintre CC) et palette Rose, police Outfit pour les titres.
- Nouvelle disposition : barre latérale (vues, catégories ou rayons, état de la surveillance), recherche en haut (Ctrl K), barre de titre intégrée aux couleurs du thème.
- Le cintre en filigrane pour les CC sans aperçu.
- L'alerte « mods désactivés » passe dans la barre latérale.

## 1.3.0 (29/11/2026)

- Mise à jour automatique depuis les releases GitHub (au démarrage puis toutes les 6 h, installée au redémarrage).
- Journal et bouton « Copier le diagnostic ».
- Installeur construit et publié par GitHub Actions.

## 1.2.0 (20/11/2026)

- Onglet « Trouver du CC » pour parcourir The Sims Resource par rayons.
- Rangement en sous-catégories (Cheveux › Femme, Meubles › Cuisine…).

## 1.1.0 (20/11/2026)

- Première version publique, sous le nom Rangeur CC : surveillance des Téléchargements, installation automatique du CC Sims 4, rangement par catégorie dans des sous-dossiers de `Mods`.
