-- =============================================================================
-- L110 — Le coach du detailer : le conseil du jour
-- -----------------------------------------------------------------------------
-- Migration ADDITIVE et IDEMPOTENTE (rejouable sans effet). Aucun DROP, aucun
-- RENAME, aucun changement de type, aucune donnée existante modifiée.
-- À appliquer À LA MAIN, sur Preview d'abord, puis en production après une
-- branche de sauvegarde Neon.
--
--   coach_preferences : réglages du conseil du jour, par personne ET par
--                       entreprise (activé, niveau, canal du matin, heure,
--                       thèmes coupés). Aucune ligne = valeurs par défaut
--                       (carte affichée, aucun envoi).
--   coach_history     : un conseil par personne, par entreprise et par jour
--                       (anti-doublon), sa réponse (« Utile », « Pas pour moi »,
--                       « Plus tard ») et son envoi éventuel (une seule fois).
--
-- Sans cette migration, la carte, l'onglet et les envois restent masqués.
-- =============================================================================

CREATE TABLE IF NOT EXISTS "coach_preferences" (
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "enabled" boolean NOT NULL DEFAULT true,
  "level" text,
  "channel" text,
  "send_hour" integer NOT NULL DEFAULT 8,
  "disabled_themes" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "coach_preferences_pkey" PRIMARY KEY ("companyId", "userId"),
  CONSTRAINT "coach_preferences_level_check" CHECK ("level" IS NULL OR "level" IN ('debutant', 'confirme')),
  CONSTRAINT "coach_preferences_channel_check" CHECK ("channel" IS NULL OR "channel" IN ('push_or_email', 'email', 'none')),
  CONSTRAINT "coach_preferences_hour_check" CHECK ("send_hour" IN (7, 8, 9, 12, 18))
);

CREATE TABLE IF NOT EXISTS "coach_history" (
  "id" serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "day" date NOT NULL,
  "tip_id" text NOT NULL,
  "theme" text NOT NULL,
  "reason" text NOT NULL,
  "feedback" text,
  "feedback_at" timestamp,
  "sent_at" timestamp,
  "sent_channel" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "coach_history_feedback_check" CHECK ("feedback" IS NULL OR "feedback" IN ('utile', 'pas_pour_moi', 'plus_tard'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "coach_history_company_user_day_idx"
  ON "coach_history" ("companyId", "userId", "day");
CREATE INDEX IF NOT EXISTS "coach_history_company_user_idx"
  ON "coach_history" ("companyId", "userId");
