# L152 — Flow remplit les jours creux tout seul : la prestation habituelle de chaque client, à prix réduit

Fait par Johnny (ouvrier 3, compte de Cindy), après L151. Risque : critique (messages envoyés aux clients du detailer, réduction appliquée au prix,
tenants). Dépend de : moteur de promotions existant (`lib/booking/promotions/*`), créneaux libres L103 (`lib/admin/agenda-slots.ts`), envois
SMS / e-mail existants (crédits SMS, désinscriptions), L151 (présentation des propositions de Flow).
Demande de Clément (05/12, 17 h 35) : « On pouvait proposer un message sur une journée qui n'était pas remplie à nos clients. Mais il faudrait
directement proposer une offre, par exemple moins 10 € sur votre prestation aujourd'hui, pour que ça ait du sens d'envoyer un message pour remplir son agenda. »
Aperçu validé à reprendre : `lots/L152-medias/apercu.html` (+ `apercu-offre-jour-creux.png`) → `.lot-state/L152.apercu.html`, approuvé automatiquement.
Modèle : sonnet (plus aucun opus).

## Complément de Clément (05/12, 17 h 38), qui REMPLACE la version « une offre pour tous »
« Sur chaque client, s'il a l'habitude de réserver telle prestation, Flow lui propose la même prestation à un tarif réduit que le detailer
autorise (10 € par exemple). Il faut que ce soit fait automatiquement par le cerveau de Flow, un écosystème qui tourne, vivant. »

## Décisions (déjà tranchées)

- **07/12 — lien dans le message de l'offre** (point ouvert de la relecture) : utiliser le lien court de réservation `/r/<slug>` livré par L108 (en ligne depuis le 06/12) s'il suffit d'appeler la fonction existante ; sinon le lien long est accepté tel quel. Aucune question à poser à Clément.
- **07/12 — points MAJEUR de la relecture à coder avant « done »** : écarter les clients sans créneau ce jour-là (jamais « Il me reste undefined ») ; une offre dont aucun message n'est parti ne consomme ni le jour ni le plafond hebdomadaire ; la passe des jours creux tourne après les autres automatisations du cron, avec une limite de temps.
1. **Réglage unique** (écran 1 de l'aperçu, ligne « Remplir mes jours creux » dans « Ce que Flow fait pour moi » de L151) : réduction maximale
   que Flow peut offrir (5 € / 10 € / 20 € / autre montant ; défaut 10 €, exemple de Clément ; la décision reste au detailer), « Flow s'en occupe
   seul » (Automatique / Me demande avant / Arrêté ; défaut « Me demande avant »), offres par semaine au plus (défaut 2), un même client au plus
   une fois par mois.
2. **Détection** : sur les 7 prochains jours ouvrés, un jour dont au moins la moitié des créneaux restent libres (`agenda-slots`), au plus tard la
   veille, au plus une fois par jour concerné.
3. **Choix des clients (le « cerveau »)** : pour chaque client du tenant, depuis ses rendez-vous passés : prestation la plus réservée, véhicule
   (gabarit) de cette prestation, rythme habituel (écart médian entre visites) et dernier passage ; mémorisé dans le cerveau du detailer (L129).
   Priorité aux clients dont le prochain passage approche (dernier passage + rythme dans les 21 jours, ou dépassé), sans rendez-vous à venir,
   non désinscrits, sans offre reçue depuis 30 jours ; au plus 2 × le nombre de créneaux libres du jour.
4. **Offre personnelle** : prix réel de SA prestation pour SON gabarit (grille du tenant, recalculé serveur) moins la réduction autorisée, jamais
   sous 0, en centimes. Promotion personnelle créée avec le moteur existant : un seul client, un seul jour, une seule utilisation, non cumulable.
   Lien court personnel qui ouvre la réservation avec prestation, véhicule, jour et réduction déjà remplis + 2 vrais créneaux libres proposés.
5. **Message** (pack métier, vouvoiement, sans emoji ni mention d'IA) : « Bonjour {prénom}, votre {prestation} de la {véhicule}, à {prix réduit}
   au lieu de {prix} {jour}. Il me reste {heure 1} ou {heure 2}. Réservez ici : {lien} ». SMS si numéro (crédits habituels ; s'il n'en reste
   pas assez, e-mail ou rien, jamais de dépassement), sinon e-mail ; STOP / désinscription respectés.
6. **Automatique** : réglé sur « Flow s'en occupe seul », Flow envoie sans demander, dans les limites du point 1 ; sur « Me demande avant », il
   présente la proposition (jour, nombre de clients, exemple de message) et envoie d'un toucher. Envoi entre 9 h et 19 h, heure du detailer.
7. **Compte rendu et apprentissage** (écran 3) : journal « Ce que Flow a fait » (offre envoyée à N clients, X a réservé à telle heure) et tuile
   « +N € rapportés par les offres de jours creux » (vraies réservations faites avec l'offre). Flow mesure le taux de réservation selon l'heure
   d'envoi et le délai (veille / 2 jours avant) et choisit le meilleur pour la fois suivante ; il l'écrit en clair (« Prochaine fois, j'écris
   plus tôt : vos clients réservent surtout la veille au soir »). Aucun chiffre inventé.

## Décision de Clément (06/12, 20 h 15, confirmée par écrit à 23 h 05)
(Section reprise telle quelle du commit `eba7ece1`, effacée par la réécriture de la fiche `12ccb909`.)
- Code promo de l'offre jour creux LIÉ AU CLIENT destinataire : un lien transféré à quelqu'un d'autre ne donne pas la remise (vérifier que le client qui réserve est bien celui à qui l'offre a été envoyée). Corriger store.ts en conséquence, avec un test « un autre client ne peut pas utiliser le code ».
- Prix barré : à afficher MAINTENANT sur la page de réservation, à l'affichage uniquement (sans toucher lib/booking).
- Créneau présélectionné de la maquette : REPORTÉ à un lot suivant (écart accepté).
- Ajouter le test qui vérifie que la date est transmise à validatePromoCode (garde « un seul jour »).

## Décisions prises par délégation
- Offres par semaine : choix 1 / 2 / 3 / 5, défaut 2 (la fiche ne donne que le défaut ; ni prix ni remise).
- « Créneaux libres » du plafond de destinataires = places réellement réservables (départs qui ne se chevauchent pas, bornés par le nombre de véhicules restant ce jour), pas les heures de départ.
- Réservation en ligne fermée ou ancien tunnel : aucune offre, carte masquée.
- Un jour dont aucun message n'est parti peut être reproposé 24 h après l'échec (pas toutes les 30 minutes).
- Moment appris (matin 9 h – 12 h, après-midi 14 h – 17 h, fin de journée 17 h – 19 h) : en automatique, rien ne part en dehors ; l'offre reste à envoyer à la main.
- Écran 1, écarts avec la maquette : pas de bouton « Enregistrer » (chaque choix est enregistré aussitôt) ; « une offre par mois » est une phrase et non une ligne de réglage.
- Journal : « Offre du <jour> » au lieu de « <Jour> était vide », avec le moment d'envoi dessous.
- Habitudes des clients : calculées à chaque passe, non mémorisées dans le cerveau L129 (écart avec la décision 3).

## Tests
- Détection : jour à moitié libre proposé, jour plein non, pas deux fois le même jour, plafond de 2 offres par semaine.
- Cerveau : prestation la plus réservée et gabarit corrects ; rythme médian ; client avec rendez-vous à venir ou offre < 30 jours exclu.
- Promotion personnelle : un client, un jour, une utilisation ; −10 € sur 89 € = 79 € ; −10 € sur 8 € = 0 € ; réduction > maximum autorisé refusée.
- Automatique : rien sans le réglage, plafond par semaine, plage 9 h – 19 h ; « Me demande avant » n'envoie rien sans le toucher.
- Envoi : désinscrits exclus, clients avec rendez-vous à venir exclus, crédits SMS insuffisants = refus clair, rien sans le bouton.
- Tenants : la promotion, le lien et la liste de destinataires du tenant A ne sont jamais visibles ni utilisables par le tenant B.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Pour les clients
Un jour vide dans l'agenda ? Flow propose à vos clients habitués leur prestation habituelle à prix réduit, par défaut, vous validez d'un toucher.
