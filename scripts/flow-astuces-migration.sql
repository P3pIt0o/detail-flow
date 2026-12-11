-- ============================================================================
--  LOT L155 : les astuces du terrain dans Flow
--
--  Migration ADDITIVE et IDEMPOTENTE (IF NOT EXISTS) : aucun DROP, RENAME ni
--  changement de type. NON exécutée automatiquement : à appliquer à la main
--  (Preview d'abord, branche de sauvegarde Neon avant la prod).
--
--  Sans cette migration : aucune carte « Astuce de la semaine », aucune astuce
--  au débrief, l'interrupteur affiche « Bientôt disponible » ; la page
--  « Bonnes pratiques » (lecture) reste disponible.
--
--  ORDRE DE DÉPLOIEMENT RECOMMANDÉ :
--    1. Appliquer ce fichier sur la base Preview, ouvrir Aujourd'hui.
--    2. Créer une branche de sauvegarde Neon de la prod.
--    3. Appliquer ce fichier sur la prod (rejouable sans risque).
--    4. Seulement ensuite : fusionner la PR et déployer.
--
--  - flow_tips_state : une ligne par entreprise (interrupteur, astuces vues et
--    gardées, thèmes écartés, astuce de la semaine en cours).
-- ============================================================================

CREATE TABLE IF NOT EXISTS "flow_tips_state" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "enabled" boolean NOT NULL DEFAULT true,
  "seen" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "kept" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "dismissed_themes" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "week_key" text,
  "week_tip_id" text,
  "week_closed" boolean NOT NULL DEFAULT false,
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "flow_tips_state_companyId_idx" ON "flow_tips_state" ("companyId");
