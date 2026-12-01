-- =============================================================================
-- L137 — Flow proactif
-- -----------------------------------------------------------------------------
-- Migration ADDITIVE et IDEMPOTENTE (rejouable sans effet). Aucun DROP, aucun
-- RENAME, aucun changement de type, aucune donnée existante modifiée.
-- Prérequis : flow-automatisations-migration.sql (L130).
-- À appliquer À LA MAIN, sur Preview d'abord, puis en production après une
-- branche de sauvegarde Neon.
--
--   flow_agent_settings : modes par automatisation, réglages chiffrés, pause.
--
-- Sans cette migration : rien ne change et rien de nouveau ne part.
-- =============================================================================

CREATE TABLE IF NOT EXISTS "flow_agent_settings" (
  "companyId" integer PRIMARY KEY REFERENCES "companies"("id") ON DELETE CASCADE,
  "modes" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "knobs" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "paused" boolean NOT NULL DEFAULT false,
  "auto_offer_answered" boolean NOT NULL DEFAULT false,
  "updated_at" timestamp NOT NULL DEFAULT now()
);

-- Un plan par entreprise et par semaine (lundi). `data` : objectif et actions suivies.
CREATE TABLE IF NOT EXISTS "flow_week_plans" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "week" date NOT NULL,
  -- proposed | validated | skipped
  "status" text NOT NULL DEFAULT 'proposed',
  "data" jsonb NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "flow_week_plans_company_week_idx" ON "flow_week_plans" ("companyId", "week");
