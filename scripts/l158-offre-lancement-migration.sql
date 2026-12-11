-- ============================================================================
--  LOT L158 : fenêtre « offre de lancement » (mémorisation de la fermeture)
--
--  Migration ADDITIVE et IDEMPOTENTE (IF NOT EXISTS) : aucun DROP, RENAME ni
--  changement de type. NON exécutée automatiquement : à appliquer à la main
--  (Preview d'abord, branche de sauvegarde Neon avant la prod).
--
--  Sans cette migration : la fenêtre n'est jamais affichée (aucune erreur).
--
--  ORDRE DE DÉPLOIEMENT RECOMMANDÉ :
--    1. Appliquer ce fichier sur la base Preview.
--    2. Créer une branche de sauvegarde Neon de la prod.
--    3. Appliquer ce fichier sur la prod (rejouable sans risque).
--    4. Seulement ensuite : fusionner la PR et déployer.
--
--  - launch_offer_dismissals : une ligne par (entreprise, utilisateur) ayant
--    fermé la fenêtre.
-- ============================================================================

CREATE TABLE IF NOT EXISTS "launch_offer_dismissals" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "dismissedAt" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "launch_offer_dismissals_company_user_idx"
  ON "launch_offer_dismissals" ("companyId", "userId");
