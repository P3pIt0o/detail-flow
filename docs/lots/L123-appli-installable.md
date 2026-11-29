# L123 — Appli DetailFlow : notifications sur le téléphone, raccourcis, hors connexion

Risque : moyen (affichage, service worker et abonnement aux notifications par entreprise ; aucune donnée de paiement ; migration additive seulement
si une table d'abonnements push manque).
Demande de Clément (28/11) : « il faut qu'on commence l'application DetailFlow » → décision : appli web installable d'abord (icône sur l'écran
d'accueil, plein écran, notifications), les stores plus tard. Code de référence : GroomFlow (L433), joint dans `docs/lots/L123-medias/` si besoin ;
dans DetailFlow existent déjà `app/manifest.ts` et `app/admin/(dashboard)/parametres/push-actions.ts`.

## Déjà en place (NE PAS refaire) — précision de Clément (28/11, 16 h 56) : « j'ai déjà la PWA sur DetailFlow »
`app/manifest.ts` (start_url /admin, standalone, icônes dont maskable) et `components/admin/pwa-install-hint.tsx` existent : les garder,
seulement les compléter (raccourcis dans le manifest, notifications proposées après l'installation).

## Ce que ça fait (pour les pros, dans l'espace admin)
1. **Installer l'appli** (vérifier seulement que l'aide existante est visible dans « Plus » ; ne pas créer un second composant) : un bouton « Installer l'appli » dans « Plus » et une invitation discrète unique sur « Aujourd'hui » (refermable, plus
   jamais montrée après refus ou installation). Android/Chrome : invite native (`beforeinstallprompt`). iPhone : 3 étapes illustrées
   (Partager → « Sur l'écran d'accueil » → Ajouter).
2. **Manifest propre** : nom « DetailFlow », icônes 192/512 + icône « maskable », couleur de thème, `display: standalone`, `start_url` = écran
   « Aujourd'hui » de l'admin, raccourcis (Nouveau RDV, Agenda).
3. **Notifications** (Web Push, clés VAPID en variables d'env documentées dans `.env.example`) : nouvelle réservation, annulation, demande spéciale,
   paiement reçu. Réglage par type dans Paramètres ; activation proposée après l'installation (jamais au premier chargement). Un clic ouvre l'écran
   concerné. Abonnements liés à l'utilisateur ET à l'entreprise (`companyId` via `requireCompanyMember()`), supprimés si le navigateur les refuse
   (410/404).
4. **Hors connexion** : page simple « Pas de réseau, vos données reviennent dès que la connexion revient » ; aucune donnée client mise en cache.
5. Site sur mesure (L102) : l'appli concerne l'espace pro, elle est disponible pour tous (Cleanyzer compris).

## Règles et tests
Tenant : un pro de l'entreprise B ne reçoit jamais les notifications de A (test). Envoi idempotent (une réservation = une notification). Textes en
français, sans jargon (« notifications », pas « push »). Aperçu téléphone : invitation, étapes iPhone, réglages.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
