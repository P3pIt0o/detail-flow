# L70 — Écrans de chargement et d'erreur (admin et réservation)

Risque : FAIBLE (ajout de fichiers d'interface, aucune logique métier, sans migration). Branche partie de `main`. Aperçu OBLIGATOIRE avant approbation (nouvel affichage). Aucune mention de Claude/IA.

## Constat
- Le dépôt ne contient aucun `loading.tsx`, `error.tsx` ni `global-error.tsx` (vérifié : aucun fichier de ce nom dans `app/`). Seul `not-found.tsx` existe.
- Résultat : sur mobile ou réseau lent, l'admin (`app/admin/(dashboard)`, pages calendrier, réservations, clients, factures) reste figé jusqu'à l'arrivée des données, sans signe de vie ; une erreur serveur affiche l'écran technique de Next.js, anxiogène pour un detailer comme pour un client en pleine réservation.
- Apporte du ressenti de vitesse sans changer les requêtes ni ajouter de réglage.

## Décisions
- [x] `app/admin/(dashboard)/loading.tsx` : squelette simple (en-tête + lignes grises) dans le style shadcn existant (`Skeleton`), valable pour toutes les pages de l'admin.
- [x] `app/admin/(dashboard)/error.tsx` (composant client) : message « Un problème est survenu. Vos données sont en sécurité. » + boutons « Réessayer » (`reset`) et « Retour au tableau de bord ». Jamais d'affichage du message technique ni de la trace.
- [x] `app/(site)/reservation/loading.tsx` et `error.tsx` : même principe côté client final, avec le numéro de téléphone du detailer si disponible via `getPublicContact()` (chemin public) ; sinon sans.
- [x] `app/global-error.tsx` minimal (français, sans jargon) en dernier recours.
- [x] Aucune requête modifiée, aucun accès à la base ajouté : l'écran d'erreur n'affiche aucune donnée de tenant.
- [x] Aperçu visuel (captures 390×844 et ordinateur) des squelettes et de l'écran d'erreur avant approbation.
## Critères d'acceptation
- [ ] C1 Test de rendu : l'écran d'erreur affiche le texte français, appelle `reset` au clic sur « Réessayer », et n'affiche pas `error.message` ni `error.digest`.
- [ ] C2 Test de rendu : les squelettes se rendent sans erreur et sans texte en dur « DetailFlow » dans la partie réservation (marque du detailer respectée).
- [ ] C3 Test tenant A / tenant B : l'écran d'erreur de la réservation n'affiche le téléphone que du tenant résolu pour la requête, jamais d'un autre.
- [ ] C4 Les pages existantes (confirmation, gérer, calendrier) se rendent comme avant : aucune régression sur leurs tests.
- [ ] C5 Squelettes lisibles en 390×844 et 375×667, sans saut de mise en page à l'arrivée des données.
- [ ] C6 Pas plus de tests en échec ni d'erreurs TypeScript qu'avant (baseline actuelle : 44 erreurs TS).
## Après fusion (Clément)
Sur téléphone en réseau lent (mode 3G du navigateur), ouvrir le calendrier admin et une page de réservation : vérifier le squelette. Pas de migration.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
