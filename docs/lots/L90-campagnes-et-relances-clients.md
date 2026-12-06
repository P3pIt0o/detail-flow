# L90 — Campagnes et relances clients (Performance et Équipe)

Risque : critique (envois de masse, données clients, quotas SMS). Fonction annoncée « Prochainement » dans Performance et Équipe (`plans.ts`).

## À faire
- Nouvelle feature gated `client_campaigns` (PLAN_MATRIX : BUSINESS et ENTERPRISE ; contrôle serveur `canUseFeature`).
- Dans « Clients » : créer une campagne en 3 écrans courts — à qui (segments prêts à l'emploi : clients sans visite depuis 3, 6 ou 12 mois ; clients d'une
  prestation ; tous), quoi (modèle e-mail ou SMS prérempli et modifiable, aperçu), quand (maintenant ou date) — puis résumé et envoi.
- E-mail via Resend, SMS via le module existant `lib/sms/` en **décomptant les crédits SMS** (refus clair si crédits insuffisants, jamais d'envoi partiel
  silencieux). Lien de désinscription obligatoire, clients désinscrits exclus, consentement respecté (RGPD), limite d'envoi par heure.
- Historique : envoyés, ouverts si disponible, réservations venues du lien de la campagne.
- Migration additive si besoin (`scripts/l90-campagnes-migration.sql`), exécutée par Clément. Tenants : tout filtré par `companyId` + tests tenant B ≠ A.
- Texte des offres : déplacer « Campagnes et relances clients » de « Prochainement » vers les points inclus de Performance et Équipe (aucun autre texte de vente).
Aperçu : les 3 écrans de création sur téléphone.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
