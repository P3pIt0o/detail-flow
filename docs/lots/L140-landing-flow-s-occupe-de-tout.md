# L140 — Landing : « Flow s'occupe de tout », 4 douleurs du detailer, visuels pros

Risque : moyen (site marketing, textes de vente). Ne dépend d'aucun lot. Fait par Johnny (ouvrier 3, compte de Cindy, accord de Clément du 01/12).
Modèle : sonnet. Aperçu `.lot-state/L140.apercu.html` approuvé automatiquement (feu vert de Clément), puis code.
Demande de Clément (01/12, 16 h 14) : « Le site marketing est bien comme ça. Il faut changer le titre […] mettre "Flow s'occupe de tout",
des visuels pros sur des sujets douloureux […] quelque chose avec de l'impact. »

## Ce qui ne bouge pas
Tout ce que L138 a mis en ligne (offre unique 39 €, minuteur jusqu'au 31/01, 49 € ensuite, tarifs, FAQ) reste tel quel. On ne refait pas le site.

## 1. Haut de page
- Titre : **« La plateforme des detailers avec son propre assistant. »** — sous-titre : **« Flow s'occupe de tout. »**
  (Clément a proposé « la première plateforme de France avec votre assistant personnel » : « la première de France » est une affirmation qu'on ne
  peut pas prouver ; elle n'est utilisée QUE si la fiche reçoit plus bas la mention « Titre "première de France" confirmé par Clément ».)
  **Titre "première de France" confirmé par Clément (01/12, 16 h 24 : « Il n'y a personne qui fait ça encore, aucune plateforme n'a d'assistant
  comme Flow »)** → titre : « La première plateforme de France avec votre assistant personnel. » — sous-titre : « Flow s'occupe de tout. »
- Un seul bouton : « Essayer Flow 30 jours gratuitement ». Le minuteur de L138 reste visible.

## 2. Section « Flow s'occupe de tout » : 4 douleurs, 4 réponses (une par écran, grand format, alternées gauche / droite)
Chaque bloc : la douleur en grand (question courte), la réponse de Flow en dessous, un visuel pro à droite (ou à gauche).
1. **« Vous ne trouvez pas de clients ? »** → « Flow trouve les garages, concessions et loueurs autour de vous, et les contacte pour vous. »
2. **« Vous perdez du temps à relancer, vous êtes perdu dans vos prospects ? »** → « Flow relance chaque client et chaque prospect au bon moment. Vous voyez tout au même endroit. »
3. **« Il pleut demain ? »** → « Flow a déjà prévenu vos clients et leur propose un autre créneau. »
4. **« Pas le temps de publier sur vos réseaux ? »** → « Flow prépare la publication et rédige la description à votre place. »
Phrase de fin de section : « Vous faites ce que vous aimez. Flow fait le reste. » + bouton d'essai.

**Règle d'honnêteté (obligatoire)** : un texte ne promet que ce que l'application fait réellement au moment de la mise en ligne.
- Bloc 1 « les contacte pour vous » et bloc 3 « leur propose un autre créneau » : n'afficher cette version que si la fonction existe dans main
  (prospection automatique et proposition de nouveau créneau en cas de pluie : lot L137). Sinon, version du jour :
  bloc 1 « Flow trouve les garages, concessions et loueurs autour de vous et prépare le message à envoyer » ;
  bloc 3 « Flow vous prévient et prépare le message pour décaler vos clients ». Les deux versions sont dans le code (constante unique),
  la bascule se fait en changeant une seule valeur quand L137 est en ligne.
- Aucun chiffre inventé, aucun faux avis, aucune mention d'IA ni de modèle.

## 3. Visuels pros (le point le plus important)
- Pour chaque bloc, une composition soignée : un vrai écran de l'application dans un cadre de téléphone (captures réelles fournies par Clément
  dans `public/marketing/flow/` ; tant qu'elles manquent, maquette d'écran fidèle aux vrais composants, jamais d'écran inventé qui n'existe pas),
  posé sur un fond sobre de la charte, avec UN élément concret qui illustre la douleur (une notification « Pluie demain 9 h », une liste de
  prospects avec leur statut, une publication prête avec sa description, une relance envoyée).
- Les 10 règles de rendu : pas de dégradé, pas de verre flou, pas de halo, aucun emoji, pas de texte qui apparaît lettre par lettre, de vrais écrans,
  jamais trois cartes identiques, une seule chose à la fois, couleurs et police de la marque, tout revérifier à la fin.
- Animation : une seule, à l'entrée de chaque bloc (l'écran glisse et la notification apparaît), respect de « réduire les animations ».
- Mobile d'abord (390 px) puis ordinateur ; images optimisées (WebP), textes alternatifs.

## Tests
- Les deux versions des blocs 1 et 3 (fonction présente / absente) ; aucune phrase « contacte pour vous » / « autre créneau » sans la fonction.
- Le minuteur et l'offre de L138 inchangés ; rendu sans erreur d'accessibilité majeure.
