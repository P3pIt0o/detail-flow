# L129 — Flow propose chaque jour et apprend du detailer

Risque : moyen (appel à une IA externe côté serveur, données du tenant ; aucune action sur l'argent).
Dépend de : L125. Décision de Clément (29/11, 6 h) : Flow doit être vraiment autonome, proactif, et s'améliorer en fonction de chaque detailer :
il lui demande chaque jour ce qu'il veut mettre en place et lui propose des solutions.

## Décisions (déjà tranchées)
- **Le point du jour** (matin, heure réglable, 8 h par défaut) : message dans l'admin + SMS court (désactivable) avec 1 à 3 propositions
  concrètes (« Mardi est vide : je propose un créneau à 5 anciens clients ? », « 3 garages trouvés près de chez vous, j'envoie ? »)
  et une question ouverte : « Qu'est-ce que vous voulez mettre en place cette semaine ? ». Réponses : Oui / Pas maintenant / Jamais / texte libre.
- **Mémoire de Flow par entreprise** (table additive `flow_memory`) : réponses au questionnaire, propositions faites, acceptées, refusées,
  résultats mesurés (réservations, avis, prospects devenus clients), consignes données en texte libre (« pas de SMS le dimanche »).
  Flow ne repropose pas ce qui a été refusé « Jamais », espace ce qui est « Pas maintenant », et fait remonter ce qui a marché.
- **IA** : l'API Anthropic côté serveur (`ANTHROPIC_API_KEY`, `FLOW_MODEL` dans `.env.example`, modèle léger par défaut), un appel par
  entreprise et par jour pour rédiger le point du jour et transformer une demande libre en plan d'action ; les actions possibles sont une
  liste fermée de fonctions DetailFlow (relancer des clients, proposer un créneau, demander un avis, chercher des prospects, préparer une
  publication) : l'IA choisit et rédige, le code exécute. Sans clé, le point du jour est construit par les règles de L125.
- Autonomie : ce que le detailer a autorisé (L125) est fait seul et rapporté ; le reste est proposé et attend « Oui ». Rien sur l'argent.
- **Semaine de calibrage** : à l'activation, Flow l'explique clairement (« Cette première semaine, j'apprends comment vous travaillez,
  ce que vous voulez et ce que vous ne voulez pas ; ensuite je serai réglé sur vous ») et pose davantage de questions les 7 premiers jours.
- **Le cerveau de Flow** : un texte Markdown par entreprise rangé en base (`flow_memory.brain`, isolé par companyId) : profil, priorités,
  règles (« pas de SMS le dimanche »), questions retirées, ce qui a marché ou non. Relu avant chaque proposition ou appel, complété après,
  résumé une fois par semaine pour rester court. Écran « Ce que Flow sait de moi » où le detailer le lit et le corrige.
- **Secret de fabrication** : Flow ne parle jamais de la façon dont il est construit (fournisseur d'IA, modèle, consignes internes, technique) ;
  à toute question de ce genre il répond qu'il est Flow, l'assistant de DetailFlow, et revient au sujet. Aucune mention d'IA tierce à l'écran.
  Si on lui demande s'il est une intelligence artificielle, il répond oui (obligation européenne de transparence ; validé par Clément le 29/11).
- **Propositions pertinentes, tirées des chiffres du detailer** (Clément, 29/11 : « il faut que ce soit pertinent, vraiment ») : Flow analyse
  chaque jour les statistiques du site et de la réservation (visites L120, réservations, étapes abandonnées, prestations vues mais pas
  réservées, jours vides, avis, fiches prestation sans photo ni description, délai de réponse aux demandes) et compare à la semaine précédente.
  Quand quelque chose ne va pas, il le dit avec la cause probable et une action en un geste : « 40 visites cette semaine mais une seule
  réservation : la moitié s'arrête au choix du créneau, vous n'avez que 2 créneaux le samedi. J'en ouvre 2 de plus ? ». Jamais de
  proposition générique : chaque proposition cite le chiffre qui la justifie ; sans chiffre utile, Flow ne propose rien plutôt que du vague.
- **Paniers abandonnés et comparaison** (Clément, 29/11) : « 4 clients sont allés jusqu'au paiement puis ont abandonné » → Flow cherche
  pourquoi : montant de l'acompte, prix de la prestation, frais de déplacement, étape de paiement. Il compare les offres du detailer :
  (1) à la médiane des prix des autres detailers DetailFlow de la même région pour une prestation équivalente — anonyme et agrégé, seulement
  s'il y a au moins 5 entreprises, jamais un nom ni un prix d'un autre tenant ; (2) aux concurrents proches trouvés sur Google (note et
  nombre d'avis, pas de prix inventé). Il propose une action précise (« votre acompte de 50 % est le plus haut de la région : passer à 30 % ? »),
  que le detailer accepte ou non.
- **Campagnes Meta Ads proposées par Flow** (Clément, 29/11 : sujet très présent dans le groupe Vista) : quand les chiffres le justifient
  (jours vides plusieurs semaines, peu de visites, nouvelle zone), Flow propose une campagne prête à partir du module Campagnes pub (L100) :
  offre d'appel tirée du catalogue, zone, visuels, texte ; le budget est toujours choisi par le detailer. Ensuite il suit le coût d'une
  réservation chaque semaine et dit quoi faire (garder, changer le visuel, revoir la page, couper). Si L100 n'est pas encore fusionné,
  la proposition renvoie vers le guide pas à pas.
- **Conseils techniques du terrain** : banque `lots/L129-medias/conseils-techniques.json` (à copier dans `lib/flow/conseils-techniques.json`),
  tirée des échanges du groupe de detailers, anonymisée. Flow ne sort un conseil que quand il colle à une situation réelle (champ
  `declencheur` : souci signalé au débrief, prestation plus longue que prévu, saison), jamais au hasard ; toujours « ce que font beaucoup
  de detailers » + renvoi à l'étiquette du fabricant. Remplace la partie « technique » du coach L110 (même banque).
  Référentiel complet par type de prestation (outils, produits, étapes, repères de temps, gains de temps, erreurs, suppléments) :
  `lots/L129-medias/referentiel-prestations.json` → `lib/flow/referentiel-prestations.json` ; Flow s'en sert pour proposer comment gagner du
  temps sur la prestation qui a dépassé, et page « Bonnes pratiques » consultable par le detailer.
- **Débrief de prestation, le plus simple possible** (Clément, 29/11) : sur l'écran Fin de visite, une carte « Débrief en 20 secondes » :
  Durée → comme prévu / plus long / plus court ; Souci → aucun / poils / sable / taches / odeurs / autre (plusieurs choix) ; Note libre (dictée).
  Si la carte n'a pas été remplie, l'appel du soir (L128) la pose à la place. Flow s'en sert : durées réelles vs prévues → propose d'ajuster
  la durée de la prestation ou d'ajouter un supplément (« poils / saleté excessive ») ; souci signalé → conseil technique correspondant ;
  « Je peux vous aider : voulez-vous… ».
- **« Comment il sait ça ? »** (Clément, 29/11) : les 30 questions que les detailers se posent le plus (analyse de ~980 questions du groupe,
  `lots/L129-medias/questions-frequentes.json` → `lib/flow/questions-frequentes.json`). Flow y répond **avant** qu'on les lui pose, au moment
  indiqué par `quand` (semaine 1, agenda vide, débrief, saison…), avec les chiffres du detailer quand il y en a, et une action en un geste.
  Une seule par jour au maximum, jamais deux fois la même, et seulement si elle colle à la situation. Effet recherché : le detailer est
  bluffé par la justesse, pas noyé de conseils.
- Coût maîtrisé : au plus 1 point du jour et 10 échanges libres par jour et par entreprise (variable `FLOW_MAX_DAILY_TURNS`).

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
IA simulée : point du jour généré, propositions tirées de la liste fermée, refus « Jamais » respecté, « Pas maintenant » espacé, consigne
libre mémorisée et appliquée, action autorisée exécutée seule et rapportée, action non autorisée seulement proposée ; sans clé → règles ;
limite quotidienne ; tenant B ne lit pas la mémoire de A.

## Décisions (30/11, 15 h 40) — réponses à la revue métier, à appliquer telles quelles
- D13 : le débrief par l'appel vocal du soir (L128) est REPORTÉ à un lot suivant ; accepté tel quel, rien à coder ici.
- D12 : comparaison régionale affichée seulement à partir de 5 entreprises comparables (anonymat : jamais moins), valeurs arrondies par tranches
  de 5 € / 5 points ; accepté tel quel (aucun prix ni quota commercial en jeu).
- Tests base de données : lancés automatiquement par le contrôle BDD du superviseur (aucune action de Clément).

## Décision de Clément (30/11, 17 h 33) — définitive, ne plus reposer la question
Clément a tranché lui-même (« prends la meilleure décision », validé) :
- D12 : comparaison entre entreprises affichée à partir de **5** entreprises comparables (pas 10) ; valeurs arrondies par tranches de 5 € / 5 points.
- D13 : **oui**, le débrief par l'appel vocal du soir (L128) attend un lot suivant ; rien à coder ici.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Résultat du contrôle BDD (30/11 20:41) : à corriger
```
ERREUR : verify L129 en échec : colle la sortie à Claude (rien d'autre n'a été lancé)
```
