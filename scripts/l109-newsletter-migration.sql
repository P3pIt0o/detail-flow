-- ============================================================================
--  L109 — « Les nouveautés DetailFlow » par e-mail (prospects et comptes)
-- ----------------------------------------------------------------------------
--  Additive et idempotente (IF NOT EXISTS) : aucune table existante modifiée.
--  Tables de PLATEFORME, sans companyId (super-admin et tâches serveur uniquement).
--  Exécution MANUELLE par Clément (Preview d'abord, puis prod après une branche
--  de sauvegarde Neon). Sans cette migration, rien ne casse et rien ne part.
--  Les envois sont SUSPENDUS par défaut (newsletter_settings.paused = true).
-- ============================================================================

CREATE TABLE IF NOT EXISTS "newsletter_contacts" (
  "id" serial PRIMARY KEY,
  "email" text NOT NULL,
  "firstName" text,
  "company" text,
  "country" text,
  "consent" boolean NOT NULL DEFAULT false,
  "source" text,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "newsletter_contacts_email_unique" UNIQUE ("email")
);

CREATE TABLE IF NOT EXISTS "newsletter_blocklist" (
  "email" text PRIMARY KEY,
  "reason" text NOT NULL,
  "createdAt" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "newsletter_campaigns" (
  "id" serial PRIMARY KEY,
  "sendDate" date NOT NULL,
  "subject" text NOT NULL,
  "newsIds" jsonb NOT NULL,
  "items" jsonb NOT NULL,
  "status" text NOT NULL DEFAULT 'sending',
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "completedAt" timestamp,
  CONSTRAINT "newsletter_campaigns_sendDate_unique" UNIQUE ("sendDate")
);

CREATE TABLE IF NOT EXISTS "newsletter_deliveries" (
  "id" serial PRIMARY KEY,
  "campaignId" integer NOT NULL REFERENCES "newsletter_campaigns"("id") ON DELETE CASCADE,
  "email" text NOT NULL,
  "dayKey" date NOT NULL,
  "status" text NOT NULL DEFAULT 'sending',
  "messageId" text,
  "openedAt" timestamp,
  "unsubscribedAt" timestamp,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "newsletter_deliveries_campaign_email_unique" UNIQUE ("campaignId", "email")
);
CREATE INDEX IF NOT EXISTS "newsletter_deliveries_dayKey_idx" ON "newsletter_deliveries" ("dayKey");
CREATE INDEX IF NOT EXISTS "newsletter_deliveries_messageId_idx" ON "newsletter_deliveries" ("messageId");
CREATE INDEX IF NOT EXISTS "newsletter_deliveries_email_idx" ON "newsletter_deliveries" ("email");

CREATE TABLE IF NOT EXISTS "newsletter_settings" (
  "id" integer PRIMARY KEY DEFAULT 1,
  "paused" boolean NOT NULL DEFAULT true,
  "pausedReason" text,
  "updatedAt" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "newsletter_settings_single_row" CHECK ("id" = 1)
);
INSERT INTO "newsletter_settings" ("id", "paused", "pausedReason")
VALUES (1, true, 'En attente d''activation par le super-admin')
ON CONFLICT ("id") DO NOTHING;

CREATE TABLE IF NOT EXISTS "newsletter_webhook_events" (
  "id" text PRIMARY KEY,
  "type" text NOT NULL,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
