-- ============================================================================
--  DetailFlow — LOT L142 : Flow, suivi de consommation des produits
--
--  Migration STRICTEMENT ADDITIVE et IDEMPOTENTE (étend L131).
--    - aucun DROP, aucun RENAME, aucun changement de type ;
--    - IF NOT EXISTS partout : ré-exécutable sans effet de bord ;
--    - colonnes nullables : les produits existants restent inchangés.
--
--  À appliquer MANUELLEMENT après revue (Preview d'abord), APRÈS
--  scripts/flow-produits-migration.sql (L131).
-- ============================================================================

/* -------- 1. Fiche produit : dilution et dose conseillées par le fabricant --- */
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "dilutionFabricant" text;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "doseConseilleeMl" integer;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "bankId" text;

/* -------- 2. Alertes : une par produit, type et période --------------------- */
CREATE TABLE IF NOT EXISTS "flow_product_alerts" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "productKey" text NOT NULL,
  "kind" text NOT NULL,
  "period" text NOT NULL,
  "message" text NOT NULL,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "flow_product_alerts_unique_idx"
  ON "flow_product_alerts" ("companyId", "productKey", "kind", "period");

/* -------- 3. Réglage : une ligne par entreprise (absente = activé) ---------- */
CREATE TABLE IF NOT EXISTS "flow_product_settings" (
  "companyId" integer PRIMARY KEY REFERENCES "companies"("id") ON DELETE CASCADE,
  "enabled" boolean NOT NULL DEFAULT true,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);
