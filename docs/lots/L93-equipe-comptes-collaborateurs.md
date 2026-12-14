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
- **À confirmer par Clément** : en offre unique, les anciens abonnés PRO / BUSINESS ont aussi `team_members` (règle L138 : mêmes droits que l'offre vendue). La ligne « ENTERPRISE uniquement » ci-dessus vaut pour l'ancien mode.
- Gérant = OWNER ou ADMIN. Une invitation ne crée qu'un Collaborateur. Limite = `maxTeamMembers` existant (propriétaire compris).
- Un compte appartient à une seule entreprise : l'invitation est refusée sinon.
- Sans le droit (changement de formule), le gérant peut toujours voir et retirer ses collaborateurs ; inviter et accepter sont refusés.
- Collaborateur : termine une visite, crée et émet sa facture, encaisse au plus le solde à la date du jour. Il arrive sur l'agenda (pas de tableau de bord réduit) et n'est pas invité aux notifications.
