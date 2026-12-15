# L172 — Espace partenaire : les marques de la boutique consultent leurs articles et leurs résultats

Risque : critique (nouveau type de compte, accès authentifié, données).
Demande de Clément (11/12/2026) : il a promis à Algopure (premier partenaire, 25 articles en boutique, code DETAILFLOW20) « un espace administrateur
pour qu'ils puissent consulter la boutique ». À livrer vite : partenariat annoncé le 13/12.

## Ce que voit le partenaire (lecture seule)
- Connexion à `detailflow.fr/partenaire` (Better Auth existant, lien de connexion par e-mail).
- **Sa vitrine** : ses articles exactement comme les detailers les voient dans la boutique (photo, prix public, remise, code, lien), avec l'état
  « visible / masqué / offre terminée ».
- **Ses résultats** : nombre de clics vers son site par article et au total, sur 7 jours, 30 jours et depuis le début (table `shop_clicks` existante) ;
  nombre de detailers inscrits qui voient la boutique (un seul chiffre). **Jamais** le nom, l'e-mail ni l'identifiant d'une entreprise qui a cliqué :
  uniquement des totaux, et un total n'est affiché que s'il porte sur au moins 3 entreprises différentes (sinon « moins de 3 »).
- Un bouton « Demander une modification » (mailto vers Clément) : le partenaire ne modifie rien lui-même dans ce lot.
- Mobile d'abord, vouvoiement, couleurs de `lib/brand.ts`, aucune mention d'IA.

## Côté Clément (super-admin › Boutique)
- Sur chaque partenaire : **« Donner un accès »** (e-mail + prénom) → e-mail d'invitation avec lien de connexion ; liste des accès, bouton « Retirer
  l'accès ». Plusieurs accès par partenaire possibles.

## Sécurité (non négociable)
- Nouveau rôle « partenaire » distinct des comptes detailers et du super-admin : un compte partenaire n'a **aucun** accès à `/admin`, `/super-admin`, ni
  à une entreprise ; un compte detailer n'a aucun accès à `/partenaire`.
- Le `partnerId` vient uniquement de la session côté serveur (table d'accès partenaire ↔ utilisateur), jamais de l'URL ni du navigateur. Toute requête
  filtre par ce `partnerId`.
- Migration additive `scripts/l172-acces-partenaires-migration.sql` (table des accès, `IF NOT EXISTS`).
- Tests : le partenaire A ne voit ni les articles ni les clics du partenaire B ; partenaire refusé sur `/admin` et `/super-admin` ; detailer refusé sur
  `/partenaire` ; accès retiré = plus d'accès immédiatement ; seuil « moins de 3 » ; aucune donnée d'entreprise dans les réponses.

## Aperçu
Produire d'abord l'aperçu (`.lot-state/L172.apercu.html`) : écran vitrine et écran résultats sur téléphone ; Claude l'envoie à Clément.

## Pour les clients
- Les marques partenaires de la boutique ont maintenant leur propre espace pour suivre leurs articles.

## Décisions (14/12/2026, 23 h 15, contrôle)

L172 a été refusé à la fusion (14/12 21 h 30) : conflit avec `main` après L175 (lien de connexion de la formation), L161 et L171 (photos boutique). `main` a été intégrée dans la branche par le contrôle (commit `84b24bbf`). Ce qui a été tranché :

1. **Un seul plugin de lien de connexion.** Better Auth n'en accepte qu'un. On garde celui de `main` (L175, déjà en production) : 15 minutes, usage unique, jeton haché, limite d'envoi `allowMagicLink`. Son envoi aiguille : si le retour demandé (`callbackURL`) est `/partenaire`, c'est `sendPartnerLink` (e-mail partenaire, envoyé seulement aux comptes qui ont un accès) ; sinon l'e-mail de la formation. Fonction `isPartnerSpaceLink` dans `lib/auth.ts`.
2. **Durée du lien partenaire : 15 minutes** (et non plus 24 h). Texte de l'e-mail partenaire mis à jour : « Ce lien est valable 15 minutes et ne sert qu'une fois. » Aucun texte de vente concerné.
3. **Pas d'inscription par le lien partenaire** : garantie par l'aiguillage (aucun e-mail n'est envoyé à une adresse sans accès partenaire), puisque `disableSignUp` ne peut plus être posé sur le plugin commun (la formation crée des comptes).
4. **Super-admin, carte de chaque partenaire** : la mise en page L172 (cartes, bloc « Accès ») est gardée, avec le bouton « Récupérer les photos manquantes » de `main` à côté de « Modifier ». `missingPhotoPartnerIds` est facultatif.
5. `tests/l111-table-absente` : 7 actions super-admin (L172 en ajoute 2, `main` 1).

À faire par l'agent (sans affaiblir aucune règle d'accès) :
- aligner `tests/l172-lien-connexion.test.ts` sur le plugin commun : durée 15 min (au lieu de 24 h), simuler `allowMagicLink` (table `formation_link_requests`) comme dans les tests L175 ; garder toutes les autres attentes (même réponse pour une adresse inconnue, aucun compte créé, usage unique, échec mémorisé) ;
- ajouter un test : un lien demandé avec `callbackURL=/formation` n'envoie jamais l'e-mail partenaire, et un lien `/partenaire` n'envoie jamais l'e-mail de la formation ; `/partenaires` (vitrine) n'est pas l'espace partenaire ;
- vérifier que `tests/l175-*` et `tests/l178-*` passent toujours ;
- migration : déjà en production (14/12 19 h 52), ne pas la modifier.

## Décisions prises par délégation
- Un seul plugin de lien de connexion (celui de L175) : 15 min, usage unique, limite `allowMagicLink` ; l'e-mail dépend du `callbackURL` (`/partenaire` → partenaire, seulement si l'adresse a un accès).
- Accès : table `shop_partner_access`, un compte = un partenaire, retrait vérifié à chaque requête ; adresse pro, super-admin ou liée à un autre partenaire refusée.
- Résultats : « moins de 3 » sous 3 entreprises distinctes ; « Demander une modification » = mailto vers l'assistance existante.
- Limite acceptée : déduction d'un clic masqué par soustraction (hors périmètre).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
