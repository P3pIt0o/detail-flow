# L128 — Flow appelle le detailer après ses prestations (option, désactivée par défaut)

Risque : moyen (appel téléphonique sortant vers le detailer lui-même, actions déclenchées par sa réponse ; aucun paiement).
Fait en parallèle de L125 (ne l'attend pas) : réglages propres dans une table additive `flow_call_settings` (companyId, enabled, mode, heure). Décision de Clément (29/11, 5 h 56) : « OK, on fait comme ça ».

## Décisions (déjà tranchées)
- Désactivé par défaut. Flow propose de l'activer par un encart sur l'écran Aujourd'hui (L125 l'ajoutera ensuite à son questionnaire) : « Voulez-vous que Flow vous
  appelle après vos prestations pour faire le point ? ». Désactivable à tout moment dans /admin/flow.
- Un seul appel regroupé en fin de journée (heure réglable, 18 h 30 par défaut) qui passe en revue les prestations terminées du jour ;
  option « après chaque prestation » pour ceux qui le veulent. Pas d'appel si aucune prestation terminée, ni le dimanche.
- « Pas le temps » / pas de réponse → Flow raccroche poliment et envoie à la place un SMS avec les mêmes questions en boutons
  (lien vers /admin/flow) ; un seul rappel maximum, 1 h plus tard.
- Appelle uniquement le numéro du detailer (propriétaire du compte), jamais un client.
- Voix française (accent de France), prénom « Flow » ; fournisseur de téléphonie et de voix configurable par variables d'env
  (`FLOW_VOICE_PROVIDER`, clés documentées dans `.env.example`, aucune valeur en dur) ; sans configuration, seul le SMS est envoyé.

## Points de la revue tranchés (29/11, 11 h 30 ; Clément peut les changer)
- Proposition du prochain rendez-vous : ouverte à tous, sans droit par plan (offre unique à 39 € tout compris, décision de Clément).
- Relance à 90 jours : on garde `FOLLOW_UP_DAYS = 90`.
- Texte de l'encart : « Voulez-vous que Flow vous appelle après vos prestations pour faire le point ? » seulement si la voix est configurée ;
  sinon (SMS seul) : « Voulez-vous que Flow vous envoie un SMS après vos prestations pour faire le point ? ». Ne jamais promettre un appel qui ne part pas.
- Relance quand le solde SMS est à 0 : 3 essais maximum, puis abandon noté dans le journal de Flow. Rien ne part quand Flow est désactivé.

## Déroulé de l'appel (une minute)
1. « Bonjour, c'est Flow. Vous avez fini [prestation] chez [client] : comment ça s'est passé ? » (réponse libre, notée sur la réservation).
2. « J'envoie la demande d'avis Google au client ? » oui → envoi (même mécanisme que l'avis existant).
3. « Je lui propose déjà son prochain rendez-vous ? » oui → message au client avec le lien de réservation (délai selon la prestation).
4. « Vous avez des photos à publier ? » oui → rappel avec lien vers la publication Instagram (L127).
5. Résumé envoyé par SMS au detailer après l'appel ; tout est noté dans le journal de Flow.

## Ajouts de Clément (29/11, 6 h) — jamais pénible
- Appel court : 3 questions maximum, réponse « oui à tout » possible. Notes internes dictées (« rayure portière arrière ») → fiche du client.
  Photos : pas au téléphone, un lien SMS juste après pour les déposer en deux clics.
- Fin d'appel : « Y a-t-il une question que vous ne voulez plus que je pose ? » → retirée des appels suivants (mémoire Flow, L129).
- Flow repère les réponses toujours identiques (ex. toujours oui à l'avis Google, 3 fois de suite) → il le fait directement, sans plus demander,
  et le dit une fois. L'appel raccourcit de semaine en semaine.
- Proposer « Voulez-vous un rappel pour relancer ce client ? » seulement si utile (prestation saisonnière ou client inactif).

## Très intuitif (exigence de Clément, 29/11)
Pensé pour un detailer ou une toiletteuse sur le terrain, au téléphone, les mains occupées : une question par écran, valeurs déjà
remplies, 3 touches maximum pour toute action courante, gros boutons en bas d'écran, phrases courtes sans jargon, retour immédiat à chaque
geste, rien à paramétrer pour commencer (Flow démarre avec des réglages sensés). Chaque écran est validé sur l'aperçu avant le code.

## Réutilisable dans GroomFlow (décision de Clément, 29/11)
Flow doit pouvoir être repris tel quel dans GroomFlow (fork de DetailFlow, même cœur) :
- tout le code de Flow dans `lib/flow/` et `components/flow/`, sans mot du métier dans la logique (pas de « voiture », « detailing », « jantes »…) ;
- tout ce qui est propre au métier (textes, angles de prospection, conseils, questions fréquentes, référentiel, catégories Google) dans un
  **pack métier** : `lib/flow/packs/detailing/*` ; le reste du code ne lit que l'interface du pack (`getFlowPack()`), choisi par une constante ;
- nom, couleurs et voix de la marque via le module de marque existant (jamais « DetailFlow » en dur dans Flow) ;
- migrations additives et noms de tables neutres (`flow_*`), pour un cherry-pick sans conflit ; GroomFlow n'aura qu'à ajouter
  `lib/flow/packs/toilettage/*`.

## Tests
Activation/désactivation ; un seul appel par jour en mode regroupé ; pas d'appel sans prestation terminée ; « pas le temps » → SMS + un seul
rappel ; réponses oui/non → bonnes actions (fournisseur simulé, aucun appel réel en test) ; numéro appelé = celui du propriétaire du tenant ;
tenant B ne déclenche rien chez A.
