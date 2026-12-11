-- ============================================================================
--  L109 (reprise du 10/12/2026) — Nouveautés par e-mail : ticket « 2/2 »
-- ----------------------------------------------------------------------------
--  Additive et idempotente (IF NOT EXISTS) : deux colonnes ajoutées à
--  newsletter_deliveries, aucune contrainte ni table existante modifiée.
--  À appliquer APRÈS scripts/l109-newsletter-migration.sql.
--  Exécution MANUELLE par Clément (Preview d'abord, puis prod après une branche
--  de sauvegarde Neon). Sans cette migration, le code qui lit ces colonnes échoue
--  et l'envoi est repris au passage suivant (rien n'est perdu ni doublé).
-- ============================================================================

ALTER TABLE "newsletter_deliveries" ADD COLUMN IF NOT EXISTS "part2SentAt" timestamp;
ALTER TABLE "newsletter_deliveries" ADD COLUMN IF NOT EXISTS "part2MessageId" text;

CREATE INDEX IF NOT EXISTS "newsletter_deliveries_part2MessageId_idx" ON "newsletter_deliveries" ("part2MessageId");
