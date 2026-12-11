-- =============================================================================
-- L91 — Automatisations avancées (rappel d'entretien, relance de devis,
--       relance de client inactif, remerciement)
-- -----------------------------------------------------------------------------
-- Migration ADDITIVE et IDEMPOTENTE (rejouable sans effet). Aucun DROP, aucun
-- RENAME, aucun changement de type, aucune donnée existante modifiée.
-- À appliquer À LA MAIN, sur Preview d'abord, puis en production après une
-- branche de sauvegarde Neon. Suppose la migration Flow (L130) déjà appliquée
-- (table flow_opt_outs partagée : une seule désinscription pour tout).
--
--   automation_rules : une ligne par entreprise et par type d'automatisation
--                      (interrupteur, délai, texte). Sans ligne = désactivé.
--   automation_sends : journal des messages automatiques ; une seule ligne par
--                      entreprise et par événement (anti-doublon).
--
-- Sans cette migration : écran « Bientôt disponible », aucun envoi, aucune erreur.
-- =============================================================================

CREATE TABLE IF NOT EXISTS "automation_rules" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  -- maintenance | quote | inactive | thanks
  "type" text NOT NULL,
  "enabled" boolean NOT NULL DEFAULT false,
  "delay" integer,
  "body" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "automation_rules_company_type_idx"
  ON "automation_rules" ("companyId", "type");

CREATE TABLE IF NOT EXISTS "automation_sends" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "event_key" text NOT NULL,
  "type" text NOT NULL,
  -- queued | sending | sent | failed | dismissed
  "status" text NOT NULL DEFAULT 'queued',
  "contact" text,
  "recipient_name" text,
  "recipient_email" text,
  "recipient_phone" text,
  "bookingId" integer,
  "serviceId" integer,
  "requestId" integer,
  "channel" text,
  "payload" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "reason" text,
  "provider_message_id" text,
  "sent_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "automation_sends_company_event_idx"
  ON "automation_sends" ("companyId", "event_key");
CREATE INDEX IF NOT EXISTS "automation_sends_company_contact_idx"
  ON "automation_sends" ("companyId", "contact");
CREATE INDEX IF NOT EXISTS "automation_sends_company_status_idx"
  ON "automation_sends" ("companyId", "status");
