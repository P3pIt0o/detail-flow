# L146 — Flow : nouvelle interface d'accueil (une chose à la fois) et liste claire des propositions

Risque : moyen (affichage de Flow, aucune donnée, aucune migration). Dépend de L145 (à faire après).
Johnny DetailFlow (ouvrier 3, compte de Cindy). Modèle : sonnet. Aperçu `.lot-state/L146.apercu.html` approuvé automatiquement ; fusion automatique après contrôles.
Demande de Clément (02/12, 8 h 42) : « J'aimerais que Flow soit beaucoup plus joli et intuitif. » Maquettes validées par Clément le 02/12 à 8 h 49.

## Référence visuelle
Maquettes validées par Clément : https://claude.ai/artifact/WP9SXjs9k9vuPj7BGzorQR
- Écran « A. Une chose à la fois » : modèle pour l'accueil (onglet Aujourd'hui).
- Écran « B. Liste claire » : modèle pour la liste complète des propositions de Flow
  (« Voir tout », et la page Flow dans Plus).
- L'écran C n'est pas retenu pour l'instant.

## À faire
1. (La proposition « Envoyez votre lien » est retirée par L145 : ne pas la remettre.)
2. Accueil (Aujourd'hui), comme l'écran A :
   - « Bonjour <prénom> » et la date en haut ; le lien de réservation devient
     un bouton rond avec une icône de lien (libellé accessible « Copier mon lien »).
   - Une seule proposition mise en avant, sans cadre autour : petite pastille
     « Flow vous propose », compteur « 1 sur N », icône, titre, phrase, un bouton
     principal et « Plus tard » en dessous.
   - Sous « Ensuite » : les autres propositions en lignes simples séparées par
     un trait fin, avec icône de couleur et flèche.
   - La barre de progression « Premières réservations » reste, en plus discret.
3. Liste des propositions, comme l'écran B :
   - Onglets « À faire », « Fait », « Plus tard » (seulement si ces états existent déjà ;
     sinon garder une seule liste et le signaler dans le rapport).
   - Une carte par proposition : icône de couleur, petite catégorie, titre, phrase,
     un bouton principal ; « Me le reproposer demain » devient une icône horloge.
   - « Mes prix » en une seule ligne avec le bouton « Vérifier ».
4. Retirer la boule bleue en dégradé : remplacée par des icônes simples.
5. Un seul bouton bleu plein par écran ; les autres en gris foncé ou en texte.

## Interdits
- Aucune migration, aucun changement de logique de Flow (affichage seulement).
- Aucune mention d'IA ou de Claude visible par les clients. Aucun emoji. Aucun modèle Opus.
- Aucun prix inventé. Jamais de .env ni de secret.

## Tests
- Les actions existantes (Chercher, Préparer, Vérifier mes prix, Voir le bilan,
  Me le reproposer demain) marchent toujours.
- Boutons d'au moins 44 px de haut, textes lisibles (contraste suffisant).
- Non-régression des tests existants de Flow et de l'accueil.

## Vérification humaine
Avant fusion : captures sur téléphone (390 px) et ordinateur (1280 px) de l'accueil
et de la liste, à montrer à Clément.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
