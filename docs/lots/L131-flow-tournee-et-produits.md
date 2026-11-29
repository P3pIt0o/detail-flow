# L131 — Flow : tournée optimisée et suivi des produits

Risque : moyen (calcul d'itinéraire avec l'API Google déjà configurée `GOOGLE_MAPS_API_KEY`, colonnes additives sur la table `products` ; aucun paiement).
Décision de Clément (29/11, 6 h 32) : à faire en même temps que le reste de Flow, pour mercredi. Indépendant de L125.

## Décisions (déjà tranchées)
- **Tournée** (detailers à domicile) : quand un client réserve, Flow propose en priorité les créneaux proches des rendez-vous déjà prévus
  ce jour-là (même quartier), et le point du jour montre l'ordre de passage le plus court avec le temps de route total. Si la carte de tournée
  existe déjà dans DetailFlow, la réutiliser ; sinon ordre de passage simple + bouton « Ouvrir l'itinéraire » (application de navigation du
  téléphone). Garde-fou de coût : au plus un calcul d'itinéraire par jour et par entreprise (`FLOW_ROUTES_MAX_PER_DAY`).
- **Produits** (précisions de Clément, 29/11 6 h 34) : réutiliser l'onglet existant **Produits / Consommables** (`app/admin/(dashboard)/produits`,
  table physique `products` = `productPurchases`), sans rien renommer, avec des colonnes ADDITIVES (migration `scripts/flow-produits-migration.sql`) :
  `containerMl` (bidon de 1, 5, 10, 20, 25 L… choix rapides), `isConcentrate` (concentré ou prêt à l'emploi), `dilutionParts` (dilution 1:N,
  ex. 10 pour 1:10 ; valeurs rapides 1:5, 1:10, 1:20, 1:50, 1:100), `usagePerJobMl` (quantité de produit dilué utilisée par prestation, avec une
  valeur proposée par le pack métier), `stockMl` (reste estimé), `alertJobs` (alerte quand il reste moins de N prestations, 10 par défaut),
  et un lien optionnel vers les prestations qui l'utilisent.
  **Flow invite le detailer à les saisir** : dans le point du jour de la première semaine et sur l'onglet Produits vide, « Dites-moi vos
  5 produits principaux et comment vous les diluez : je suivrai votre consommation et je vous préviendrai avant d'en manquer » ; saisie en
  une minute (nom, bidon, concentré ? dilution, achat) ou dictée. Flow pose les questions de fonctionnement une à une (« Vous diluez votre
  multi-usage à combien ? Pour l'intérieur et l'extérieur pareil ? ») et adapte ses calculs ; il apprend aussi des achats saisis (un bidon
  racheté plus tôt que prévu → il réajuste la quantité par prestation).
  Calculs : prestations restantes = stock × (concentré ? (1 + N) : 1) / quantité par prestation ; coût du produit par prestation à partir du
  prix d'achat (centimes entiers). À chaque prestation terminée, décompte ; sous le seuil → « Il vous reste environ N prestations avec votre
  shampooing : pensez à commander » dans le point du jour ; le coût produit par prestation alimente le calcul du taux horaire réel (L129).
  Aucune commande automatique.

## Très intuitif (exigence de Clément, 29/11)
Une question par écran, valeurs déjà remplies, 3 touches maximum, gros boutons en bas, phrases courtes sans jargon, rien à paramétrer pour commencer.

## Réutilisable dans GroomFlow (décision de Clément, 29/11)
Code dans `lib/flow/` sans mot du métier ; tout ce qui est propre au métier (saisons, délais de relance, produits pré-remplis) dans le pack
métier `lib/flow/packs/detailing/*` ; tables `flow_*` additives ; marque via le module de marque.

## Tests
Itinéraire simulé (aucun appel réseau en test) : créneaux proches proposés en premier, ordre le plus court, limite quotidienne ; décompte
des produits à chaque prestation terminée (concentré et prêt à l'emploi, dilutions 1:5 à 1:100), alerte au seuil, pas de stock négatif, coût
par prestation en centimes entiers, achats existants de l'onglet Produits inchangés ; tenant B ne voit ni ne modifie rien de A.
