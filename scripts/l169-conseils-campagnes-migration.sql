-- ============================================================================
--  L169 — « Le conseil de la semaine » (ticket du mardi) et e-mails de campagne
-- ----------------------------------------------------------------------------
--  Additive et idempotente (IF NOT EXISTS) : deux colonnes sur newsletter_campaigns
--  (kind, adviceId) et une nouvelle table newsletter_scheduled_campaigns.
--  Aucun DROP, RENAME ni changement de type ; aucune contrainte existante modifiée.
--  À appliquer APRÈS scripts/l109-newsletter-migration.sql et
--  scripts/l109-newsletter-tickets-migration.sql, et AVANT le déploiement du code
--  (le code lit ces colonnes ; sans elles le passage échoue sans rien envoyer).
--  Exécution MANUELLE par Clément (Preview d'abord, puis prod après une branche
--  de sauvegarde Neon).
-- ============================================================================

ALTER TABLE "newsletter_campaigns" ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'nouveautes';
ALTER TABLE "newsletter_campaigns" ADD COLUMN IF NOT EXISTS "adviceId" text;

CREATE TABLE IF NOT EXISTS "newsletter_scheduled_campaigns" (
  "id" serial PRIMARY KEY,
  "subject" text NOT NULL,
  "body" text NOT NULL,
  "ctaLabel" text NOT NULL,
  "ctaHref" text NOT NULL,
  "sendOn" date NOT NULL,
  "status" text NOT NULL DEFAULT 'scheduled',
  "createdAt" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "newsletter_scheduled_campaigns_sendOn_idx" ON "newsletter_scheduled_campaigns" ("sendOn");
