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

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décisions prises par délégation
- Accès : table `shop_partner_access` (un compte = un partenaire) ; le retrait supprime la ligne, vérifiée à chaque requête.
- « Donner un accès » refuse une adresse déjà membre d'une entreprise, super-admin ou liée à un autre partenaire.
- Lien de connexion à usage unique, valable 24 h, envoyé seulement à un compte partenaire.
- Résultats sur 7 jours, 30 jours et depuis le début ; « moins de 3 » sous 3 entreprises distinctes, zéro compris (même règle pour le nombre de detailers).
- Couleurs du thème de la boutique (`lib/brand.ts` n'en définit aucune).
- Le bouton de la fiche ouvre directement le site du partenaire, sans compter de clic.
- Limite acceptée : un total moins les lignes visibles peut révéler le nombre de clics d'une ligne masquée, jamais qui a cliqué ; de même entre les périodes (30 jours moins 7 jours).
- Attribuer un accès à une adresse jamais confirmée retire son mot de passe et ses sessions : seul le lien de connexion ouvre l'espace.
