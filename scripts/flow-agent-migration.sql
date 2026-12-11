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

-- E-mails de prospection : au plus un premier envoi (step 1) et une relance (step 2) par prospect.
CREATE TABLE IF NOT EXISTS "flow_outreach" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "leadId" integer NOT NULL,
  "planId" integer,
  "angle" text NOT NULL,
  "email" text,
  "email_hash" text,
  "step" integer NOT NULL,
  -- pending | sending | sent | failed | dismissed | no_address
  "status" text NOT NULL DEFAULT 'pending',
  "approved" boolean NOT NULL DEFAULT false,
  "reason" text,
  "sent_day" date,
  "sent_at" timestamp,
  "replied_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "flow_outreach_company_lead_step_idx" ON "flow_outreach" ("companyId", "leadId", "step");
CREATE INDEX IF NOT EXISTS "flow_outreach_hash_idx" ON "flow_outreach" ("email_hash");
CREATE INDEX IF NOT EXISTS "flow_outreach_company_status_idx" ON "flow_outreach" ("companyId", "status");

-- Décalage météo : au plus une proposition par rendez-vous À UNE DATE ET UNE HEURE ; seul le jeton haché est stocké.
CREATE TABLE IF NOT EXISTS "flow_reschedules" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "bookingId" integer NOT NULL,
  "token_hash" text NOT NULL,
  "old_date" date NOT NULL,
  "old_time" text NOT NULL,
  "slots" jsonb NOT NULL,
  -- rain | frost
  "weather" text NOT NULL DEFAULT 'rain',
  -- proposed | chosen
  "status" text NOT NULL DEFAULT 'proposed',
  "new_date" date,
  "new_time" text,
  "chosen_at" timestamp,
  "expires_at" timestamp NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "flow_reschedules_company_visit_idx" ON "flow_reschedules" ("companyId", "bookingId", "old_date", "old_time");
CREATE UNIQUE INDEX IF NOT EXISTS "flow_reschedules_token_idx" ON "flow_reschedules" ("token_hash");

-- Désinscriptions de la prospection, COMMUNES à toute la plateforme. Seule table L137
-- sans "companyId" : elle ne contient qu'une empreinte d'adresse, aucune donnée d'un pro.
CREATE TABLE IF NOT EXISTS "flow_outreach_opt_outs" (
  "email_hash" text PRIMARY KEY,
  "created_at" timestamp NOT NULL DEFAULT now()
);
