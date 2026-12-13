-- L185 — Acompte : un choix clair (carte / virement-Wero / aucun) et suivi de sa réception.
-- Additif et idempotent : uniquement des colonnes nouvelles, rien n'est modifié ni supprimé.
-- Sans cette migration, le site fonctionne comme avant (colonnes lues à part, hors schema.ts).

ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "depositMode" text;
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "depositIban" text;
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "depositAccountHolder" text;
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "depositWero" text;
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "depositDelayHours" integer NOT NULL DEFAULT 48;

ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "depositStatus" text;
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "depositReceivedAt" timestamp;
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "depositDueAt" timestamp;
