# L114 — Admin plus intuitif : une passe sur tous les écrans existants (décision de Clément, 27/11)

Risque : moyen (interface seulement, aucune règle métier ni donnée changée). Après L97 (paramètres refaits), pour ne pas retoucher deux fois les mêmes écrans.
Écrans concernés : tout ce que L96, L97, L103 à L106 et L113 n'ont pas déjà refait (prestations, clients, factures, avis, blog, cartes cadeaux,
abonnement, offres, demandes…).

## Règles (comme l'admin GroomFlow, qui sert de modèle)
1. Téléphone d'abord : cibles ≥ 44 px, texte ≥ 14 px, action principale en bas de l'écran, rien qui passe à la ligne de travers (onglets L113).
2. Une action courante en 3 touches maximum ; un écran = une question.
3. Aucun mot technique ni anglicisme à l'écran (« slug », « tenant », « lead », « checkout », « webhook »…) ; vouvoiement.
4. Jamais de formulaire vide : valeurs par défaut sensées, exemples dans les champs.
5. Messages d'erreur : ce qui s'est passé + quoi faire, en une phrase. États vides utiles (un bouton vers l'action suivante).
6. Ne rien supprimer : mêmes fonctionnalités, mêmes adresses de pages ; ne pas toucher aux sites sur mesure des clients.

## Livraison
- Aperçu `.lot-state/L114.apercu.html` : avant/après des écrans modifiés (téléphone 390 px), puis code.
- Si le lot devient trop gros, le couper en L114a, L114b… (un groupe d'écrans par lot) plutôt que tout faire d'un coup.
- Tests : rendu des écrans modifiés, absence des mots interdits dans `app/admin/**` et `components/admin/**`.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
