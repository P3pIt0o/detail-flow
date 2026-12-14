-- ============================================================================
--  DetailFlow — LOT L182 : planificateur Instagram de la PLATEFORME
--
--  Migration ADDITIVE et IDEMPOTENTE (IF NOT EXISTS) : aucun DROP, RENAME ni
--  changement de type. NON exécutée automatiquement : à appliquer à la main
--  (Preview d'abord, branche de sauvegarde Neon avant la prod).
--
--  Tables SANS companyId : réservées aux super-admins, aucun tenant client.
--  - platform_social_accounts : un compte Instagram (jeton CHIFFRÉ) par emplacement
--  - platform_social_posts    : file de publication ; idempotencyKey unique
-- ============================================================================

CREATE TABLE IF NOT EXISTS "platform_social_accounts" (
  "id" serial PRIMARY KEY,
  "slot" text NOT NULL,
  "providerUserId" text NOT NULL,
  "username" text NOT NULL,
  "tokenCiphertext" text NOT NULL,
  "expiresAt" timestamp with time zone,
  "lastRefreshAt" timestamp with time zone,
  "connectedByUserId" text,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "platform_social_accounts_slot_idx"
  ON "platform_social_accounts" ("slot");

CREATE TABLE IF NOT EXISTS "platform_social_posts" (
  "id" serial PRIMARY KEY,
  "slot" text NOT NULL,
  "kind" text NOT NULL,
  "status" text NOT NULL DEFAULT 'scheduled',
  "caption" text NOT NULL DEFAULT '',
  "mediaPaths" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "taggedUsername" text,
  "idempotencyKey" text NOT NULL,
  "scheduledAt" timestamp with time zone NOT NULL,
  "attempts" integer NOT NULL DEFAULT 0,
  "nextAttemptAt" timestamp with time zone,
  "lockedAt" timestamp with time zone,
  "containerId" text,
  "publishedAt" timestamp with time zone,
  "providerMediaId" text,
  "permalink" text,
  "lastErrorCode" text,
  "createdByUserId" text,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "platform_social_posts_idempotencyKey_idx"
  ON "platform_social_posts" ("idempotencyKey");
CREATE INDEX IF NOT EXISTS "platform_social_posts_status_scheduledAt_idx"
  ON "platform_social_posts" ("status", "scheduledAt");
