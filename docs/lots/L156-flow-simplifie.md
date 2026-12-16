# L156 — Flow simplifié : 3 onglets, mise en route en 3 questions, un seul réglage par ligne

Fait par Apollon, en tête de sa file (priorité de Clément : Flow d'abord). Risque : moyen (réorganisation d'écrans et des réglages existants ;
aucun nouvel envoi, rien sur l'argent ; une table additive au plus pour l'état de la mise en route et des cartes ignorées).
Dépend de : L151 (« Ce que Flow fait pour moi »), L91 (automatisations avancées), L152 si fusionné (jours creux), L129, L142 (suivi des produits).
Demande de Clément (06/12, 23 h 07) : « Il faut qu'on simplifie et qu'on améliore tout ça, c'est un bazar total. » Puis : « Je valide ce que tu me proposes. »
Aperçus validés : `lots/L156-medias/flow-simplifie.png` (structure en 3 onglets, onglet Clients pros) et `lots/L156-medias/flow-v2.png`
(mise en route, Aujourd'hui, Réglages). En cas de différence, flow-v2 l'emporte pour Aujourd'hui et Réglages ; flow-simplifie pour Clients pros.
Modèle : sonnet (plus aucun opus). Textes en vouvoiement, sans emoji, aucune mention d'IA.

## Le problème constaté (captures de Clément, 06/12)
Flow est éparpillé sur 5 pages qui se répètent et se contredisent : page Flow, « Ce que Flow fait pour moi », « Relances automatiques » (L91),
« Réglages » et « Réglages de Flow ». Exemple : « Relances clients » affiche « Automatique » alors que la page Relances automatiques dit
« Aucune relance n'est activée d'office » avec toutes les cases décochées. Boutons en double (« Rendez-vous pris » deux fois), tuile isolée
« 1 Publications », phrase « Rien de nouveau aujourd'hui » suivie de « Validez l'envoi », mots différents pour la même chose (mission, plan, prospects).

## Ce qu'on construit
1. **Une seule entrée Flow, 3 onglets** : Aujourd'hui · Clients pros · Réglages. Supprimer les entrées « Réglages de Flow » en double et la page
   « Relances automatiques » séparée (ses 4 réglages passent dans l'onglet Réglages). Rediriger les anciennes adresses vers le bon onglet.
2. **Aujourd'hui** (aperçu flow-v2, écran 2) :
   - bandeau « Ce mois-ci, Flow vous a rapporté X € » + une ligne « N rendez-vous obtenus, N messages envoyés à votre place ». Uniquement des
     données réelles (réservations faites via un envoi de Flow) ; si zéro, une phrase d'accueil sans chiffre. En touchant le montant : le détail
     (quel envoi, quel client, quelle réservation).
   - « N propositions » : une carte par proposition, avec « Pourquoi : … » (raison réelle), l'exemple du message, « Modifier le message »,
     Envoyer / Pas cette fois ; « Tout valider » en haut. Après un envoi : bandeau « Envoyé · Annuler » pendant 10 secondes (l'envoi part après).
   - « Ce que Flow a fait » : journal ; quelques jours après, la ligne se complète avec le résultat (« elle a réservé jeudi »).
   - État vide : « Tout est à jour » + une seule idée utile (ex. ajouter des photos avant/après à sa page), jamais une phrase contradictoire.
3. **Clients pros** (aperçu flow-simplifie, écran 2) : un objectif de la semaine avec barre de progression, 3 étapes numérotées dans l'ordre
   (Trouver des prospects · Envoyer les messages préparés · Noter les réponses en un toucher), bilan de la semaine dernière. Regroupe le plan de la
   semaine, les missions et « Trouver des prospects » existants.
4. **Réglages** (aperçu flow-v2, écran 3) : « Comment Flow travaille » avec 3 modes : Discret (il prépare, vous validez tout), Équilibré (conseillé :
   seul pour les rappels et Instagram, vous validez offres et avis), Autonome (tout seul). Dessous, « Personnaliser ligne par ligne » : chaque
   fonction avec le même choix Tout seul / Me demande / Arrêté (rappels d'entretien et clients absents, jours creux, demandes d'avis, relance des
   devis, remerciement, publications Instagram, stock de produits ; prospection par e-mail « Bientôt » tant que non prête). Pause vacances en bas.
   UNE seule source de vérité pour ces états (reprendre les réglages existants de L151 et les règles L91, sans en dupliquer) : ce que l'écran
   affiche est ce qui s'exécute.
5. **Mise en route** (aperçu flow-v2, écran 1) : à la première ouverture de Flow, 3 questions, une par écran (ex. « Flow peut-il écrire à vos
   clients tout seul ? » Oui tout seul / Oui mais je valide avant (conseillé) / Non pas pour l'instant), « Passer, je réglerai plus tard ». Les
   réponses règlent le mode. Ne s'affiche qu'une fois par entreprise.
6. **Notification du matin** : si les notifications push existent déjà dans le dépôt, une notification par jour au plus (« 2 propositions de Flow
   à valider ») qui ouvre l'onglet Aujourd'hui. Si elles n'existent pas, ne pas les créer ici : le noter dans le rapport.
7. **Vocabulaire unique** : « propositions » (ce que Flow attend), « Ce que Flow a fait » (journal), « clients pros » (prospection). Plus de
   « missions » ni de « plan » dans l'interface.

## Règles
- Tenants : tout est filtré par companyId issu de requireCompanyMember ; un ID de proposition reçu du client est re-vérifié.
- Aucun chiffre inventé ; montants en centimes ; rien ne change dans les règles d'envoi existantes (horaires, désinscription, crédits SMS).
- Ne rien supprimer côté données : seules les pages en double disparaissent de la navigation.

## Tests
- Les états affichés dans Réglages sont ceux utilisés par les envois (un réglage « Arrêté » n'envoie rien).
- Changer de mode met à jour toutes les lignes ; une ligne personnalisée garde son choix.
- Le montant « rapporté par Flow » ne compte que des réservations réelles liées à un envoi.
- Annuler dans les 10 secondes n'envoie rien.
- La mise en route ne s'affiche qu'une fois ; le tenant B ne voit ni les propositions ni le journal du tenant A.
- Aperçu `.lot-state/L156.apercu.html` (les 3 onglets + mise en route) repris des aperçus validés.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Pour les clients
Flow simplifié : trois onglets, une mise en route en trois questions, un seul réglage par ligne.
