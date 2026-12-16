-- L175 — Centre de formation DetailFlow : progression, cases cochées, réponses.
-- Additive et idempotente. NE SUPPRIME, NE RENOMME, NE MODIFIE aucune table existante.
-- À appliquer à la main, Preview d'abord (jamais exécutée par l'assistant).
-- Chaque ligne appartient à un utilisateur ("user"."id") ; suppression du compte = suppression des lignes.

CREATE TABLE IF NOT EXISTS formation_progress (
  id serial PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "stepKey" text NOT NULL,
  "doneAt" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS formation_progress_user_step_key ON formation_progress ("userId", "stepKey");

CREATE TABLE IF NOT EXISTS formation_checks (
  id serial PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "stepKey" text NOT NULL,
  "itemKey" text NOT NULL,
  "checkedAt" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS formation_checks_user_step_item_key ON formation_checks ("userId", "stepKey", "itemKey");

CREATE TABLE IF NOT EXISTS formation_answers (
  id serial PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "key" text NOT NULL,
  "value" jsonb NOT NULL,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS formation_answers_user_key_key ON formation_answers ("userId", "key");

-- Reprise par Flow : trace de l'import confirmé (une seule fois par utilisateur et entreprise).
CREATE TABLE IF NOT EXISTS formation_imports (
  id serial PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "companyId" integer NOT NULL REFERENCES companies("id") ON DELETE CASCADE,
  "importedAt" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS formation_imports_user_company_key ON formation_imports ("userId", "companyId");

-- Anti-abus des liens de connexion : empreintes seulement (ni adresse ni IP en clair), purgées après un jour.
CREATE TABLE IF NOT EXISTS formation_link_requests (
  id serial PRIMARY KEY,
  "keyHash" text NOT NULL,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS formation_link_requests_key_idx ON formation_link_requests ("keyHash", "createdAt");
