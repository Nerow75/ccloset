# Design

Système visuel de CCloset, relevé sur l'app construite (`src/renderer/style.css`, `assets/`). Direction choisie : **Rose**, une app sobre et haut de gamme (esprit Linear, Raycast, Arc) avec un seul accent rose. Pas de concept décoratif : la couleur et la précision font l'identité.

## Principes

- **Un seul accent.** Le rose marque l'action principale, l'état actif (interrupteurs, onglet, filtre) et la marque. Rien d'autre n'est rose.
- **Neutres teintés.** Les gris tirent légèrement vers le prune, jamais un gris pur.
- **Le CC est la couleur.** Les aperçus des CC sont colorés et chargés : l'interface reste calme autour d'eux (cartes à filet fin, ombres discrètes).
- **Sombre et clair égaux.** L'app suit le thème Windows ; les deux modes sont conçus, aucun n'est une inversion de l'autre.

## Couleurs

Jetons dans `:root` de `src/renderer/style.css`.

| Jeton | Clair | Sombre | Rôle |
|---|---|---|---|
| `--bg` | `#faf8fa` | `#121014` | Fond de fenêtre |
| `--surface` | `#ffffff` | `#1a171c` | Cartes, champs, tiroir |
| `--surface-2` | `#f4eff3` | `#231f26` | Survol, fonds d'aperçu, segments |
| `--ink` | `#1c1520` | `#f1ecf2` | Texte principal |
| `--muted` | `#74687a` | `#9a8f9e` | Texte secondaire (≥ 4,9:1) |
| `--line` | `#ece4ea` | `#2a252d` | Filets et bordures de cartes 1 px |
| `--line-strong` | `#ddd2da` | `#3a333e` | Bordures de champs et boutons, survol des cartes |
| `--accent` | `#c92a6a` | `#ff7ab6` | Action principale, état actif |
| `--accent-ink` | `#ffffff` | `#2a0716` | Texte sur l'accent (5,2:1 et 7,6:1) |
| `--accent-soft` | `#fceaf2` | `#3a1a2b` | Fond d'élément actif |
| `--mark-cc` | `#c92a6a` | `#ff7ab6` | Les deux C du symbole dans l'interface |
| `--warn` / `--warn-soft` | `#9a5a00` / `#fcf1e1` | `#f0b35a` / `#2b2416` | Alertes (options du jeu) |
| `--danger` / `--danger-soft` | `#c62828` / `#fdecec` | `#ff6b6b` / `#331b1d` | Erreurs, suppression |

En clair, l'accent est plus foncé (`#c92a6a`) pour rester lisible en texte blanc ; le rose vif `#ff7ab6` est réservé au mode sombre et au logo.

## Logo

Un cintre dessiné d'un seul trait à bouts ronds : le crochet repose sur deux C entrelacés, qui forment le « CC » de CCloset. Nom en Outfit Medium (OFL), vectorisé.

Fichiers dans `assets/brand/` :

| Fichier | Usage |
|---|---|
| `ccloset-logo.svg`, `-dark`, `-rose`, `-white` | Logo horizontal (défaut), fond sombre, C en rose, blanc sur couleur |
| `ccloset-logo-stacked.svg`, `-dark` | Logo empilé, formats carrés |
| `ccloset-wordmark.svg`, `-dark` | Nom seul |
| `ccloset-symbol.svg`, `-rose`, `-dark`, `-white` | Symbole seul (diminutif) |
| `ccloset-icon.svg`, `-dark` | Icône d'app, carré arrondi |
| `ccloset-icon-small.svg` | Icône à trait épais pour 16 à 32 px |

- Icône : carré arrondi (rayon 15/64) en dégradé `#ff86bd` → `#f2609f`, cintre prune `#2a0716`. `assets/logo.svg` en est une copie.
- `icon.png` (512), `icon.ico` (16 à 256 ; master « small » jusqu'à 32 px) et `tray.png` (32) sont générés depuis ces SVG.
- Logo horizontal : symbole haut de 1,9 fois la capitale, centré sur elle, espace de 0,32 capitale.
- Espace libre : la hauteur du crochet. Taille minimale : 96 px de large pour le logo, 24 px pour le symbole.
- Pas de plumbob ni d'élément de marque EA ; ne pas changer la police du nom ni ajouter d'ombre au trait.

## Typographie

Titres et nom de l'app en **Outfit** 500/600 (police de la marque, embarquée dans `src/renderer/fonts/`, licence OFL). Interface en `Segoe UI Variable Text`. Texte de base 14 px / 1,45. Chiffres alignés en `tabular-nums` dans les compteurs.

## Formes et profondeur

- Rayon `--radius` 12 px (cartes, bannières, sections des réglages), 9 px pour boutons et champs, pilule pour les filtres et badges.
- Hauteur de contrôle `--ctl` 34 px (boutons, recherche, liste des catégories).
- Cartes : fond `--surface`, filet `--line` 1 px, sans ombre au repos ; survol en `--line-strong` + `--shadow-lift`. Aperçu manquant : le cintre en filigrane.
- Disposition : barre du haut (48 px) + colonne latérale (224 px) + contenu ; seul le contenu défile. Fond `--chrome` (`#f3eef2` / `#0e0c10`) pour la barre et la colonne, `--bg` pour le contenu.
- Barre du haut = barre de titre Windows (`titleBarStyle: 'hidden'` + `titleBarOverlay` aux couleurs du thème) : icône d'app miniature et nom en Outfit au-dessus de la colonne, recherche centrée (Ctrl K, Échap pour effacer). Elle sert de poignée de déplacement.
- Colonne : les deux vues (Ma bibliothèque avec son nombre de CC, Trouver du CC), puis les catégories de la bibliothèque avec leur compte ou les rayons TSR, puis en pied l'état de la surveillance (passe en encart orange avec bouton quand le jeu bloque le CC ou que le dossier du jeu manque) et trois raccourcis : dossier Mods, TSR, réglages.
- Colonne repliable : le bouton à droite du nom la réduit en rail de 58 px (icônes des vues, pastille de surveillance, orange en cas d'alerte, et raccourcis). Sous 900 px elle est toujours en rail et le bouton l'ouvre par-dessus le contenu, avec un voile.
- Cartes : nom sur deux lignes max, puis la catégorie, puis « créateur · date » où seule la partie créateur s'abrège.
- Contenu : en-tête (titre de la catégorie, nombre de CC, filtre Tout / Actifs / Désactivés ou Nouveautés / Populaires), sous-catégories en pastilles avec compte, puis la grille.
- Historique : une vue de la colonne, groupée par jour (« Aujourd'hui », « Hier », puis la date), une liste par jour dans une carte ; chaque ligne : vignette ou icône d'état 44 px, nom et destination, heure, puis Ouvrir le dossier et Annuler.
- Premier lancement : carte centrée de 580 px sur voile, cintre, titre, puis une ligne par élément détecté (pastille rose cochée ou orange « ! », texte, action à droite), langue et « C'est parti » en pied.
- Chemins : tronqués au milieu (début abrégé, deux derniers dossiers lisibles), chemin complet au survol.
- Voile de tiroir `--scrim`.

## Détails navigateur

Sélection de texte teintée d'accent, curseur de saisie en accent, barres de défilement fines en `--muted`. Focus visible : contour 2 px en accent.

## Mouvement

Apparition d'un nouveau CC : 0,4 s, `cubic-bezier(.16, 1, .3, 1)` (ease-out exponentiel, sans rebond). Transitions de survol 0,15 s. Tout est coupé sous `prefers-reduced-motion`.
