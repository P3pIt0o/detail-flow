-- ============================================================================
-- L93 — Comptes collaborateurs : invitations par e-mail
-- Migration ADDITIVE et idempotente. NON exécutée automatiquement :
-- à appliquer à la main sur Neon (Preview d'abord, puis Production).
-- Tant qu'elle n'est pas appliquée, l'écran « Équipe » signale l'indisponibilité.
-- Rien n'est supprimé, renommé ni modifié.
-- ============================================================================

CREATE TABLE IF NOT EXISTS team_invitations (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES companies("id") ON DELETE CASCADE,
  "email" text NOT NULL,
  "role" text NOT NULL DEFAULT 'EMPLOYEE',
  "tokenHash" text NOT NULL,
  "invitedBy" text REFERENCES "user"("id") ON DELETE SET NULL,
  "expiresAt" timestamp NOT NULL,
  "usedAt" timestamp,
  "createdAt" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "team_invitations_tokenHash_key" ON team_invitations ("tokenHash");
CREATE INDEX IF NOT EXISTS "team_invitations_companyId_idx" ON team_invitations ("companyId");
