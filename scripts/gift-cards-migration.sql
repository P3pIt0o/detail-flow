-- ============================================================================
--  Migration ADDITIVE — L74 Cartes cadeaux (vendues par le pro, utilisées chez lui)
-- ============================================================================
--  NE PAS EXÉCUTER en production sans autorisation explicite (branche de
--  sauvegarde Neon d'abord, Preview en premier). Exécutée par Clément, jamais
--  par l'application ni par le lot.
--
--  100 % additive et idempotente : aucune table/colonne existante modifiée.
--
--  gift_card_settings    : réglages du pro (activation, montants fixes, libre).
--  gift_card_purchases   : un achat en ligne (session Stripe Connect du pro).
--  gift_cards            : la carte (code unique, solde, expiration, statut).
--                          `balanceCents` = solde DISPONIBLE (les montants
--                          réservés par un paiement en cours sont déjà déduits).
--  gift_card_redemptions : utilisation sur une réservation (held → consumed,
--                          ou held → released). Un seul actif par (carte,
--                          réservation) → pas de double décrément.
--
--  Rollback : DROP TABLE IF EXISTS gift_card_redemptions;
--             DROP TABLE IF EXISTS gift_cards;
--             DROP TABLE IF EXISTS gift_card_purchases;
--             DROP TABLE IF EXISTS gift_card_settings;
-- ============================================================================

CREATE TABLE IF NOT EXISTS gift_card_settings (
  "companyId"         integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  "enabled"           boolean NOT NULL DEFAULT false,
  "fixedAmountsCents" integer[] NOT NULL DEFAULT ARRAY[5000, 10000, 15000],
  "allowCustom"       boolean NOT NULL DEFAULT true,
  "createdAt"         timestamp NOT NULL DEFAULT now(),
  "updatedAt"         timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gift_card_purchases (
  id                    serial PRIMARY KEY,
  "companyId"           integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  "provider"            text NOT NULL DEFAULT 'stripe',
  "externalPaymentId"   text,
  "paymentIntentId"     text,
  "amountCents"         integer NOT NULL,
  "currency"            text NOT NULL DEFAULT 'EUR',
  "buyerName"           text NOT NULL,
  "buyerEmail"          text NOT NULL,
  "recipientName"       text NOT NULL,
  "recipientEmail"      text,
  "message"             text,
  -- pending | paid | cancelled | refunded
  "status"              text NOT NULL DEFAULT 'pending',
  "cardId"              integer,
  "emails"              jsonb,
  "createdAt"           timestamp NOT NULL DEFAULT now(),
  "paidAt"              timestamp,
  CONSTRAINT gift_card_purchases_amount_positive CHECK ("amountCents" > 0),
  CONSTRAINT gift_card_purchases_status_valid CHECK ("status" IN ('pending', 'paid', 'cancelled', 'refunded'))
);
CREATE UNIQUE INDEX IF NOT EXISTS gift_card_purchases_external_key
  ON gift_card_purchases ("provider", "externalPaymentId") WHERE "externalPaymentId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS gift_card_purchases_company_idx ON gift_card_purchases ("companyId");
CREATE INDEX IF NOT EXISTS gift_card_purchases_pi_idx
  ON gift_card_purchases ("companyId", "paymentIntentId") WHERE "paymentIntentId" IS NOT NULL;

CREATE TABLE IF NOT EXISTS gift_cards (
  id               serial PRIMARY KEY,
  "companyId"      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  "code"           text NOT NULL,
  "initialCents"   integer NOT NULL,
  "balanceCents"   integer NOT NULL,
  "currency"       text NOT NULL DEFAULT 'EUR',
  -- active | disabled
  "status"         text NOT NULL DEFAULT 'active',
  -- online | manual
  "source"         text NOT NULL DEFAULT 'online',
  "purchaseId"     integer REFERENCES gift_card_purchases(id) ON DELETE SET NULL,
  "buyerName"      text,
  "buyerEmail"     text,
  "recipientName"  text,
  "recipientEmail" text,
  "message"        text,
  "disabledReason" text,
  "createdAt"      timestamp NOT NULL DEFAULT now(),
  "expiresAt"      timestamp NOT NULL,
  "disabledAt"     timestamp,
  CONSTRAINT gift_cards_initial_positive CHECK ("initialCents" > 0),
  CONSTRAINT gift_cards_balance_bounds CHECK ("balanceCents" >= 0 AND "balanceCents" <= "initialCents"),
  CONSTRAINT gift_cards_status_valid CHECK ("status" IN ('active', 'disabled')),
  CONSTRAINT gift_cards_source_valid CHECK ("source" IN ('online', 'manual'))
);
CREATE UNIQUE INDEX IF NOT EXISTS gift_cards_company_code_key ON gift_cards ("companyId", "code");
CREATE UNIQUE INDEX IF NOT EXISTS gift_cards_purchase_key ON gift_cards ("purchaseId") WHERE "purchaseId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS gift_cards_company_idx ON gift_cards ("companyId", "createdAt");

CREATE TABLE IF NOT EXISTS gift_card_redemptions (
  id                  serial PRIMARY KEY,
  "companyId"         integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  "cardId"            integer NOT NULL REFERENCES gift_cards(id) ON DELETE CASCADE,
  "bookingId"         integer NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  "amountCents"       integer NOT NULL,
  -- held | consumed | released
  "status"            text NOT NULL DEFAULT 'held',
  "externalPaymentId" text,
  "createdAt"         timestamp NOT NULL DEFAULT now(),
  "updatedAt"         timestamp NOT NULL DEFAULT now(),
  CONSTRAINT gift_card_redemptions_amount_positive CHECK ("amountCents" > 0),
  CONSTRAINT gift_card_redemptions_status_valid CHECK ("status" IN ('held', 'consumed', 'released'))
);
CREATE UNIQUE INDEX IF NOT EXISTS gift_card_redemptions_active_key
  ON gift_card_redemptions ("cardId", "bookingId") WHERE "status" IN ('held', 'consumed');
CREATE INDEX IF NOT EXISTS gift_card_redemptions_company_idx ON gift_card_redemptions ("companyId", "bookingId");

-- Date du recrédit (réservation annulée ou remboursée en totalité) : une seule fois.
ALTER TABLE gift_card_redemptions ADD COLUMN IF NOT EXISTS "recreditedAt" timestamp;

-- gift_card_incidents : paiement encaissé sans que la carte ait pu être débitée
-- (à régulariser par le pro). Un seul incident par session de paiement.
-- Rollback : DROP TABLE IF EXISTS gift_card_incidents;
CREATE TABLE IF NOT EXISTS gift_card_incidents (
  id                  serial PRIMARY KEY,
  "companyId"         integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  "bookingId"         integer REFERENCES bookings(id) ON DELETE SET NULL,
  "cardId"            integer REFERENCES gift_cards(id) ON DELETE SET NULL,
  "externalPaymentId" text NOT NULL,
  -- not_debited | double_payment
  "kind"              text NOT NULL,
  "amountCents"       integer,
  "createdAt"         timestamp NOT NULL DEFAULT now(),
  "resolvedAt"        timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS gift_card_incidents_session_key
  ON gift_card_incidents ("companyId", "externalPaymentId");

-- Remboursements Stripe d'un achat, par identifiant de remboursement
-- ({"re_…": montant en centimes}) : chaque remboursement n'est compté qu'une fois.
ALTER TABLE gift_card_purchases ADD COLUMN IF NOT EXISTS "refunds" jsonb;
-- Montant remboursé au-delà du solde disponible (carte déjà dépensée ou montant
-- en cours de paiement) : retenu sur tout montant rendu ensuite à la carte.
ALTER TABLE gift_cards ADD COLUMN IF NOT EXISTS "refundDueCents" integer NOT NULL DEFAULT 0;
-- Renvoi de l'e-mail de la carte depuis l'admin (limité).
ALTER TABLE gift_cards ADD COLUMN IF NOT EXISTS "resendCount" integer NOT NULL DEFAULT 0;
ALTER TABLE gift_cards ADD COLUMN IF NOT EXISTS "lastResendAt" timestamp;
