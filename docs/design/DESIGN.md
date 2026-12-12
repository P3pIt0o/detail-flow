---
nom: DetailFlow
version: 1 (12/12/2026)
s_applique_a: admin, Flow, super-admin, réservation, landing detailflow.fr
ne_s_applique_pas_a: sites sur mesure des clients (voir docs/design/sites/<client>.md)
couleurs:
  # Admin, Flow, réservation (thème sombre, app/globals.css :root)
  fond: "oklch(0.16 0.015 260)"          # bleu-noir profond
  surface: "oklch(0.20 0.018 260)"       # --card
  surface_2: "oklch(0.27 0.02 260)"      # --secondary
  texte: "oklch(0.97 0.005 260)"
  texte_secondaire: "oklch(0.72 0.02 260)"   # --muted-foreground
  marque: "oklch(0.62 0.20 255)"         # bleu électrique (--primary, --accent, --ring)
  succes: "oklch(0.80 0.14 163)"
  alerte: "oklch(0.82 0.15 75)"
  erreur: "oklch(0.62 0.23 25)"
  filet: "oklch(1 0 0 / 10%)"            # --border
  # Landing detailflow.fr (classe .df-mkt, thème clair)
  landing_fond: "oklch(0.99 0.003 255)"
  landing_texte: "oklch(0.20 0.02 262)"
  landing_marque: "oklch(0.56 0.21 258)"
typographie:
  famille: "Geist (--font-sans), Geist Mono (--font-mono) pour les chiffres alignés et les codes"
  echelle_px: [12, 14, 16, 18, 22, 28, 36, 48]
  corps_minimum_px: 14
  graisses: "400 texte, 500 libellés, 600 titres d'écran, 700 chiffres clés ; jamais plus de 3 graisses par écran"
rayons: "--radius 0.75rem ; petits éléments radius-sm/md, fenêtres et feuilles radius-xl ; un même niveau = un même rayon"
espacement: "grille de 4 px ; marges d'écran 16 px sur téléphone, 24-32 px sur ordinateur"
---

# Charte de design DetailFlow

Lis ce fichier AVANT tout lot qui touche l'interface, et relis la section « Relecture » avant de committer.
Les valeurs viennent de `app/globals.css` : si tu changes une couleur, change-la là-bas, puis ici.

## Pour qui on dessine
Des detailers automobiles, souvent seuls, sur le terrain, téléphone en main, gants ou mains mouillées.
Ils ne sont pas informaticiens. Ils doivent comprendre un écran en 2 secondes et agir d'un pouce.

## Identité
- Sombre premium, bleu électrique sur bleu-noir. Le bleu de marque sert aux actions et à l'état actif,
  jamais à la décoration de grandes surfaces.
- Sobre et précis, comme un bon outil d'atelier : peu d'effets, beaucoup de netteté.
- Aucune mention de « IA », aucun emoji dans l'interface, vouvoiement partout.

## Mise en page
1. Mobile d'abord : actions principales en bas de l'écran, cibles d'au moins 44 px, texte d'au moins 14 px.
2. Un écran = une question. Le titre d'écran dit ce que l'on fait ici.
3. Listes à filets (séparateur `border-border`) plutôt que des cartes partout. Une carte seulement pour un
   objet qu'on ouvre (une réservation, un client) ou un bloc qu'on doit isoler.
4. Hiérarchie par la typographie (taille, graisse, couleur secondaire) avant les bordures et les fonds.
5. Une seule action principale par écran (bouton plein bleu). Les autres en bouton secondaire ou lien.
6. Chiffres (prix, durées, compteurs) en chiffres tabulaires, alignés à droite dans les listes.
7. Toute action répond en moins de 100 ms (état local ou optimiste). Pas de spinner plein écran.

## Composants
- shadcn/ui (Base UI) de `components/ui` : ne recrée pas un bouton, un champ ou une feuille qui existe déjà.
- Formulaires : valeurs par défaut sensées, jamais un formulaire vide ; libellé au-dessus du champ.
- Erreurs : ce qui s'est passé + quoi faire, en une phrase, sous le champ concerné.
- États vides : une phrase qui dit quoi faire + le bouton qui le fait.
- Icônes : lucide-react, taille 16-20 px, toujours accompagnées d'un texte sauf dans une barre d'onglets connue.

## Textes
- Français simple, vouvoiement, phrases courtes, verbes d'action sur les boutons (« Enregistrer », « Envoyer le devis »).
- Le bouton et la confirmation portent le même mot (« Publier » → « Publié »).
- Aucun jargon technique ni anglicisme à l'écran (« tenant », « slug », « checkout », « lead », « webhook »…).
- Aucun prix, chiffre, avis ou label inventé.

## À ne jamais faire (rendu « par défaut » qui fait générique)
- Tout découper en cartes identiques avec la même ombre grise.
- Dégradés décoratifs, halos, lueurs, glassmorphism sans raison.
- Petites étiquettes EN MAJUSCULES espacées au-dessus de chaque titre.
- Un seul mot du titre mis en couleur ou en italique pour « faire design ».
- Flèche « → » ajoutée au texte de chaque bouton ou lien.
- Animations d'apparition sur chaque bloc au défilement.
- Numérotation 01 / 02 / 03 sur un contenu qui n'est pas une suite d'étapes.

## Relecture avant de committer (obligatoire pour un lot d'interface)
Regarde l'écran en 390 px de large puis en 1280 px (aperçu ou capture) et vérifie :
1. Je comprends l'écran en 2 secondes ; l'action principale est évidente et au pouce.
2. Contraste du texte d'au moins 4,5:1 ; rien sous 14 px ; cibles d'au moins 44 px.
3. Aucune règle de « À ne jamais faire » n'est enfreinte.
4. Couleurs et rayons viennent des variables du thème (pas de couleur en dur hors des sites sur mesure).
5. Textes : vouvoiement, pas de jargon, pas d'emoji, erreurs utiles.
6. Clavier : focus visible ; `prefers-reduced-motion` respecté.
Écris le résultat de cette relecture (une ligne par point) dans le rapport du lot.

## Sites sur mesure des clients
Chaque client a sa propre identité, différente de DetailFlow et des autres clients : jamais la charte
DetailFlow sur leur site. Leur charte est dans `docs/design/sites/<client>.md` (cleanyzer, rozan, spirit-acs…),
écrite d'après le code existant de `components/custom-sites/<client>`. Un nouveau site sur mesure commence par
sa fiche de charte, avant le code.
