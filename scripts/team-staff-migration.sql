-- L94 — Agenda par collaborateur et rendez-vous simultanés (équipe, 2/3)
-- Additif et idempotent (IF NOT EXISTS). NE PAS exécuter automatiquement : à appliquer à la main
-- (Preview d'abord ; sauvegarde Neon créée juste avant en production), AVANT le déploiement du code.
-- Avant cette migration, le mode équipe est simplement désactivé (comportement historique).

CREATE TABLE IF NOT EXISTS team_staff (
  id SERIAL PRIMARY KEY,
  "companyId" INTEGER NOT NULL,
  "userId" TEXT,
  "displayName" TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  "sortOrder" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "team_staff_companyId_idx" ON team_staff ("companyId");
CREATE UNIQUE INDEX IF NOT EXISTS team_staff_user_unique ON team_staff ("companyId", "userId") WHERE "userId" IS NOT NULL;

CREATE TABLE IF NOT EXISTS team_staff_hours (
  id SERIAL PRIMARY KEY,
  "companyId" INTEGER NOT NULL,
  "staffId" INTEGER NOT NULL,
  "dayOfWeek" INTEGER NOT NULL,
  "isOpen" BOOLEAN NOT NULL DEFAULT TRUE,
  "openTime" TEXT NOT NULL,
  "closeTime" TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS team_staff_hours_day_unique ON team_staff_hours ("staffId", "dayOfWeek");

CREATE TABLE IF NOT EXISTS team_staff_time_off (
  id SERIAL PRIMARY KEY,
  "companyId" INTEGER NOT NULL,
  "staffId" INTEGER NOT NULL,
  "startDate" TEXT NOT NULL,
  "endDate" TEXT NOT NULL,
  "startTime" TEXT,
  "endTime" TEXT
);
CREATE INDEX IF NOT EXISTS team_staff_time_off_staff_idx ON team_staff_time_off ("staffId");

CREATE TABLE IF NOT EXISTS team_staff_services (
  id SERIAL PRIMARY KEY,
  "companyId" INTEGER NOT NULL,
  "staffId" INTEGER NOT NULL,
  "serviceId" INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS team_staff_services_unique ON team_staff_services ("staffId", "serviceId");

CREATE TABLE IF NOT EXISTS booking_staff (
  id SERIAL PRIMARY KEY,
  "companyId" INTEGER NOT NULL,
  "bookingId" INTEGER NOT NULL,
  "staffId" INTEGER NOT NULL,
  date TEXT NOT NULL,
  "startTime" TEXT NOT NULL,
  "endTime" TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS booking_staff_booking_unique ON booking_staff ("bookingId");
-- Filet anti-double réservation : lignes supprimées à l'annulation.
CREATE UNIQUE INDEX IF NOT EXISTS booking_staff_slot_unique ON booking_staff ("staffId", date, "startTime");
