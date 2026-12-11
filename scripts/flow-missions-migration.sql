-- =============================================================================
-- L147 — Flow : missions avec une suite
-- -----------------------------------------------------------------------------
-- Migration ADDITIVE et IDEMPOTENTE (rejouable sans effet). Aucun DROP, aucun
-- RENAME, aucun changement de type, aucune donnée existante modifiée.
-- Prérequis : flow-agent-migration.sql (L137).
-- À appliquer À LA MAIN, sur Preview d'abord, puis en production après une
-- branche de sauvegarde Neon.
--
--   flow_outreach.answer : réponse notée par le pro (interested | not_interested | call_back).
--
-- Sans cette migration : la page Flow n'affiche ni mission ni réponse à noter (rien ne casse).
-- =============================================================================

ALTER TABLE "flow_outreach" ADD COLUMN IF NOT EXISTS "answer" text;
