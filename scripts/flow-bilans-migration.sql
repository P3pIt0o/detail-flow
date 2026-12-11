-- ============================================================================
--  LOT L141 : « Flow vérifie mes prix » et les bilans de Flow
--
--  Migration ADDITIVE et IDEMPOTENTE (IF NOT EXISTS) : aucun DROP, RENAME ni
--  changement de type. NON exécutée automatiquement : à appliquer à la main
--  (Preview d'abord, branche de sauvegarde Neon avant la prod).
--
--  Sans cette migration : la fenêtre des bilans se lit, « Appliquer » est refusé
--  avec un message clair et le temps réellement passé n'est pas enregistré.
--
--  ORDRE DE DÉPLOIEMENT RECOMMANDÉ :
--    1. Appliquer ce fichier sur la base Preview, ouvrir Flow.
--    2. Créer une branche de sauvegarde Neon de la prod.
--    3. Appliquer ce fichier sur la prod (rejouable sans risque).
--    4. Seulement ensuite : fusionner la PR et déployer.
--
--  - flow_price_changes   : historique des prix et durées appliqués (annulation)
--  - flow_bilan_state     : bilans coupés, réponses, dates (une ligne par entreprise)
--  - flow_visit_durations : minutes réellement passées (une ligne par réservation)
-- ============================================================================

CREATE TABLE IF NOT EXISTS "flow_price_changes" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "serviceId" integer NOT NULL,
  "service_name" text NOT NULL,
  "finding_key" text NOT NULL,
  "field" text NOT NULL,
  "before_values" jsonb NOT NULL,
  "after_values" jsonb NOT NULL,
  "applied_at" timestamp NOT NULL DEFAULT now(),
  "undone_at" timestamp
);

CREATE INDEX IF NOT EXISTS "flow_price_changes_companyId_idx"
  ON "flow_price_changes" ("companyId");

CREATE TABLE IF NOT EXISTS "flow_bilan_state" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "muted" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "answers" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "seen" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "flow_bilan_state_companyId_idx"
  ON "flow_bilan_state" ("companyId");

CREATE TABLE IF NOT EXISTS "flow_visit_durations" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "bookingId" integer NOT NULL REFERENCES "bookings"("id") ON DELETE CASCADE,
  "minutes" integer NOT NULL,
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "flow_visit_durations_companyId_bookingId_idx"
  ON "flow_visit_durations" ("companyId", "bookingId");
