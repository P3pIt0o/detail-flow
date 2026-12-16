# L93 — Équipe (1/3) : comptes collaborateurs et permissions

Risque : critique (authentification, tenants, rôles). Fonction annoncée « Prochainement » dans Équipe.

## À faire
- Feature gated `team_members` (ENTERPRISE, et anciens PRO/BUSINESS : voir « Décisions prises par délégation »), contrôle serveur.
- Le gérant invite un collaborateur par e-mail (Better Auth, lien d'invitation à durée limitée, à usage unique) ; rôles simples : **Gérant** (tout),
  **Collaborateur** (son agenda, ses rendez-vous, fiches clients en lecture, fin de visite et encaissement ; pas de réglages, abonnement, factures globales
  ni statistiques de l'entreprise). Retirer un collaborateur coupe son accès immédiatement.
- `requireCompanyMember()` renvoie aussi le rôle ; chaque action admin sensible vérifie le rôle côté serveur (pas seulement masquée). Liste des droits par
  rôle dans un seul fichier, testée.
- Migration additive si besoin, exécutée par Clément. Tests : collaborateur ne peut ni lire ni modifier un autre tenant, ni les réglages de son tenant ;
  invitation expirée ou réutilisée refusée.
Aperçu : écran « Équipe » (liste, inviter, rôle).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décisions prises par délégation
- **Droit `team_members`** : accordé à ENTERPRISE (l'offre vendue) et aux anciens abonnés PRO / BUSINESS, comme `e_invoicing` dans le bloc « offre unique » (L112/L138, `ALL_IN_FEATURES`) ; FOUNDER illimité. Aucun prix ni quota nouveau (limite de 3 places déjà existante). À relire par Clément avant fusion ; pour restreindre à ENTERPRISE seul, retirer `team_members` de `ALL_IN_FEATURES` et ajuster `tests/l138-offre-unique.test.ts` dans un lot dédié.
- **Collaborateur à l'ouverture** : redirigé vers l'agenda (pas de tableau de bord réduit) ; plus simple et sans statistiques, conforme à la fiche. Remplace la ligne « Tableau de bord (sans statistiques) » de la maquette.
- **Écran Équipe** : formulaire d'invitation avant la liste ; compteur « n / 3 places » près de « Membres » ; le propriétaire s'affiche « Gérant » ; message à la limite « Limite de votre licence atteinte. ».
- **Isolation tenant B / A** : annulation et retrait filtrent par `companyId` (`lib/team/invitations.ts`) ; un test vérifie la requête envoyée (`tests/l93-invitations.test.ts`) ; le lot ne contient aucun test sur base réelle.
- **Statut « Prochainement »** de la page tarifaire : hors lot, à trancher par Clément avant mise en production.
