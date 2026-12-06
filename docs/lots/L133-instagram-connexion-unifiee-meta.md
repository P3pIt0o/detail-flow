# L133 — Publication Instagram : connexion « unifiée » Meta (nouvelles applications)

Risque : critique (connexion OAuth Meta, jetons chiffrés, routes publiques de retour). Aucun paiement.
Constat (29/11, 21 h 40, application Meta créée par Clément) : Meta n'autorise plus la « configuration de l'API avec la connexion
Instagram » pour les nouvelles applications ; elles doivent utiliser **« API setup with Unified login »** (Facebook Login for
Business avec un identifiant de configuration). Or L127 utilise la connexion Instagram (`https://www.instagram.com/oauth/authorize`,
`https://api.instagram.com/oauth/access_token`, `https://graph.instagram.com`, dans `lib/flow/social/config.ts`) : avec la nouvelle
application, la connexion échouerait (« Invalid Scopes » / plateforme invalide).

## Décisions (déjà tranchées)
- Ajouter la connexion unifiée **sans casser l'existant** : si `META_LOGIN_CONFIG_ID` est défini → connexion unifiée ; sinon → connexion
  Instagram actuelle de L127 (inchangée). Variable documentée dans `.env.example` (serveur uniquement, jamais NEXT_PUBLIC).
- Connexion unifiée : dialogue Facebook Login for Business `https://www.facebook.com/<version>/dialog/oauth` avec `client_id=META_APP_ID`,
  `config_id=META_LOGIN_CONFIG_ID`, `redirect_uri` = exactement `<NEXT_PUBLIC_SITE_URL>/api/flow/instagram/callback` (même chemin
  qu'aujourd'hui, sans paramètre ajouté), `state` signé comme aujourd'hui (entreprise, utilisateur, expiration), **sans `scope`**.
- Échange du code : `https://graph.facebook.com/<version>/oauth/access_token` avec le même `redirect_uri` ; jeton chiffré comme dans L127.
- Compte Instagram : récupéré par `GET /me/assigned_instagram_accounts` (connexion unifiée : jeton d'utilisateur système, pas de Page
  Facebook ; `/me/accounts` peut être vide). S'il y en a plusieurs, l'écran demande lequel (un seul tap). On garde `providerUserId` et
  `username` comme dans L127.
- Publication et vérification de statut : mêmes étapes que L127 (création du conteneur média puis `media_publish`), via
  `https://graph.facebook.com/<version>/<ig-user-id>/...` en connexion unifiée. Version de l'API dans une constante unique.
- Renouvellement : en connexion unifiée, le jeton ne expire pas en principe (`expiresAt` vide) ; garder la vérification d'expiration
  si Meta en renvoie une, ne pas appeler le renouvellement Instagram.
- Erreurs à l'écran (une phrase, ce qui s'est passé + quoi faire), aucun jargon (« OAuth », « token »…).
- Tenants : `companyId` uniquement depuis la session et le `state` signé ; test « le tenant B ne relie pas son compte au tenant A ».

## Tests
- URL de connexion : avec `META_LOGIN_CONFIG_ID` → dialogue Facebook avec `config_id` et sans `scope` ; sans → URL Instagram de L127.
- Échange du code (API simulée), choix du compte quand plusieurs, aucun compte (message clair), state falsifié ou expiré refusé.
- Publication en connexion unifiée (API simulée) : bons hôtes et chemins, anti-doublon de L127 conservé.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
