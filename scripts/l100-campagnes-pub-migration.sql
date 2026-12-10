-- L100 — Campagnes pub (phase 1, sans connexion à Meta).
--
-- Migration ADDITIVE et IDEMPOTENTE : 3 nouvelles tables, aucune colonne ajoutée
-- aux tables existantes, aucune suppression ni modification de type.
-- Toutes les lignes sont rattachées au tenant (companyId) avec suppression en
-- cascade. À exécuter à la main par Clément : branche de dev Neon d'abord, puis
-- prod (branche de sauvegarde créée juste avant), de préférence avant le déploiement.
-- Sans cette migration : la page « Campagnes pub » affiche un état d'attente et
-- les réservations continuent de fonctionner (attribution ignorée).

CREATE TABLE IF NOT EXISTS ad_campaigns (
  id serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  code text NOT NULL,
  "serviceId" integer,
  "serviceName" text NOT NULL,
  "fromPriceCents" integer NOT NULL,
  "zoneMode" text NOT NULL,
  "radiusKm" integer,
  "zoneCenter" text,
  communes text,
  "photoUrls" jsonb NOT NULL,
  "adText" text NOT NULL,
  "marginCents" integer NOT NULL,
  "launchedAt" timestamp,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ad_campaigns_code_idx ON ad_campaigns (code);
CREATE INDEX IF NOT EXISTS "ad_campaigns_companyId_idx" ON ad_campaigns ("companyId");

-- Une ligne par jour local : clics du jour ; budget de la semaine sur le 1er jour.
CREATE TABLE IF NOT EXISTS ad_campaign_stats (
  id serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  "campaignId" integer NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE,
  day text NOT NULL,
  clicks integer NOT NULL DEFAULT 0,
  "weekSpendCents" integer,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ad_campaign_stats_campaign_day_idx ON ad_campaign_stats ("campaignId", day);
CREATE INDEX IF NOT EXISTS "ad_campaign_stats_companyId_idx" ON ad_campaign_stats ("companyId");

-- Réservations arrivées par le lien suivi (une seule campagne par réservation).
CREATE TABLE IF NOT EXISTS ad_campaign_bookings (
  id serial PRIMARY KEY,
  "companyId" integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  "campaignId" integer NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE,
  "bookingId" integer NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "ad_campaign_bookings_bookingId_idx" ON ad_campaign_bookings ("bookingId");
CREATE INDEX IF NOT EXISTS "ad_campaign_bookings_campaignId_idx" ON ad_campaign_bookings ("campaignId");
