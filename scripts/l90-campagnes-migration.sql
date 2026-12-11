-- ============================================================================
-- L90 — Campagnes et relances clients (Performance / Équipe)
-- ----------------------------------------------------------------------------
-- Migration ADDITIVE et IDEMPOTENTE (IF NOT EXISTS partout) : aucune table ni
-- colonne existante n'est modifiée, renommée ou supprimée.
-- À appliquer À LA MAIN : base de dev (Preview) d'abord, puis production
-- (branche de sauvegarde Neon créée juste avant).
-- Sans cette migration, l'écran « Campagnes » annonce « indisponible » et la
-- passe cron ne fait rien (contrôle colonne par colonne + index uniques).
-- Toutes les lignes portent "companyId" (isolation multi-tenant).
-- ============================================================================

CREATE TABLE IF NOT EXISTS client_campaigns (
  id SERIAL PRIMARY KEY,
  "companyId" INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  segment TEXT NOT NULL,
  "serviceId" INTEGER,
  "serviceName" TEXT,
  channel TEXT NOT NULL,
  subject TEXT,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  "scheduledAt" TIMESTAMP NOT NULL,
  "recipientsCount" INTEGER NOT NULL DEFAULT 0,
  "creditsReserved" INTEGER NOT NULL DEFAULT 0,
  "createdByUserId" TEXT,
  "finishedAt" TIMESTAMP,
  "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS client_campaigns_company_idx ON client_campaigns ("companyId");
CREATE INDEX IF NOT EXISTS client_campaigns_due_idx ON client_campaigns (status, "scheduledAt");

CREATE TABLE IF NOT EXISTS client_campaign_recipients (
  id SERIAL PRIMARY KEY,
  "companyId" INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  "campaignId" INTEGER NOT NULL REFERENCES client_campaigns(id) ON DELETE CASCADE,
  ref TEXT NOT NULL,
  "contactKey" TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  name TEXT NOT NULL DEFAULT '',
  "smsText" TEXT,
  "creditsHeld" INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  "attemptAt" TIMESTAMP,
  "sentAt" TIMESTAMP,
  "clickedAt" TIMESTAMP,
  "errorCode" TEXT,
  "createdAt" TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS client_campaign_recipients_ref_key ON client_campaign_recipients (ref);
CREATE UNIQUE INDEX IF NOT EXISTS client_campaign_recipients_contact_key ON client_campaign_recipients ("campaignId", "contactKey");
CREATE INDEX IF NOT EXISTS client_campaign_recipients_company_idx ON client_campaign_recipients ("companyId");
CREATE INDEX IF NOT EXISTS client_campaign_recipients_pending_idx ON client_campaign_recipients ("campaignId", status);
CREATE INDEX IF NOT EXISTS client_campaign_recipients_attempt_idx ON client_campaign_recipients ("companyId", "attemptAt");

CREATE TABLE IF NOT EXISTS client_campaign_unsubscribes (
  id SERIAL PRIMARY KEY,
  "companyId" INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  contact TEXT NOT NULL,
  "createdAt" TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS client_campaign_unsubscribes_key ON client_campaign_unsubscribes ("companyId", channel, contact);
