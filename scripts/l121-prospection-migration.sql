-- =============================================================================
-- L121 — Prospection pro : prospects, désinscriptions, recherches
-- -----------------------------------------------------------------------------
-- Migration ADDITIVE et IDEMPOTENTE (rejouable sans effet). Aucun DROP, aucun
-- RENAME, aucun changement de type, aucune donnée existante modifiée.
-- À appliquer À LA MAIN : base de dev (Preview) d'abord, puis production après
-- une branche de sauvegarde Neon.
--
--   prospects          : pros suivis par une entreprise (étapes, note, prochaine
--                        action, relance unique après devis).
--   prospect_opt_outs  : adresses e-mail qui ne veulent plus être relancées
--                        (conservées même si la fiche prospect est supprimée).
--   prospect_searches  : compteur des recherches (limite par heure) et
--                        résultats gardés 24 h (cache par entreprise).
--
-- Toutes les lignes portent "companyId" (suppression en cascade avec
-- l'entreprise). Sans cette migration l'écran annonce « indisponible » et le
-- cron ne fait rien.
-- =============================================================================

CREATE TABLE IF NOT EXISTS "prospects" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "target" text,
  "siret" text,
  "address" text,
  "contact_name" text,
  "phone" text,
  "email" text,
  "stage" text NOT NULL DEFAULT 'to_contact',
  "note" text,
  "next_action" text,
  "next_action_date" date,
  "followup_enabled" boolean NOT NULL DEFAULT false,
  "followup_delay_days" integer NOT NULL DEFAULT 7,
  "followup_message" text,
  "quote_sent_at" timestamp,
  "followup_due_at" timestamp,
  "followup_status" text,
  "followup_reason" text,
  "followup_sent_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "prospects_stage_check" CHECK ("stage" IN ('to_contact', 'contacted', 'interested', 'quote_sent', 'client')),
  CONSTRAINT "prospects_followup_delay_check" CHECK ("followup_delay_days" >= 2 AND "followup_delay_days" <= 30)
);
CREATE INDEX IF NOT EXISTS "prospects_company_stage_idx" ON "prospects" ("companyId", "stage");
CREATE INDEX IF NOT EXISTS "prospects_followup_due_idx" ON "prospects" ("followup_status", "followup_due_at");
CREATE UNIQUE INDEX IF NOT EXISTS "prospects_company_siret_idx" ON "prospects" ("companyId", "siret") WHERE "siret" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "prospect_opt_outs" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "email" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "prospect_opt_outs_company_email_idx" ON "prospect_opt_outs" ("companyId", "email");

CREATE TABLE IF NOT EXISTS "prospect_searches" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "query_key" text NOT NULL,
  "results" jsonb,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "prospect_searches_company_created_idx" ON "prospect_searches" ("companyId", "created_at");
