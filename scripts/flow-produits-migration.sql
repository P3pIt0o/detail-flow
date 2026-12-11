-- ============================================================================
--  DetailFlow — LOT L131 : Flow, suivi des produits et tournée du jour
--
--  Migration STRICTEMENT ADDITIVE et IDEMPOTENTE.
--    - aucun DROP, aucun RENAME, aucun changement de type ;
--    - IF NOT EXISTS partout : ré-exécutable sans effet de bord ;
--    - les achats existants de l'onglet Produits restent inchangés (colonnes
--      nullables, ou avec un DEFAULT sûr).
--
--  À appliquer MANUELLEMENT après revue (Preview d'abord).
-- ============================================================================

/* -------- 1. Suivi d'un produit, porté par sa ligne d'achat la plus récente -- */
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "containerMl" integer;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "isConcentrate" boolean NOT NULL DEFAULT false;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "dilutionParts" integer;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "usagePerJobMl" integer;
-- Reste estimé en ml de produit tel qu'acheté (décimal : 1:100 retire moins d'un ml par prestation).
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "stockMl" double precision;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "alertJobs" integer NOT NULL DEFAULT 10;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "serviceIds" jsonb;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "jobsSincePurchase" integer NOT NULL DEFAULT 0;

/* -------- 2. Registre des décomptes : un produit décompté une fois par RDV --- */
CREATE TABLE IF NOT EXISTS "flow_product_usages" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "productId" integer NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  "bookingId" integer NOT NULL,
  "jobs" integer NOT NULL DEFAULT 1,
  "usedMl" double precision NOT NULL DEFAULT 0,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "flow_product_usages_product_booking_idx"
  ON "flow_product_usages" ("productId", "bookingId");
CREATE INDEX IF NOT EXISTS "flow_product_usages_companyId_idx" ON "flow_product_usages" ("companyId");

/* -------- 3. Itinéraire du jour : quota d'appels et résultat gardé --------- */
CREATE TABLE IF NOT EXISTS "flow_route_days" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "day" date NOT NULL,
  "calls" integer NOT NULL DEFAULT 0,
  "stopsKey" text,
  "result" jsonb,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "flow_route_days_company_day_idx" ON "flow_route_days" ("companyId", "day");
