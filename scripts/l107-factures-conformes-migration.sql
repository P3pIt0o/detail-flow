-- ============================================================================
--  L107 — Factures conformes : forme juridique figée + journal des encaissements
--
--  Migration STRICTEMENT ADDITIVE et IDEMPOTENTE.
--    - aucun DROP, aucun RENAME, aucun UPDATE de données existantes ;
--    - IF NOT EXISTS : ré-exécutable sans effet de bord ;
--    - colonne nullable : les factures déjà émises restent à NULL et gardent
--      exactement leur rendu (les nouvelles mentions ne s'impriment que
--      lorsque "issuerLegalForm" est renseigné, à l'émission).
--
--  À exécuter À LA MAIN (Preview d'abord), AVANT le déploiement du code.
-- ============================================================================

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS "issuerLegalForm" text;

-- Journal des encaissements (insertion seule, chaîné). Les paiements antérieurs
-- ne sont pas repris (rien d'antidaté). Aucune suppression en cascade.
CREATE TABLE IF NOT EXISTS payment_journal (
  id serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES companies(id),
  seq integer NOT NULL,
  "paymentId" integer NOT NULL,
  "invoiceId" integer NOT NULL,
  "invoiceNumber" text,
  "amountCents" integer NOT NULL,
  "currencyCode" text,
  method text NOT NULL,
  "paidAt" text NOT NULL,
  "recordedAt" text NOT NULL,
  "prevHash" text NOT NULL,
  hash text NOT NULL,
  CONSTRAINT payment_journal_company_seq_unique UNIQUE ("companyId", seq)
);

CREATE TABLE IF NOT EXISTS payment_journal_closures (
  id serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES companies(id),
  "periodType" text NOT NULL,
  period text NOT NULL,
  "entryCount" integer NOT NULL,
  "totalCents" integer NOT NULL,
  "lastSeq" integer NOT NULL,
  "lastHash" text NOT NULL,
  hash text NOT NULL,
  "createdAt" text NOT NULL,
  CONSTRAINT payment_journal_closures_period_unique UNIQUE ("companyId", "periodType", period)
);
