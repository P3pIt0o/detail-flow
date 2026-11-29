-- ============================================================================
--  LOT L125 : Flow, l'assistant de l'espace pro (questionnaire, plan, aide)
--
--  Migration ADDITIVE et IDEMPOTENTE (IF NOT EXISTS) : aucun DROP, RENAME ni
--  changement de type. NON exécutée automatiquement : à appliquer à la main
--  (Preview d'abord, branche de sauvegarde Neon avant la prod).
--
--  À APPLIQUER AVANT LA FUSION : le CRM lit la nouvelle colonne `leads.kind`.
--  Sans elle, le nouveau code fait échouer la liste et la création des
--  prospects ainsi que l'export (« column kind does not exist »).
--  L'ancien code fonctionne avec la colonne, l'ordre est donc sans risque.
--  Sans la table `flow_profiles`, l'accueil reste identique (bloc Flow absent).
--
--  ORDRE DE DÉPLOIEMENT OBLIGATOIRE :
--    1. Appliquer ce fichier sur la base Preview, ouvrir Prospects et Accueil.
--    2. Créer une branche de sauvegarde Neon de la prod.
--    3. Appliquer ce fichier sur la prod (rejouable sans risque).
--    4. Seulement ensuite : fusionner la PR et déployer.
--
--  - flow_profiles : réponses au questionnaire, autorisations, suivi des actions
--                    (une ligne par entreprise)
--  - leads.kind    : 'particulier' (défaut, tous les prospects existants) | 'pro'
-- ============================================================================

CREATE TABLE IF NOT EXISTS "flow_profiles" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "stage" text NOT NULL DEFAULT 'starting',
  "blockers" text[] NOT NULL DEFAULT '{}'::text[],
  "channels" text[] NOT NULL DEFAULT '{}'::text[],
  "permissions" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "actions" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "helpEnabled" boolean NOT NULL DEFAULT true,
  "answeredAt" timestamp,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "flow_profiles_companyId_key"
  ON "flow_profiles" ("companyId");

ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'particulier';
