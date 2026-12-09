# L159 — Cleanyzer : derniers retours de Tom (réservation plus claire, avis Google qui défilent)

Risque : moyen (site sur mesure d'un seul client, Cleanyzer, et son parcours de réservation). Aucune migration attendue,
aucun paiement modifié en dehors du prix affiché/calculé demandé ci-dessous. PRIORITÉ : passe avant tous les autres lots
(livraison du site, 600 € à la clé pour Clément).

## Demandes de Tom (09/12, messages vocaux) — à appliquer telles quelles

### 1. Avis Google qui défilent sous « Ils ont adoré le résultat »
- Juste sous la section « Ils ont adoré le résultat », un bandeau d'avis Google qui défile tout seul (comme le rappel du
  haut de page) : note moyenne en étoiles + nombre d'avis + les avis eux-mêmes (prénom, étoiles, texte court, date).
- **Connecté en direct** : Tom reçoit souvent de nouveaux avis, rien ne doit être écrit à la main. Réutiliser ce que la
  plateforme sait déjà faire (`getTenantGoogleRating`, `lib/reviews/public.ts`, API officielle Google Places, cache serveur,
  voir L79). Si l'API Places ne renvoie qu'un nombre limité d'avis (5 au maximum), afficher ceux-là en boucle avec la note
  et le nombre réels ; ne JAMAIS inventer ni compléter avec de faux avis. Mention « Avis Google » + lien vers sa fiche.
- Si l'API ne répond pas : la section se masque proprement (pas de chiffre figé, pas d'erreur visible).
- Défilement doux, pause au toucher/survol, respect de `prefers-reduced-motion`, même style néon que le site.

### 2. Réservation, étape 1 « Choisissez votre prestation »
- Aujourd'hui la liste mélange « intérieur, intérieur, intérieur, extérieur, extérieur, extérieur ». Tom veut d'abord
  **deux grandes cases : Intérieur / Extérieur**. Le client touche l'une des deux, puis voit seulement les trois formules
  correspondantes : Éco, Premium, Excellence (intérieur) ou Éco, Premium, Excellence (extérieur). Garder les noms, prix,
  durées et descriptions actuels des formules.
- Quand le client réserve un **nettoyage auto**, il ne doit voir AUCUNE prestation textile (canapé, matelas, tapis,
  moquette…) : le textile passe par la demande personnalisée (décision du 14/10). Retirer ces entrées du parcours auto.

### 3. Réservation, étape 2 « Votre véhicule »
- Ordre des types de véhicule : **Citadine, Berline, SUV** (citadine en premier).
- **Prix SUV** : sur la page du site, le prix SUV est 165 € ; dans la réservation il s'affiche/calcule 160 €. Il faut 165 €
  partout. Trouver d'où vient l'écart (catalogue des prestations/gabarits du tenant vs contenu du site sur mesure) et
  aligner la réservation sur le prix de la page (165 €). Le prix doit être identique à l'écran ET dans le montant calculé
  côté serveur. Ne modifier aucun autre prix. Si l'écart touche plusieurs formules, n'aligner que ce que Tom a demandé
  (le SUV à 165 €) et noter les autres écarts dans le rapport.
- **Plusieurs véhicules, formule différente par véhicule** : aujourd'hui, en ajoutant un 2e véhicule, on ne peut reprendre
  que la formule déjà choisie. Tom veut pouvoir choisir une formule par véhicule (ex. SUV en Intérieur Excellence +
  citadine en Éco) dans la même réservation. Total, durée et créneau calculés sur la somme des deux, côté serveur.
  Si le moteur de réservation partagé ne le permet pas sans risque pour les autres clients, l'activer uniquement pour
  Cleanyzer et expliquer pourquoi dans le rapport. Tests : 2 véhicules / 2 formules → bon total, bonne durée, bon créneau.

### 4. Options (étape 2)
- Placer **« Duo (vapeur + ozone) »** juste sous Ozone et Vapeur (garder son prix actuel), avec « (vapeur + ozone) » entre
  parenthèses dans le libellé.
- Renommer **« Vomi » en « Accident de soirée »** (même prix) : ça couvre bouteille renversée, vomi, etc.
- **Rénovation des phares : -10 % quand elle est prise avec une formule de lavage** (n'importe quelle formule Intérieur ou
  Extérieur, Éco/Premium/Excellence). Afficher l'incitation sur l'option (ex. « -10 % avec une formule de lavage ») et le
  prix remisé dans le récapitulatif. Remise calculée côté serveur en centimes entiers (arrondi au centime), appliquée une
  fois par véhicule qui a à la fois une formule de lavage et la rénovation des phares ; sans formule de lavage, prix normal.
  Tests de cas limites : avec formule → -10 % ; sans formule → plein tarif ; 2 véhicules dont un seul avec formule.
- Ne pas toucher aux autres options (rénovation des phares, désinfection… sont bien).

## À ne pas toucher
Haut de page néon, visite des zones, formules (hors réorganisation ci-dessus), formulaire textile, carte de la zone,
pied de page, couleurs. Aucun autre client ni la page de réservation standard de DetailFlow (tout passe par la
personnalisation Cleanyzer, sauf ce qui doit être corrigé dans le calcul serveur pour que le prix soit juste).

## Avant de coder
Aperçu mobile de l'étape 1 (deux cases puis formules), de l'étape 2 (ordre des véhicules, 2 véhicules avec 2 formules,
options) et du bandeau d'avis.

## Vérification
- Tests verts ; test du calcul 2 véhicules / 2 formules ; test SUV = 165 € (écran et serveur) ; test qu'aucune prestation
  textile n'apparaît dans le parcours auto ; test du masquage des avis si l'API ne répond pas.
- Captures 390 px et 1440 px. Aucune mention d'IA ni de Claude visible.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décision de Clément (09/12 15:57) — tranchée par Apollon par délégation
**Décision :** Le plan et les relectures de L159 n'ont pas de décisions de Clément à intégrer. Le plan reste donc tel qu'il est (il est déjà complet, avec les décisions prises par délégation du 26/11). Comme le lot est critique, il ne doit pas être fusionné sans confirmation humaine explicite de Clément (approbation manuelle, pas automatique). Les corrections de relecture déjà notées dans `.lot-state/L159.review.md` s'appliquent au plan existant, sans prix ni montant nouveau : le SUV Excellence à 165 € vient de la fiche.

## Décisions (09/12 18 h, délégation de Clément — trancher avec l'option la plus logique)
- Fichiers `lib/visits/store.ts` et `lib/admin/client-crm.ts` : appartenaient à L160 (sessions simultanées), retirés de L159 et remis sur la branche L160. Aucune modification de L160 dans L159.
- Textes des deux cases : descriptions factuelles tirées du contenu réel des formules existantes, sans promesse ni chiffre : « Intérieur — habitacle, sièges, tapis, plastiques, vitres intérieures » / « Extérieur — carrosserie, jantes, vitres extérieures ». Pas de texte de vente inventé.
- « Extérieur Premium » n'existe pas dans le catalogue de Tom : NE PAS la créer ni inventer de prix. La case Extérieur affiche les formules extérieures qui existent réellement. Point signalé dans le rapport (Tom l'ajoutera dans son admin avec son prix).
- Choix de la formule par véhicule : un sélecteur « Formule » par véhicule (liste déroulante native, cibles ≥ 44 px), pas de bloc « Changer de formule » supplémentaire.
- MAJEUR sécurité `buildQuote` (lib/booking/pricing.ts) : le tenant doit être passé explicitement par l'appelant (déjà résolu côté serveur), plus de résolution interne qui avale les erreurs ; si la règle -10 % ne peut pas être évaluée, la réservation échoue proprement au lieu de facturer un autre montant que l'écran. Test : écran et serveur donnent toujours le même total.
- Migration Cleanyzer : cibler les lignes par identifiant (ou nom exact + companyId de Cleanyzer), jamais `ILIKE 'suv%'` ; idempotente. Ne pas l'exécuter.
