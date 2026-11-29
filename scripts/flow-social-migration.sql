-- ============================================================================
--  DetailFlow — LOT L127 : Flow publie les avant/après sur Instagram
--
--  Migration ADDITIVE et IDEMPOTENTE (IF NOT EXISTS) : aucun DROP, RENAME ni
--  changement de type. NON exécutée automatiquement : à appliquer à la main
--  (Preview d'abord, branche de sauvegarde Neon avant la prod).
--
--  - social_accounts   : compte social connecté (jeton CHIFFRÉ), 1 par entreprise et réseau
--  - flow_social_posts : file de publication (programmé, publié, échec…)
-- ============================================================================

CREATE TABLE IF NOT EXISTS "social_accounts" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "provider" text NOT NULL,
  "providerUserId" text NOT NULL,
  "username" text NOT NULL,
  "tokenCiphertext" text NOT NULL,
  "expiresAt" timestamp with time zone,
  "lastRefreshAt" timestamp with time zone,
  "autoPublish" boolean NOT NULL DEFAULT false,
  "connectedByUserId" text,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "social_accounts_companyId_provider_idx"
  ON "social_accounts" ("companyId", "provider");

CREATE TABLE IF NOT EXISTS "flow_social_posts" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "provider" text NOT NULL,
  "bookingId" integer REFERENCES "bookings"("id") ON DELETE SET NULL,
  "status" text NOT NULL DEFAULT 'scheduled',
  "caption" text NOT NULL,
  "format" text NOT NULL DEFAULT 'portrait',
  "mediaPaths" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "scheduledAt" timestamp with time zone NOT NULL,
  "attempts" integer NOT NULL DEFAULT 0,
  "nextAttemptAt" timestamp with time zone,
  "lockedAt" timestamp with time zone,
  "publishedAt" timestamp with time zone,
  "providerMediaId" text,
  "lastErrorCode" text,
  "createdByUserId" text,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "flow_social_posts_companyId_idx"
  ON "flow_social_posts" ("companyId", "createdAt");
CREATE INDEX IF NOT EXISTS "flow_social_posts_status_scheduledAt_idx"
  ON "flow_social_posts" ("status", "scheduledAt");
