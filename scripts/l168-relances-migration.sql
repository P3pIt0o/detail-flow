-- ============================================================================
--  L168 — Relances automatiques au detailer et suivi par entreprise
-- ----------------------------------------------------------------------------
--  Additive et idempotente (IF NOT EXISTS) : aucune table existante modifiée.
--  Exécution MANUELLE (Preview d'abord, puis prod après une branche de
--  sauvegarde Neon). Sans cette migration, rien ne casse et aucune relance
--  ne part.
-- ============================================================================

CREATE TABLE IF NOT EXISTS "relance_sends" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "blocker" text NOT NULL,
  "rank" integer NOT NULL,
  "email" text NOT NULL,
  "subject" text NOT NULL,
  "dayKey" date NOT NULL,
  "status" text NOT NULL DEFAULT 'sending',
  "messageId" text,
  "openedAt" timestamp,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "relance_sends_company_blocker_rank_unique" UNIQUE ("companyId", "blocker", "rank")
);
CREATE INDEX IF NOT EXISTS "relance_sends_dayKey_idx" ON "relance_sends" ("dayKey");
CREATE INDEX IF NOT EXISTS "relance_sends_messageId_idx" ON "relance_sends" ("messageId");

CREATE TABLE IF NOT EXISTS "relance_accounts" (
  "companyId" integer PRIMARY KEY REFERENCES "companies"("id") ON DELETE CASCADE,
  "paused" boolean NOT NULL DEFAULT false,
  "fillRequestedAt" timestamp,
  "lastVisitAt" timestamp,
  "hoursSavedAt" timestamp
);
