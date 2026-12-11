-- ============================================================================
--  DetailFlow — LOT L105 : fin de visite (compte rendu et photos internes)
--
--  Migration STRICTEMENT ADDITIVE et IDEMPOTENTE.
--    - une nouvelle table, aucun DROP, aucun RENAME, aucun changement de type ;
--    - IF NOT EXISTS partout : ré-exécutable sans effet de bord.
--
--  Un compte rendu par réservation et par entreprise. Interne : jamais envoyé
--  au client ni publié. Les photos sont des chemins de fichiers Blob PRIVÉS
--  (`visit-photos/company-<id>/booking-<id>/…`).
--
--  À appliquer MANUELLEMENT après revue (Preview d'abord).
-- ============================================================================

CREATE TABLE IF NOT EXISTS "visit_reports" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "bookingId" integer NOT NULL,
  "note" text NOT NULL DEFAULT '',
  -- Liste de { "kind": "before" | "after", "pathname": "visit-photos/…" }.
  "photos" jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Encaissement en cours (verrou de 2 minutes) : empêche deux encaissements simultanés.
  "paying_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

ALTER TABLE "visit_reports" ADD COLUMN IF NOT EXISTS "paying_at" timestamp;

CREATE UNIQUE INDEX IF NOT EXISTS "visit_reports_company_booking_idx"
  ON "visit_reports" ("companyId", "bookingId");
