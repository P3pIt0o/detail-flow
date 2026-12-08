-- ============================================================================
--  L107 — Factures conformes : forme juridique figée sur la facture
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
