-- ============================================================================
--  DetailFlow — LOT L92 : domaine personnalisé de la page professionnelle
--
--  Migration STRICTEMENT ADDITIVE et IDEMPOTENTE.
--    - une nouvelle table, aucun DROP, aucun RENAME, aucun changement de type ;
--    - IF NOT EXISTS partout : ré-exécutable sans effet de bord.
--
--  Une ligne par entreprise (un seul domaine). Un domaine n'affiche une
--  entreprise que si son état est ACTIVE (preuve TXT trouvée + DNS correct).
--  Plusieurs entreprises peuvent SAISIR la même adresse (en attente) : seul le
--  premier qui prouve la propriété l'active (index unique partiel sur ACTIVE).
--  Détachement (retrait ou fin du délai de 30 jours) : la ligne est conservée.
--
--  Sans cette table, l'application fonctionne comme avant (interrupteur
--  CUSTOM_DOMAINS_ENABLED coupé, ou résolution qui renvoie « aucun tenant »).
--
--  À appliquer MANUELLEMENT après revue (Preview d'abord).
-- ============================================================================

CREATE TABLE IF NOT EXISTS "company_domains" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  -- Sous-domaine en minuscules, ex. reservation.monentreprise.fr
  "domain" text NOT NULL,
  -- PENDING | ACTIVE | DETACHED
  "status" text NOT NULL DEFAULT 'PENDING',
  -- Code propre à l'entreprise, à publier en TXT sur _detailflow.<domaine>
  "verification_token" text NOT NULL,
  -- Ajout au projet Vercel (seulement après la preuve TXT)
  "vercel_added_at" timestamp,
  "verified_at" timestamp,
  "last_checked_at" timestamp,
  -- Dernier résultat de vérification : txt_missing | dns_not_ready | taken | vercel_error
  "last_check_error" text,
  -- Perte du droit « custom_domain » : le domaine reste servi 30 jours
  "entitlement_lost_at" timestamp,
  "detached_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "company_domains_status_check" CHECK ("status" IN ('PENDING', 'ACTIVE', 'DETACHED'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "company_domains_company_idx"
  ON "company_domains" ("companyId");

CREATE UNIQUE INDEX IF NOT EXISTS "company_domains_active_domain_idx"
  ON "company_domains" ("domain") WHERE "status" = 'ACTIVE';

CREATE INDEX IF NOT EXISTS "company_domains_status_idx"
  ON "company_domains" ("status");
