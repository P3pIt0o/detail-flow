# L117 — Accueil « Aujourd'hui » : encore mieux (suite de L96)

Risque : moyen (affichage du tableau de bord, lectures seulement, aucune migration, aucun paiement).
**Ordre impératif : ne commencer qu'une fois L116 (rétablir L102) fusionné dans main** (mêmes fichiers). Si L116 n'est pas dans main,
s'arrêter au plan et à l'aperçu.
Aperçu `.lot-state/L117.apercu.html` obligatoire, en version téléphone, avec 3 cas : detailer chargé (AutoCare), detailer sans RDV,
site sur mesure (Cleanyzer).

## Constat de Clément (27/11, captures AutoCare et Cleanyzer) : « il faut faire mieux encore »
Ce qui va : écran sobre, une carte principale, une liste « À traiter », barre du bas à 4 entrées + « + ».
Ce qui ne va pas :
1. **« Rien aujourd'hui » = un grand vide.** On ne voit ni le prochain rendez-vous ni la semaine.
2. **Bouton « Intégrer la réservation » en haut, en gros** : terme technique, sert une seule fois → il ne doit pas être sur l'accueil.
3. **Carte principale mal choisie** : chez AutoCare elle propose de relancer UN client (« Aucune visite de Rossa Nicolas depuis 76 jours »),
   alors qu'une facture de 68 € attend d'être encaissée et qu'un client attend une réponse à une demande spéciale.
4. **Bonjour + nom de famille** (« Bonjour Coatanea ») : il faut le prénom ; nom du client affiché « Nom Prénom » au lieu de « Prénom Nom ».
5. **Chiffres du mois trompeurs** : le mois en cours (27 jours) est comparé à octobre ENTIER ; « — » pour 0 € n'est pas compris ; libellés sur
   deux lignes.
6. Les visites (« 207 visites sur 30 jours ») ne disent pas combien ont réservé.

## Ce qu'il faut faire
1. **Haut d'écran** : « Bonjour <prénom> » + date. Plus de bouton « Intégrer la réservation » sur l'accueil : il reste accessible dans « Plus »
   (Ma réservation / Partager), comme tout ce qui sert moins d'une fois par semaine.
2. **Bloc « Aujourd'hui / Prochain rendez-vous »** à la place de « Rien aujourd'hui » :
   - RDV aujourd'hui : liste des RDV du jour (heure, client, prestation, véhicule, adresse si à domicile) ;
   - aucun RDV aujourd'hui : « Prochain RDV : mardi 2 déc. à 9 h — <prestation>, <client> » ;
   - aucun RDV à venir : une seule action utile (partager le lien de réservation ; pour un site sur mesure, « Voir mon site » à la place).
3. **Bande de la semaine** : 7 jours (aujourd'hui en premier), un point par RDV ; toucher un jour ouvre l'agenda à ce jour.
4. **Carte principale = l'action qui rapporte le plus, dans cet ordre** : client qui attend une réponse (demande spéciale, devis, abonnement)
   → facture à encaisser (montant) → RDV à confirmer → profil à compléter → clients à relancer (groupés : « 3 clients à relancer »,
   jamais un seul client en carte principale). Le reste va dans « À traiter », avec depuis combien de jours.
5. **« À traiter »** : chaque ligne mène directement à l'action (Répondre, Encaisser…), en 1 touche. Montants affichés.
6. **Chiffres du mois** : comparer à la **même période** du mois précédent (1er → même jour), afficher « 0 € » et non « — », libellés sur une ligne
   (« Facturé », « Encaissé », « RDV ») sous le chiffre.
7. **Visites** : « 207 visites · 4 réservations sur 30 jours » (réservations faites en ligne sur la même période), lien Statistiques gardé.
8. Prénom avant nom partout sur l'accueil.
9. Règles du dépôt : cibles ≥ 44 px, texte ≥ 14 px, contraste ≥ 4,5:1, une seule requête groupée par écran, rendu côté serveur, aucun spinner
   plein écran, aucun anglicisme ni terme technique. Tenant : tout filtré par `companyId` venant de `requireCompanyMember()`.
10. **Site sur mesure (règle L102/L116 conservée)** : jamais de carte « Partagez votre lien », ni de bouton « Intégrer la réservation ».

## Tests
Ordre de la carte principale (chaque cas), comparaison à même période (mois de 28/30/31 jours, 1er du mois, 31 → mois de 30 jours),
0 € affiché, prénom/nom, prochain RDV (aujourd'hui, plus tard, aucun), site sur mesure, tenant B ne voit pas les données du tenant A.

## Hors périmètre
Pas de nouvelle entrée de menu, pas de nouvel indicateur commercial ou tarifaire, aucune modification de la barre du bas.
Aucune décision de Clément nécessaire (affichage seulement) : trancher avec l'option la plus simple et l'écrire dans le rapport.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
