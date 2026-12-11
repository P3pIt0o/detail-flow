-- ============================================================================
--  DetailFlow — LOT L123 : notifications sur le téléphone (appli installable)
--
--  Migration ADDITIVE et IDEMPOTENTE (IF NOT EXISTS) : aucun DROP, RENAME ni
--  changement de type. NON exécutée automatiquement : à appliquer à la main
--  (Preview d'abord, branche de sauvegarde Neon avant la prod).
--  Sans cette migration, l'application fonctionne : rien ne s'affiche comme
--  actif et aucune réservation ni aucun paiement n'est affecté.
--
--  - push_subscriptions : appareils abonnés (utilisateur + entreprise)
--  - push_deliveries    : événements déjà notifiés (envoi au plus une fois)
-- ============================================================================

CREATE TABLE IF NOT EXISTS "push_subscriptions" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "endpoint" text NOT NULL,
  "p256dh" text NOT NULL,
  "auth" text NOT NULL,
  "disabledTypes" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "push_subscriptions_companyId_endpoint_idx"
  ON "push_subscriptions" ("companyId", "endpoint");
CREATE INDEX IF NOT EXISTS "push_subscriptions_userId_idx"
  ON "push_subscriptions" ("userId");

CREATE TABLE IF NOT EXISTS "push_deliveries" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "eventKey" text NOT NULL,
  "createdAt" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "push_deliveries_companyId_eventKey_idx"
  ON "push_deliveries" ("companyId", "eventKey");
