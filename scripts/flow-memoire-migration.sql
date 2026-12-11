-- ============================================================================
--  LOT L129 : Flow propose chaque jour et apprend du detailer
--
--  Migration ADDITIVE et IDEMPOTENTE (IF NOT EXISTS) : aucun DROP, RENAME ni
--  changement de type. NON exécutée automatiquement : à appliquer à la main
--  (Preview d'abord, branche de sauvegarde Neon avant la prod).
--
--  Sans cette migration : le point du jour, « Ce que Flow sait de moi » et le
--  débrief de fin de visite restent masqués ; tout le reste fonctionne.
--
--  ORDRE DE DÉPLOIEMENT RECOMMANDÉ :
--    1. Appliquer ce fichier sur la base Preview, ouvrir Aujourd'hui et Flow.
--    2. Créer une branche de sauvegarde Neon de la prod.
--    3. Appliquer ce fichier sur la prod (rejouable sans risque).
--    4. Seulement ensuite : fusionner la PR et déployer.
--
--  - flow_memory    : réglages du point du jour, consignes, réponses, cerveau
--                     Markdown (une ligne par entreprise)
--  - flow_proposals : le point du jour (une ligne par entreprise et par jour)
--  - flow_debriefs  : débrief de fin de visite (une ligne par réservation)
-- ============================================================================

CREATE TABLE IF NOT EXISTS "flow_memory" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "enabled" boolean NOT NULL DEFAULT false,
  "activated_at" timestamp,
  "brief_time" text NOT NULL DEFAULT '08:00',
  "sms_enabled" boolean NOT NULL DEFAULT true,
  "rules" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "topics" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "asked" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "outcomes" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "notes" text NOT NULL DEFAULT '',
  "brain" text NOT NULL DEFAULT '',
  "summarized_at" timestamp,
  "turns_day" text,
  "turns_count" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "flow_memory_companyId_idx"
  ON "flow_memory" ("companyId");

CREATE TABLE IF NOT EXISTS "flow_proposals" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "day" text NOT NULL,
  "point" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "source" text NOT NULL DEFAULT 'rules',
  "sms_status" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "flow_proposals_companyId_day_idx"
  ON "flow_proposals" ("companyId", "day");

CREATE TABLE IF NOT EXISTS "flow_debriefs" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "bookingId" integer NOT NULL REFERENCES "bookings"("id") ON DELETE CASCADE,
  "duration" text NOT NULL,
  "issues" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "note" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "flow_debriefs_companyId_bookingId_idx"
  ON "flow_debriefs" ("companyId", "bookingId");
