/**
 * L112 — RÉGLAGE UNIQUE DE L'OFFRE COMMERCIALE.
 *
 * `true`  : une seule offre payante « DetailFlow » (39 €/mois ou 390 €/an, plan technique ENTERPRISE).
 *           Les anciens abonnés (PRO, BUSINESS, ENTERPRISE) gardent leur prix et reçoivent tous les droits.
 * `false` : retour aux anciennes formules (Indépendant, Performance, Équipe), anciens droits, anciens SMS.
 *
 * Ce réglage pilote : la grille vendue (`lib/pricing/plans.ts`), les droits (`PLAN_MATRIX`), les SMS mensuels
 * (`lib/sms/config.ts`), le Checkout (`lib/billing/saas-admin.ts`) et l'écran « Mon abonnement ».
 * Les textes de la landing et de la FAQ reviennent, eux, par annulation de leur commit (voir le rapport L112).
 *
 * Fichier PUR : aucun import, importable partout (client, serveur, tests).
 */
export const OFFRE_UNIQUE: boolean = true
