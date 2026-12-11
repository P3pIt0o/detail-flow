-- ============================================================================
-- L128 — Flow fait le point après les prestations
-- Migration ADDITIVE et idempotente (IF NOT EXISTS). NON exécutée automatiquement :
-- à appliquer à la main, Preview d'abord. Rien n'est supprimé ni renommé.
-- Sans cette migration : la passe cron Flow et l'encart ne font rien, sans erreur
-- (flowSchemaReady() renvoie false).
-- Noms neutres `flow_*` (réutilisables par un autre métier).
-- ============================================================================

-- 1) Réglages par tenant (désactivé par défaut) ------------------------------
CREATE TABLE IF NOT EXISTS flow_call_settings (
  id                serial PRIMARY KEY,
  "companyId"       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  enabled           boolean NOT NULL DEFAULT false,
  -- "daily" (un passage en fin de journée) | "each" (après chaque prestation)
  mode              text NOT NULL DEFAULT 'daily',
  -- heure locale du tenant, "HH:MM"
  call_time         text NOT NULL DEFAULT '18:30',
  -- l'encart de l'écran Aujourd'hui a reçu une réponse
  invite_answered   boolean NOT NULL DEFAULT false,
  -- questions retirées par le propriétaire (["feeling","review","next_booking"])
  retired_questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- réponses devenues automatiques après 3 réponses identiques ({"review":"yes"})
  auto_answers      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at        timestamp NOT NULL DEFAULT NOW(),
  updated_at        timestamp NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS flow_call_settings_companyId_idx
  ON flow_call_settings ("companyId");

-- 2) Passages (appel ou SMS) : un seul par tenant et par clé -----------------
-- run_key = "day:YYYY-MM-DD" (mode groupé) ou "visit:<bookingId>".
CREATE TABLE IF NOT EXISTS flow_call_runs (
  id           serial PRIMARY KEY,
  "companyId"  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  run_key      text NOT NULL,
  booking_ids  jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- calling | sms_sent | not_sent | answered | done | no_phone | no_answer
  status       text NOT NULL DEFAULT 'calling',
  attempts     integer NOT NULL DEFAULT 1,
  -- rappel unique 1 h plus tard (seulement avec un fournisseur vocal)
  retry_at     timestamp,
  created_at   timestamp NOT NULL DEFAULT NOW(),
  updated_at   timestamp NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS flow_call_runs_companyId_run_key_idx
  ON flow_call_runs ("companyId", run_key);
CREATE INDEX IF NOT EXISTS flow_call_runs_retry_idx
  ON flow_call_runs (retry_at) WHERE retry_at IS NOT NULL;

-- 3) Journal des réponses : une seule par (tenant, réservation, question) -----
CREATE TABLE IF NOT EXISTS flow_journal (
  id                serial PRIMARY KEY,
  "companyId"       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  "bookingId"       integer NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  -- feeling | review | next_booking | follow_up
  question          text NOT NULL,
  -- yes | no | skip | note
  answer            text NOT NULL,
  note              text,
  -- réponse appliquée automatiquement (après 3 réponses identiques)
  auto              boolean NOT NULL DEFAULT false,
  -- résultat de l'action (sent, already, opted_out…), sans donnée personnelle
  outcome           text,
  -- relance programmée (SMS au propriétaire) et date d'envoi
  follow_up_at      timestamp,
  follow_up_sent_at timestamp,
  created_at        timestamp NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS flow_journal_companyId_bookingId_question_idx
  ON flow_journal ("companyId", "bookingId", question);
CREATE INDEX IF NOT EXISTS flow_journal_companyId_question_idx
  ON flow_journal ("companyId", question, created_at);
CREATE INDEX IF NOT EXISTS flow_journal_follow_up_idx
  ON flow_journal (follow_up_at) WHERE follow_up_at IS NOT NULL AND follow_up_sent_at IS NULL;
