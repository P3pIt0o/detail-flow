-- ============================================================================
-- L187 — L'actu du detailing dans le Ticket + blog de DetailFlow programmé
-- (additif, idempotent)
-- ----------------------------------------------------------------------------
-- 1. "platform_weekly_news" : l'actu de la semaine du Ticket du mardi (table de
--    la plateforme, sans companyId). Une seule ligne « prete » par semaine ISO.
-- 2. "blogPosts"."scheduledFor" : heure de publication d'un article au statut
--    « scheduled » (nullable, aucune valeur par défaut, aucune ligne modifiée).
--
-- SÛRETÉ : aucun UPDATE, aucun DROP, aucun RENAME, aucun changement de type.
-- IDEMPOTENT : rejouable sans effet de bord.
-- NE PAS exécuter automatiquement : branche Neon de dev d'abord (Preview), puis
-- production AVANT la fusion (branche de sauvegarde Neon créée juste avant).
-- Additive : l'ancien code fonctionne avec ces colonnes, pas l'inverse.
-- 3. "blogPosts"."category" : étiquette d'un article de la plateforme (nullable).
-- ============================================================================

CREATE TABLE IF NOT EXISTS "platform_weekly_news" (
  "id"         serial PRIMARY KEY,
  "week"       text NOT NULL,
  "title"      text NOT NULL,
  "summary"    text NOT NULL,
  "sourceName" text NOT NULL,
  "sourceUrl"  text NOT NULL,
  "toolName"   text,
  "toolText"   text,
  "toolUrl"    text,
  "status"     text NOT NULL DEFAULT 'prete',
  "createdAt"  timestamp NOT NULL DEFAULT now(),
  "updatedAt"  timestamp NOT NULL DEFAULT now()
);

-- Une seule actu « prête » par semaine.
CREATE UNIQUE INDEX IF NOT EXISTS "platform_weekly_news_week_ready_key"
  ON "platform_weekly_news" ("week") WHERE "status" = 'prete';
CREATE INDEX IF NOT EXISTS "platform_weekly_news_week_idx"
  ON "platform_weekly_news" ("week");

ALTER TABLE "blogPosts" ADD COLUMN IF NOT EXISTS "scheduledFor" timestamp;
ALTER TABLE "blogPosts" ADD COLUMN IF NOT EXISTS "category" text;
