-- L157 (v2) — Résumé automatique des avis clients (page publique /r/<slug>).
--
-- Migration ADDITIVE et idempotente. À NE PAS exécuter automatiquement : à
-- appliquer à la main sur Neon (Preview d'abord, puis production).
--
-- Effet : crée la table review_summaries (au plus une ligne par entreprise) :
-- résumé, points récurrents, empreinte des avis résumés, nombre d'avis, masquage,
-- date de génération, et le compteur d'appels du jour (une régénération par jour
-- et par entreprise). Aucune table ni donnée existante n'est modifiée.
--
-- Sans cette table, la page publique fonctionne : la note et les avis sont
-- affichés, sans le résumé.

CREATE TABLE IF NOT EXISTS review_summaries (
  "companyId"   INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  summary       TEXT,
  points        JSONB NOT NULL DEFAULT '[]'::jsonb,
  fingerprint   TEXT,
  "reviewCount" INTEGER NOT NULL DEFAULT 0,
  hidden        BOOLEAN NOT NULL DEFAULT FALSE,
  "updatedAt"   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Date de la dernière génération du résumé (affichée « mis à jour le … »).
ALTER TABLE review_summaries ADD COLUMN IF NOT EXISTS "generatedAt" TIMESTAMPTZ;
-- Limite : au plus un appel de rédaction par jour et par entreprise.
ALTER TABLE review_summaries ADD COLUMN IF NOT EXISTS "attemptDay" TEXT;
ALTER TABLE review_summaries ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;
