-- ============================================================================
--  DetailFlow — LOT L126 : Flow trouve les prospects pros
--
--  Migration STRICTEMENT ADDITIVE et IDEMPOTENTE.
--    - aucun DROP, aucun RENAME, aucun changement de type ;
--    - IF NOT EXISTS partout : ré-exécutable sans effet de bord ;
--    - aucune donnée existante modifiée.
--
--  Prérequis : scripts/flow-profiles-migration.sql (L125, colonne leads.kind).
--  Tant que ce fichier n'est pas appliqué, la recherche de prospects affiche
--  « Flow est en cours d'installation » et n'appelle pas Google.
--
--  ORDRE DE DÉPLOIEMENT : Preview, puis sauvegarde Neon, puis prod, puis fusionner.
--  À appliquer MANUELLEMENT après revue.
-- ============================================================================

/* -------- Recherches de prospects : quota par entreprise et par jour ------- */
CREATE TABLE IF NOT EXISTS "flow_prospect_days" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "day" date NOT NULL,
  "searches" integer NOT NULL DEFAULT 0,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "flow_prospect_days_company_day_idx" ON "flow_prospect_days" ("companyId", "day");
