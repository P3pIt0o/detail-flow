# L158 — Fenêtre « offre de lancement » dans l'espace des detailers non abonnés

Fait par Apollon, en tête de sa file (petit lot, utile tout de suite : l'offre se termine le 31 janvier). Risque : moyen (affichage commercial ;
aucune modification de prix ni de Stripe ; une table ou colonne additive pour mémoriser la fermeture).
Demande de Clément (06/12, 23 h 20) : « Un petit message qu'il y a une offre de 39 € à vie jusqu'au 31 janvier. Après c'est 49 €. S'il clique
dessus, ça leur donne des informations sur l'offre de la formule, que leur prix est validé à vie s'ils souscrivent jusqu'au 31 janvier. Comme un
pop-up, et une fois lu elle part, ou ils peuvent cliquer sur la croix pour enlever la fenêtre. »
Aperçu : `lots/L158-medias/offre-lancement.png` (source HTML à côté).
Modèle : sonnet. Vouvoiement, sans emoji, aucune mention d'IA.

## Règle d'or : aucun prix ni aucune date en dur
Tous les montants, la date et les mentions viennent de `lib/pricing/plans.ts` : ALL_IN_MONTHLY_PRICE_CENTS (39 €), ALL_IN_YEARLY_PRICE_CENTS
(390 €, note « 2 mois offerts »), ALL_IN_REGULAR_MONTHLY_PRICE_CENTS (49 €), LAUNCH_PRICE_ENDS_AT, isLaunchPeriod(), LAUNCH_PRICE_COPY
(guarantee, next, condition « tant que vous restez abonné ») et ALL_IN_PLAN.highlights. Les textes de l'aperçu sont indicatifs : en cas d'écart,
c'est plans.ts qui fait foi (ex. « inscrivez » plutôt que « abonnez » si c'est le mot de LAUNCH_PRICE_COPY).

## Comportement
- Qui la voit : les membres d'une entreprise qui n'a PAS d'abonnement payant actif (offre gratuite, essai, beta, lifetime gratuit), uniquement
  pendant isLaunchPeriod(maintenant). Jamais pour une entreprise déjà abonnée. Jamais sur les pages publiques.
- Quand : à l'ouverture de l'espace admin, une seule fois. Fermée par la croix, « Plus tard », ou après avoir ouvert le détail : elle ne revient
  plus (mémorisée côté serveur par utilisateur et par entreprise, pour qu'elle ne réapparaisse pas sur un autre appareil).
- Fenêtre (écran 1) : pastille « OFFRE DE LANCEMENT », titre « Votre prix bloqué à vie », 39 € / mois avec 49 € barré, une phrase reprenant la
  garantie et la date, bouton « Voir l'offre », lien « Plus tard », croix.
- Détail (écran 2) : mensuel 39 €, annuel 390 € (2 mois offerts), prix après la date 49 €, 3 points (garantie à vie tant que l'abonnement est
  actif ; tout DetailFlow inclus ; un point repris de ALL_IN_PLAN.highlights), encadré « Valable jusqu'au 31 janvier 2027 à 23 h 59 » (formaté
  depuis LAUNCH_PRICE_ENDS_AT, heure de Paris), bouton « M'abonner à 39 € » qui mène au parcours d'abonnement EXISTANT (même lien que la page
  Abonnement ; aucune nouvelle écriture Stripe).
- Accessibilité : focus piégé dans la fenêtre, fermeture à la touche Échap, bouton croix étiqueté « Fermer ».

## Tests
- Affichée pour une entreprise non abonnée pendant le lancement ; jamais pour une entreprise abonnée ; jamais après LAUNCH_PRICE_ENDS_AT.
- Après fermeture (croix, Plus tard ou détail ouvert), elle ne revient pas (même utilisateur, autre session).
- Montants et date rendus depuis plans.ts (changer la constante change l'affichage) ; aucun montant écrit en dur.
- Le tenant B ne lit ni n'écrit l'état de fermeture du tenant A ; companyId vient de requireCompanyMember.
- Migration additive et idempotente si une table est nécessaire (scripts/l158-offre-lancement-migration.sql), non exécutée par l'agent.

## Décision de Clément (06/12, 23 h 28) : aperçu retravaillé validé, « avec de jolies animations »
L'aperçu `lots/L158-medias/offre-lancement.png` (version du 06/12, 23 h 27) est la référence visuelle : en-tête dégradé avec cadenas, prix 39 € en
grand, 49 € barré et pastille « − 10 € / mois », compte à rebours (LAUNCH_PRICE_COPY.countdownLabel, calculé depuis LAUNCH_PRICE_ENDS_AT),
écran détail avec choix Mensuel / Annuel, cartes « Avant le 31 janvier » / « Ensuite », ligne d'économie, liste « Tout est inclus » reprise
de ALL_IN_PLAN.highlights (sans la ligne SMS si elle affiche 0), date limite et bouton fixes en bas. Pas de mention « 0 % de commission ».
- Économie : calculée dans le code ((régulier − lancement) × 12, en centimes), jamais écrite en dur ; masquée si le résultat est ≤ 0.
- Le choix Annuel affiche 390 € / an et le bouton devient « M'abonner à 390 € / an » (même parcours d'abonnement existant, intervalle annuel).

Animations (framer-motion, déjà dans le projet ; sobres, rapides, aucun emoji ni confetti) :
- Ouverture : voile qui s'assombrit en fondu (200 ms), fenêtre qui monte légèrement et grandit de 0,96 à 1 avec un ressort doux.
- Contenu en cascade : cadenas, pastille, titre, prix, texte, compte à rebours, bouton (décalage d'environ 60 ms).
- Cadenas : un reflet lumineux le traverse une fois après l'ouverture ; le point vert de la pastille pulse doucement.
- Prix : le trait sur 49 € se dessine de gauche à droite, puis la pastille « − 10 € / mois » apparaît.
- Compte à rebours : mis à jour chaque minute, le chiffre qui change glisse vers le haut.
- Bouton « Voir l'offre » : léger reflet qui passe toutes les quelques secondes ; réduit à 0,98 à l'appui.
- Passage au détail : glissement latéral ; les cartes et les lignes « Tout est inclus » arrivent en cascade ; bascule Mensuel / Annuel avec
  l'indicateur qui glisse et le prix qui change en fondu.
- Fermeture : fondu et légère descente (150 ms).
- Respecter prefers-reduced-motion : aucune animation de mouvement, simples fondus.
- Aperçu `.lot-state/L158.apercu.html` animé, repris de l'aperçu validé.
- Si l'abonnement annuel n'est pas encore achetable en libre-service dans le code (parcours existant), masquer la bascule Mensuel / Annuel plutôt que de créer un parcours : le noter dans le rapport.

## Décisions du 07/12 (Claude, pour Clément — relectures)

- **Économie annoncée en annuel** : toujours calculée depuis `lib/pricing/plans.ts` (490 € − 390 € = 100 € par an aujourd'hui), jamais un chiffre écrit en dur. La carte « Ensuite » affiche le prix annuel normal en mode Annuel.
- **Qui voit la fenêtre** : jamais un compte qui a déjà un accès payé ou offert (abonnement Stripe, licence à vie ou Fondateur) ; s'appuyer sur la même règle que le paiement.
- Le compte à rebours suit l'aperçu validé (tuiles), si c'est simple ; sinon la version en ligne est acceptée.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Pour les clients
Rien à annoncer.
