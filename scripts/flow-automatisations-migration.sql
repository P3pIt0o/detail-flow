-- =============================================================================
-- L130 — Flow : météo et relances d'entretien
-- -----------------------------------------------------------------------------
-- Migration ADDITIVE et IDEMPOTENTE (rejouable sans effet). Aucun DROP, aucun
-- RENAME, aucun changement de type, aucune donnée existante modifiée.
-- À appliquer À LA MAIN, sur Preview d'abord, puis en production après une
-- branche de sauvegarde Neon.
--
--   flow_automation_settings : réglages Flow par entreprise (météo, relances,
--                              envoi automatique des relances).
--   flow_service_followups   : délai de relance choisi par prestation
--                              (delay_months NULL = jamais).
--   flow_messages            : propositions et messages aux clients ; une seule
--                              ligne par entreprise et par événement (anti-doublon).
--   flow_opt_outs            : clients désinscrits des relances et des offres.
--
-- Sans cette migration, Flow reste masqué : aucun envoi, aucune erreur.
-- =============================================================================

CREATE TABLE IF NOT EXISTS "flow_automation_settings" (
  "companyId" integer PRIMARY KEY REFERENCES "companies"("id") ON DELETE CASCADE,
  "weather_enabled" boolean NOT NULL DEFAULT true,
  "followups_enabled" boolean NOT NULL DEFAULT true,
  "followups_auto_send" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "flow_service_followups" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "serviceId" integer NOT NULL REFERENCES "services"("id") ON DELETE CASCADE,
  "delay_months" integer,
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "flow_service_followups_delay_check" CHECK ("delay_months" IS NULL OR ("delay_months" >= 1 AND "delay_months" <= 24))
);
CREATE UNIQUE INDEX IF NOT EXISTS "flow_service_followups_company_service_idx"
  ON "flow_service_followups" ("companyId", "serviceId");

CREATE TABLE IF NOT EXISTS "flow_messages" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "event_key" text NOT NULL,
  -- weather | followup | season_offer (proposition au pro) | season (message client)
  "kind" text NOT NULL,
  -- proposed | queued | sending | sent | failed | dismissed
  "status" text NOT NULL DEFAULT 'proposed',
  "bookingId" integer,
  "serviceId" integer,
  "contact" text,
  "recipient_name" text,
  "recipient_email" text,
  "recipient_phone" text,
  "channel" text,
  "payload" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "reason" text,
  "provider_message_id" text,
  "sent_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "flow_messages_company_event_idx"
  ON "flow_messages" ("companyId", "event_key");
CREATE INDEX IF NOT EXISTS "flow_messages_company_status_idx"
  ON "flow_messages" ("companyId", "status");
CREATE INDEX IF NOT EXISTS "flow_messages_company_contact_idx"
  ON "flow_messages" ("companyId", "contact");

CREATE TABLE IF NOT EXISTS "flow_opt_outs" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "contact" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "flow_opt_outs_company_contact_idx"
  ON "flow_opt_outs" ("companyId", "contact");
