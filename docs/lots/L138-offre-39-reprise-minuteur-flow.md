# L138 — Offre unique 39 € (reprise de L112 sur la version actuelle) + minuteur jusqu'au 31/01 + section Flow avec captures — À LIVRER AUJOURD'HUI

**Remplace L112** (codé sur une base trop ancienne : conflits avec main, et le minuteur / la section Flow sont arrivés après son démarrage).
Point de départ : partir de main ACTUEL (Flow, boutique, domaines y sont), puis reprendre le travail déjà fait de L112 au lieu de le recoder :
`git checkout origin/lot/L112-offre-unique-39-euros -- components/marketing/v4/pricing.tsx components/marketing/v4/pricing-data.ts components/marketing/v4/faq-data.ts`
(et les fichiers de `lib/pricing`, `lib/licensing`, `lib/billing` touchés par L112 : `git diff --stat origin/main...origin/lot/L112-offre-unique-39-euros`),
en réglant les écarts avec main à la main. Ensuite ajouter ce qui manque : minuteur, passage à 49 €, section Flow, captures (voir « Compléments du 01/12 »).
Les relecteurs de L112 avaient trouvé des oublis réels : relire `docs/lots/L112-*.md` et corriger tout ce qui y est signalé.
**Réutiliser ce qui existe déjà dans GroomFlow (Clément, 01/12, 8 h 19 : « il a déjà codé la même chose sur le site de GroomFlow »)** :
le minuteur et la carte de prix de lancement sont déjà faits dans le dépôt GroomFlow sur ce PC (`~/groom-flow`, branche main) :
`components/marketing/groom/offer-clock.tsx` (compte à rebours), la carte de prix et ses textes dans `components/marketing/groom/copy.ts`
(fiche GroomFlow L321 « carte tarif claire et compte à rebours »). Copier ce code dans DetailFlow (`components/marketing/v4/…`) et l'adapter :
marque et couleurs via `lib/brand.ts` / le style v4 de DetailFlow, montants et date lus dans `lib/pricing/plans.ts` ; ne rien modifier côté GroomFlow.
Fait par Johnny (ouvrier 3, compte de Cindy, avec l'accord de Clément et de Cindy le 01/12 à 8 h 14). Modèle : sonnet. Ne dépend d'aucun autre lot.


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
  annuelle masquée si la variable manque ; `idempotencyKey` partout.
- Page des tarifs, landing, inscription, écran « Mon abonnement » : deux cartes (Gratuit / DetailFlow 39 €), comparaison simple, aucun « bientôt ».
- Tests de cas limites : nouvel abonné mensuel et annuel, ancien abonné 19,90 € (prix inchangé, droits complets), 4ᵉ membre d'équipe refusé, gratuit
  sans facture électronique ni SMS offerts, variable Stripe absente.

## Page marketing (detailflow.fr) — à refaire dans ce lot
- **Section tarifs** (`components/marketing/v4/pricing.tsx`, `pricing-data.ts`) : deux offres côte à côte, Gratuit et **DetailFlow 39 €/mois**, avec
  bascule Mensuel / Annuel (390 €/an, « 2 mois offerts »). Sous l'offre payante, la liste « tout compris » en lignes simples (pas de grille de cartes) :
  réservation en ligne et site, agenda et tournée, rappels SMS (30 offerts/mois), paiements en ligne sans commission, cartes cadeaux, factures conformes
  et facture électronique, blog et référencement, campagnes pub, équipe jusqu'à 3 personnes. Seulement ce qui est livré ou marqué clairement
  « arrive bientôt » (jamais présenté comme inclus s'il n'existe pas encore). Bouton « Essayer » → inscription.
- **Mise à jour du 01/12 (capture de Clément du site en ligne)** : la liste de l'offre à 39 € met **Flow en tête**, parce que c'est l'argument n° 1 :
  « Flow, votre assistant : il trouve des clients professionnels autour de vous, relance vos clients au bon moment (météo, entretien) et prépare vos
  publications Instagram ». Puis ce qui est maintenant en ligne : domaine personnalisé (L92), boutique partenaires (L111), point du jour (L129).
  Plus aucun bloc « Prochainement » ni « Bientôt disponible » pour ce qui est déjà livré ; les campagnes pub restent « arrive bientôt » tant que L100
  n'est pas fusionné. L'essai reste de 30 jours sans carte bancaire (bouton « Essayer 30 jours gratuitement »). Carte gratuite : textes actuels conservés
  (10 devis et 10 factures / mois, commissions), mais « Clients & véhicules » reste tel quel (DetailFlow).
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

## Stripe (précision de Clément du 27/11, 17 h 30)
Les deux prix Stripe sont **déjà créés** (mode réel, produit « DetailFlow » : 39 €/mois et 390 €/an) et les variables `STRIPE_PRICE_ALL_IN_MONTHLY`
et `STRIPE_PRICE_ALL_IN_YEARLY` sont **déjà renseignées dans Vercel** (projet DetailFlow). Utiliser exactement ces deux noms de variables ; ne pas
demander de nouveaux prix. Le rapport n'a plus à demander leur création.

## Compléments du 01/12, 5 h 33 — à livrer AUJOURD'HUI (priment sur ce qui précède en cas d'écart)
« Il faut mettre un minuteur et une date limite jusqu'au 31 janvier, l'offre à 39 €. Ensuite ça passe à 49 €. Et il faut présenter Flow dans le même
style que tout le site internet. Prends des captures, fais tout ce qu'il faut. Je veux que ce soit fait aujourd'hui. »
1. **Prix de lancement** : 39 €/mois (390 €/an) pour toute inscription jusqu'au **31 janvier 2027 à 23 h 59, heure de Paris** ; ce prix reste celui de
   l'abonné tant qu'il reste abonné (garanti à vie, même règle que GroomFlow). À partir du 1er février 2027 : **49 €/mois (490 €/an)** pour les nouvelles
   inscriptions. Date et montants dans `lib/pricing/plans.ts` (une seule source), jamais en dur ailleurs.
2. **Minuteur** sur la carte à 39 € et en haut de la section tarifs : jours, heures, minutes, secondes jusqu'au 31/01/2027 23 h 59 (Paris), rendu côté
   serveur avec la valeur de départ puis mis à jour côté navigateur (aucun saut au chargement). Sous le prix, une ligne courte : « Prix garanti à vie si
   vous vous inscrivez avant le 31 janvier ». En petit : « Ensuite 49 €/mois pour les nouvelles inscriptions ». Après la date : le minuteur disparaît
   seul et la carte affiche 49 € (test avec horloge simulée la veille, le jour J à 23 h 59 et le 01/02 à 0 h 00).
3. **Stripe** : `STRIPE_PRICE_ALL_IN_MONTHLY` / `STRIPE_PRICE_ALL_IN_YEARLY` = prix de lancement (39 € / 390 €), déjà créés et renseignés dans Vercel ; `STRIPE_PRICE_ALL_IN_MONTHLY_49` / `STRIPE_PRICE_ALL_IN_YEARLY_490` pour après le 31/01 (documentées dans
   `.env.example` ; Clément les créera avant février, le rapport le rappelle en une ligne). Choix du prix côté serveur selon la date d'inscription.
4. **Section Flow sur la landing**, dans le même style que le reste du site (mêmes composants, typographie, couleurs, espacements que les sections v4
   existantes ; aucune carte en plus, aucun emoji, aucune mention d'IA ou de modèle) : titre court qui vend Flow (ex. « Flow s'occupe de trouver vos
   clients »), 3 bénéfices (clients pros autour de vous ; relances au bon moment, météo et entretien ; publications Instagram préparées), point du jour.
   Placée juste après le haut de page, et Flow en tête de la carte à 39 €.
5. **Captures réelles** : prises par toi avec Playwright sur l'application en local, compte de démonstration aux données inventées réalistes (prénoms
   courants, prestations de detailing, aucune donnée de vrai client, aucun nom de tenant réel) : page Flow (point du jour), recherche de prospects,
   réglages des relances, aperçu Instagram. Format téléphone, deviceScaleFactor 2, optimisées (WebP), rangées dans `public/marketing/flow/`, avec des
   textes alternatifs. Même cadre de téléphone que les captures déjà utilisées sur la landing.
6. Aperçu `.lot-state/L112.apercu.html` (tarifs + section Flow, téléphone 390 px et ordinateur) approuvé automatiquement (feu vert de Clément), puis code.
   Si le lot complet ne tient pas dans la journée, livrer d'abord la partie site (tarifs, minuteur, section Flow) et l'abonnement ensuite, dans le même lot.

## Textes de la section Flow (Clément, 01/12, 5 h 33 : « mettre en avant les arguments de vente : Flow s'adapte à vous, vous écoute, vous propose de prospecter » — mots qui vendent)
Utiliser ces textes tels quels (ajuster seulement la longueur si la mise en page l'exige ; aucun emoji, aucune mention d'IA) :
- Titre : **« Pendant que vous travaillez, Flow remplit votre agenda. »**
- Sous-titre : « Votre assistant intégré à DetailFlow. Il apprend votre façon de travailler et vous dit chaque matin quoi faire pour gagner des clients. »
- Bénéfice 1 — **« Il s'adapte à vous »** : « Chaque matin, 1 à 3 actions choisies pour votre activité. Ce que vous acceptez ou refusez, Flow le retient : plus vous l'utilisez, plus il vise juste. »
- Bénéfice 2 — **« Il vous écoute »** : « Après chaque prestation, il vous demande comment ça s'est passé. Une remarque, un client difficile, une durée sous-estimée : il en tient compte pour la suite. »
- Bénéfice 3 — **« Il vous trouve des clients pros »** : « Garages, concessions, loueurs autour de chez vous : Flow vous dit qui contacter et prépare le message. Vous n'avez plus qu'à l'envoyer. »
- Bénéfice 4 — **« Vos clients reviennent »** : « Entretien qui approche, beau temps annoncé : vos clients reçoivent un message de votre part au bon moment. »
- Bénéfice 5 — **« Votre Instagram ne dort plus »** : « Vos photos de prestations deviennent des publications prêtes à partir. »
- Bouton : « Essayer Flow 30 jours gratuitement » → inscription.
- Sur la carte à 39 €, première ligne : « Flow, votre assistant qui trouve vos clients ».
Chaque bénéfice illustré par une des captures réelles (point du jour, débrief après prestation, recherche de prospects, réglages des relances, aperçu Instagram).
