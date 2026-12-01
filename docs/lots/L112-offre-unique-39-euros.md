# L112 — Une seule offre payante : 39 €/mois tout compris (décision de Clément, 27/11 13 h 20)

Risque : critique (prix, droits par plan, Stripe Billing). Prioritaire : vente le vendredi 04/12 (Clément, 01/12 5 h 20) ; ne dépend d'aucun autre lot. Décisions déléguées par Clément (« fais au mieux, prends les
décisions nécessaires ») : ne pas les redemander. Il reste « si ça marche » : tout doit pouvoir revenir aux anciennes formules sans perte (rien supprimé).

## Décisions
1. **À la vente** : l'offre gratuite (Essentiel, limites et commission sur les paiements en ligne inchangées) + **une seule offre payante, « DetailFlow »,
   39 €/mois tout compris** (même convention HT/TTC que les prix affichés aujourd'hui), ou **390 €/an** (10 mois). Mensuel par défaut.
2. **Tout compris** = toutes les fonctionnalités livrées (et celles qui arrivent : campagnes pub, automatisations, domaine personnalisé, blog, facture
   électronique de L107…), **0 % de commission**, **30 SMS offerts par mois**, **équipe jusqu'à 3 personnes** (propriétaire compris) ; au-delà, « Nous
   contacter » (aucun prix affiché).
3. **Clients déjà abonnés** (Indépendant 19,90 €, offre Fondateur, toute ancienne formule) : **gardent leur prix** et reçoivent automatiquement tous les
   droits de l'offre à 39 € (aucun changement de prix Stripe pour eux, aucune action de leur part). Un e-mail court les prévient (sans jargon).
4. Indépendant, Performance, Équipe et Fondateur ne sont plus proposés à la vente (page des tarifs, inscription, admin) mais **restent dans le code** :
   pas de suppression de plan technique, de table ni de colonne (règle du cœur). Le retour en arrière = un réglage, documenté dans le rapport.
5. Remise de fidélité : inchangée sur le mensuel, non cumulable avec l'annuel (décision L101). Essai : inchangé.

## Mise en œuvre attendue
- `lib/pricing/plans.ts` : une offre payante affichée, rattachée à un plan technique existant qui reçoit tous les droits (choisir le plus simple : en
  principe ENTERPRISE, ou PRO élargi) ; les anciens abonnés PRO/BUSINESS reçoivent les mêmes droits. PLAN_MATRIX et `enforce.ts` cohérents, contrôles
  serveur (`canUseFeature`, `canCreateWithinLimit` : membres d'équipe ≤ 3).
- `SMS_MONTHLY_INCLUDED_BY_PLAN` : 30 pour l'offre payante et les anciens abonnés payants, 0 pour le gratuit ; textes lus depuis la constante.
- Stripe : `STRIPE_PRICE_ALL_IN_MONTHLY` et `STRIPE_PRICE_ALL_IN_YEARLY` (variables d'env, documentées dans `.env.example`, jamais en dur) ; offre
  annuelle masquée si la variable manque ; `idempotencyKey` partout. Clément crée les deux prix dans Stripe après la fusion (le rapport le dit en 3 lignes).
- Page des tarifs, landing, inscription, écran « Mon abonnement » : deux cartes (Gratuit / DetailFlow 39 €), comparaison simple, aucun « bientôt ».
- Tests de cas limites : nouvel abonné mensuel et annuel, ancien abonné 19,90 € (prix inchangé, droits complets), 4ᵉ membre d'équipe refusé, gratuit
  sans facture électronique ni SMS offerts, variable Stripe absente.

## Page marketing (detailflow.fr) — à refaire dans ce lot
- **Section tarifs** (`components/marketing/v4/pricing.tsx`, `pricing-data.ts`) : deux offres côte à côte, Gratuit et **DetailFlow 39 €/mois**, avec
  bascule Mensuel / Annuel (390 €/an, « 2 mois offerts »). Sous l'offre payante, la liste « tout compris » en lignes simples (pas de grille de cartes) :
  réservation en ligne et site, agenda et tournée, rappels SMS (30 offerts/mois), paiements en ligne sans commission, cartes cadeaux, factures conformes
  et facture électronique, blog et référencement, campagnes pub, équipe jusqu'à 3 personnes. Seulement ce qui est livré ou marqué clairement
  « arrive bientôt » (jamais présenté comme inclus s'il n'existe pas encore). Bouton « Essayer » → inscription.
- **FAQ** (`faq-data.ts`) : retirer toute mention d'Indépendant, Performance, Équipe, Fondateur et des anciens prix ; questions « Que comprend l'offre à
  39 € ? », « Puis-je payer à l'année ? », « Que devient mon abonnement actuel ? » (réponse : vous gardez votre prix et recevez tout).
- **Reste de la landing, pages légales/CGV, inscription (`lib/pricing/desired-plan.ts`), titres et descriptions pour Google** : plus aucun ancien nom ni
  ancien prix ; le titre de la page peut dire « 39 €/mois tout compris ».
- **Ne pas toucher** les sites sur mesure (`components/custom-sites/**`, ex. « Performance » de Rozan n'a rien à voir).
- **Aperçu `.lot-state/L112.apercu.html`** de la section tarifs (téléphone 390 px et ordinateur) avant de coder l'interface.
- Test : aucune occurrence de « Indépendant », « Performance », « Équipe » (comme nom d'offre), « Fondateur », « 19,90 », « 34,90 », « 59,90 » dans
  `components/marketing/**` ni dans les pages publiques.

## Conséquences sur la file
- **L88, L89** (vendre Performance) et **L95** (vendre Équipe) : remplacés par ce lot, ne pas les faire.
- **L93, L94** (comptes collaborateurs, agendas par collaborateur) : à faire quand même, mais rattachés à l'offre unique avec la limite de 3 personnes,
  sans offre séparée.
- **L101** (annuel) : un seul prix annuel, 390 €/an ; le reste de L101 est inchangé. S'il est fait par ce lot, L101 se limite au rappel 15 jours avant
  l'échéance et aux règles de résiliation.

## Décision de Clément (27/11/2026, 17 h 30)
Les deux prix Stripe sont **déjà créés** (mode réel, produit « DetailFlow » : 39 €/mois et 390 €/an) et les variables `STRIPE_PRICE_ALL_IN_MONTHLY`
et `STRIPE_PRICE_ALL_IN_YEARLY` sont **déjà renseignées dans Vercel** (projet DetailFlow). Utiliser exactement ces deux noms de variables ; ne pas
demander de nouveaux prix. Le rapport n'a plus à demander leur création.
