# L153 — Le moteur commun de Flow : chaque automatisation repère, agit, mesure et apprend

Fait par Johnny (ouvrier 3, compte de Cindy), juste après L152. Risque : critique (messages envoyés aux clients du detailer, tenants).
Dépend de : L152 (cerveau client, boucle d'apprentissage, journal), L151 (anti-répétition, « Ce que Flow fait pour moi »), L147 (missions et
« Ce que Flow vous a rapporté »), L137 (pluie, autorisations), L130 (relances d'entretien), L142 (consommation de produits).
Demande de Clément (05/12, 18 h 05) : « Il faut que chaque fonction soit faite automatiquement par le cerveau de Flow, un écosystème qui tourne,
vivant, vraiment comme une IA dans DetailFlow. »
Aperçu : `.lot-state/L153.apercu.html` (écran « Ce que Flow fait pour moi » avec la même ligne pour chaque automatisation + journal), approuvé automatiquement.
Modèle : sonnet (plus aucun opus). Version neutre, réutilisable telle quelle dans GroomFlow (aucun mot propre au detailing dans le moteur).

## Principe (déjà tranché)
L152 a créé, pour les jours creux, une boucle complète : repérer une situation, agir dans les limites réglées une fois, mesurer le vrai résultat,
apprendre et le dire. L153 sort cette boucle de L152 pour en faire **un seul moteur** que toutes les automatisations de Flow utilisent.
On ne recode pas ce qui existe : on branche les automatisations existantes sur le moteur.

## 1. Le moteur (côté serveur, testé)
Chaque automatisation déclare :
- **un déclencheur** (situation repérée à partir des vraies données du tenant) ;
- **une action** (message, proposition ou alerte) ;
- **des limites** réglées une fois par le detailer : « Flow s'en occupe seul » (Automatique / Me demande avant / Arrêté, défaut « Me demande avant »),
  plafond par semaine, un même client au plus une fois par période, plage d'envoi 9 h – 19 h heure du detailer ;
- **une mesure** du résultat réel (réservation faite, avis laissé, rendez-vous sauvé, euros économisés), jamais estimée ni inventée ;
- **un apprentissage** : Flow compare les résultats selon l'heure et le délai d'envoi et garde le meilleur pour la fois suivante (logique de L152),
  puis l'écrit en clair dans le journal.
Le moteur applique les règles anti-répétition de L151 à toutes les automatisations (pas de nouvelle règle à inventer) et classe les propositions
du jour selon ce qu'elles ont rapporté pour ce detailer : Flow change de sujet au lieu de reproposer la même chose.

## 2. Automatisations branchées sur le moteur
1. **Jours creux** (L152) : déjà conforme, il devient le premier utilisateur du moteur.
2. **Client en retard sur son rythme** : avec le cerveau client de L152 (prestation la plus réservée, gabarit, rythme médian, dernier passage),
   un client qui dépasse son rythme habituel sans rendez-vous à venir reçoit une relance personnelle avec sa prestation habituelle et 2 vrais
   créneaux libres. Sans réduction par défaut ; la réduction n'est proposée que si le detailer l'a autorisée dans le réglage des jours creux.
   Fusionner avec la relance d'entretien existante (L130) au lieu d'en créer une deuxième : un client ne reçoit jamais les deux.
3. **Pluie** (L137, en ligne) : branchée sur le moteur pour la mesure (rendez-vous décalés au lieu d'annulés) et l'apprentissage.
4. **Après une prestation** : demande d'avis et des photos avant / après, si l'automatisation existe déjà, la brancher ; sinon la créer avec le moteur
   (un message par visite terminée, au plus un par client tous les 90 jours, lien d'avis du tenant ; aucun avis filtré ni acheté).
5. **Produits** (L142) : surconsommation et stock bas passent par le moteur (journal, mesure en euros économisés, anti-répétition).

## 3. Ce que voit le detailer
- Dans « Ce que Flow fait pour moi » (L151) : une ligne courte par automatisation, avec le même interrupteur à trois positions et ses limites.
- Journal unique « Ce que Flow a fait » : chaque action et chaque apprentissage, en phrases simples (« Julie a réservé jeudi à 10 h après la relance »,
  « Prochaine fois, j'écris le matin : vos clients répondent surtout avant midi »).
- Les résultats remontent dans « Ce que Flow vous a rapporté » (L147).
- Aucun emoji, aucune mention d'IA, Flow ne dit jamais comment il est fabriqué. Messages en vouvoiement, pack métier du tenant.

## 4. Interdits
- Aucune décision commerciale inventée : réductions, prix et quotas viennent des réglages du detailer ou de sa grille.
- Désinscriptions et STOP respectés partout ; crédits SMS jamais dépassés (e-mail ou rien).
- Rien n'est envoyé sur « Arrêté » ; rien n'est envoyé sans le toucher sur « Me demande avant ».

## Tests
- Moteur : limites respectées (plafond semaine, client par période, plage horaire), trois positions de l'interrupteur, mesure réelle uniquement.
- Apprentissage : avec des résultats meilleurs la veille au soir, l'envoi suivant est déplacé et le journal l'écrit ; sans données, rien ne change.
- Anti-répétition (L151) appliquée à chaque automatisation ; propositions classées selon ce qu'elles ont rapporté.
- Client en retard : prestation habituelle et gabarit corrects ; exclu s'il a un rendez-vous à venir, s'il est désinscrit ou relancé par L130.
- Après prestation : un seul message par visite, au plus un par client sur 90 jours.
- Non-régression : L152, L137 (pluie), L130 et L142 donnent les mêmes résultats qu'avant, branchés sur le moteur.
- Tenants : aucune donnée, aucun message ni lien du tenant A visible ou utilisable par le tenant B.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décisions prises par délégation (L153)
1. Le moteur porte les règles communes ; les déclencheurs existants restent où ils sont. Aucun mot métier dedans.
2. La relance « client en retard » est une relance : une seule des deux (L130 ou rythme) depuis le dernier passage ; l'automatisation L91 active la remplace.
3. L'ancien accord d'envoi automatique ne la couvre pas : elle part seule seulement après un nouveau « Enregistrer » sur « Flow s'en occupe seul ».
4. En retard = date « dernier passage + rythme » dépassée de 30 jours au plus.
5. Plafond de la relance au rythme : 5 / 10 / 20 par semaine (défaut 20) ; une relance par client sur 30 jours. Pluie et avis : pas de plafond hebdomadaire.
6. Réduction seulement si un montant a été enregistré dans les jours creux (et jours creux non arrêtés) ; code personnel à usage unique, valable le jour des créneaux cités. Sinon aucun prix annoncé.
7. Deux créneaux : premier jour des 14 prochains jours qui en a ; sinon pas de relance.
8. Une offre de jour creux depuis 30 jours bloque la relance au rythme, et inversement.
9. Avis : envoi automatique entre 9 h et 19 h ; un par client sur 90 jours sur tous les chemins ; le geste immédiat du pro reste immédiat.
10. Envoi des photos avant / après : non fait, aucun accès public aux photos n'est créé. À trancher par Clément.
11. « Avis laissé » n'est pas mesurable : le journal dit « demande envoyée ».
12. Heure d'envoi apprise pour la pluie et le rythme (10 envois et 1 résultat).
13. Produits : économie affichée seulement si la consommation par prestation a réellement baissé (2 achats avant et après l'alerte).
14. Ce qui a rapporté passe devant ; sans données, ordre inchangé ; une alerte pluie reste en tête.
15. Droits par forfait inchangés.
16. Une relance en file bloquée (réservation fermée, plafond, agenda plein) passe après les autres messages.
17. Le délai de 30 jours entre offre de jour creux et relance au rythme se compte depuis l'envoi.
18. Réglages Flow, lignes de limites : elles ajoutent à l'aperçu initial le préfixe « Au rythme du client : » (relances) et le montant de la réduction (jours creux et relances), pour que le pro le voie avant de passer en « Automatique ». Aperçu mis à jour ; à confirmer par Clément à la relecture.

## Pour les clients
Rien à annoncer.
