# L93 — Équipe (1/3) : comptes collaborateurs et permissions

Risque : critique (authentification, tenants, rôles). Fonction annoncée « Prochainement » dans Équipe.

## À faire
- Feature gated `team_members` (ENTERPRISE uniquement), contrôle serveur.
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
- **Droit `team_members`** : ENTERPRISE (et FOUNDER), comme écrit plus haut. Les anciens PRO / BUSINESS ne l'ont pas : exception à la règle « offre unique » (L138), à relire par Clément.
- **Collaborateur à l'ouverture** : redirigé vers l'agenda (pas de tableau de bord réduit), pas d'invite aux notifications.

## Pour les clients
Rien à annoncer.
