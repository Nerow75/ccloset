# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(Application de bureau Windows en Electron : interface HTML/CSS dans une fenêtre native, icône dans la zone de notification.)

## Users

Joueurs des Sims 4 sur PC Windows qui téléchargent du contenu personnalisé (CC) et des mods, surtout sur The Sims Resource. Public visé : la communauté Sims internationale, majoritairement anglophone ; l'interface est aujourd'hui en français, première base d'utilisateurs (amis de l'auteur et leur entourage). Ils ne sont pas techniciens : ils veulent jouer avec leur CC sans manipuler l'arborescence de `Documents\Electronic Arts\Les Sims 4\Mods`.

## Product Purpose

Surveiller le dossier Téléchargements et installer seul chaque CC au bon endroit (`Mods/<Catégorie>/<Sous-catégorie>/<Nom>/`, `Tray/` pour les lots et Sims), avec aperçu, bibliothèque, activation et désactivation. Succès : le joueur télécharge comme d'habitude et retrouve son CC en jeu sans rien avoir déplacé.

## Positioning

- Zéro effort : aucune étape après le clic sur Télécharger, l'app range en arrière-plan.
- Gratuit, open source, sans compte, sans publicité ; ne contourne rien sur TSR (le téléchargement se fait sur le site).
- Trouver du CC : parcourir TSR par rayons clairs (Cheveux › Homme, Meubles › Cuisine) et reclasser les nouveautés mal catégorisées.

## Operating Context

L'app tourne en permanence dans la zone de notification et se lance avec Windows. Le joueur alterne entre son navigateur (TSR), le jeu et l'app ; il ouvre la fenêtre pour vérifier un rangement, désactiver un CC ou en chercher de nouveaux. Notifications Windows à chaque installation.

## Capabilities and Constraints

- Formats : `.package`, `.ts4script`, `.zip`, `.rar`, `.7z`, fichiers Tray.
- Catégories : Cheveux, Vêtements, Chaussures, Accessoires, Maquillage, Peau et yeux, Meubles et objets, Construction, Poses et animations, Animaux, Mods de gameplay, Lots et Sims, Autres.
- Mises à jour automatiques via les releases GitHub (depuis la 1.3.0), journal et diagnostic.
- Installeur non signé : avertissement SmartScreen accepté (signature payante écartée).
- Nom : CCloset (anciennement Rangeur CC) ; traduction anglaise de l'interface à venir.

## Brand Commitments

- Ne pas utiliser le plumbob ni d'élément de marque EA / Les Sims (marques déposées) dans le logo ; « Sims 4 » seulement en description.
- Pas de rapprochement trompeur avec TSR ou EA : outil indépendant.

## Evidence on Hand

- Releases GitHub 1.1.0 à 1.4.0 (Nerow75/ccloset, ex-rangeur-cc).
- Aucun témoignage, chiffre d'utilisation ou presse : ne pas en inventer.

## Product Principles

1. Le joueur ne doit jamais avoir à toucher le dossier Mods.
2. Rien de caché ni de destructif : corbeille plutôt que suppression, sauvegarde avant de modifier les options du jeu.
3. Respect des sites de CC : on y renvoie, on ne les contourne pas.
4. Clair pour un non-technicien : mots du joueur, pas du système.
