-- ============================================================================
-- L78 — Référencement des sites des detailers + blog (additif, idempotent)
-- ----------------------------------------------------------------------------
-- 1. "blogPosts" : articles de blog d'une entreprise (reprise de L56).
--    Compatible avec une base où la table L56 existe déjà : CREATE TABLE IF NOT
--    EXISTS, puis ADD COLUMN IF NOT EXISTS pour les colonnes ajoutées par L78
--    ("coverAlt", "cities", "serviceId").
-- 2. "tenantSeoSettings" : réglages « Référencement » (titre et description
--    Google, code Search Console, lien de la fiche Google), une ligne par
--    entreprise. Table à part : le site reste servi si elle manque.
--
-- SÛRETÉ : aucune table existante modifiée hors "blogPosts" (colonnes ajoutées
-- avec valeur par défaut), aucun UPDATE, aucun DROP, aucun changement de type.
-- IDEMPOTENT : rejouable sans effet de bord.
-- NE PAS exécuter automatiquement : branche Neon de dev d'abord, puis
-- production après fusion (branche de sauvegarde Neon créée juste avant).
-- ============================================================================

CREATE TABLE IF NOT EXISTS "blogPosts" (
  "id"          serial PRIMARY KEY,
  "companyId"   integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "slug"        text NOT NULL,
  "title"       text NOT NULL,
  "summary"     text NOT NULL DEFAULT '',
  "body"        text NOT NULL DEFAULT '',
  "coverImage"  text,
  "status"      text NOT NULL DEFAULT 'draft',
  "publishedAt" timestamp,
  "createdAt"   timestamp NOT NULL DEFAULT now(),
  "updatedAt"   timestamp NOT NULL DEFAULT now()
);

ALTER TABLE "blogPosts" ADD COLUMN IF NOT EXISTS "coverAlt" text NOT NULL DEFAULT '';
ALTER TABLE "blogPosts" ADD COLUMN IF NOT EXISTS "cities" text NOT NULL DEFAULT '';
ALTER TABLE "blogPosts" ADD COLUMN IF NOT EXISTS "serviceId" integer
  REFERENCES "services"("id") ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "blogPosts_companyId_slug_key"
  ON "blogPosts" ("companyId", "slug");

CREATE INDEX IF NOT EXISTS "blogPosts_companyId_status_published_idx"
  ON "blogPosts" ("companyId", "status", "publishedAt");

CREATE TABLE IF NOT EXISTS "tenantSeoSettings" (
  "companyId"              integer PRIMARY KEY REFERENCES "companies"("id") ON DELETE CASCADE,
  "homeTitle"              text NOT NULL DEFAULT '',
  "homeDescription"        text NOT NULL DEFAULT '',
  "googleSiteVerification" text NOT NULL DEFAULT '',
  "googleBusinessUrl"      text NOT NULL DEFAULT '',
  "updatedAt"              timestamp NOT NULL DEFAULT now()
);
