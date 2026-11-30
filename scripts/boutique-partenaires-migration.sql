-- L111 — Boutique des detailers : offres de fournisseurs partenaires (phase 1).
-- Additive et idempotente : 3 tables NOUVELLES, aucune table existante modifiée.
-- Aucune donnée insérée (aucun partenaire, prix ni remise d'exemple).
-- À appliquer par Clément (branche Preview / dev d'abord, puis prod avec branche de sauvegarde Neon).
--   shop_partners : fournisseurs partenaires (désactivés, jamais supprimés).
--   shop_products : offres (montants en centimes, remise en points de base).
--   shop_clicks   : clics « Commander chez le partenaire » (produit, partenaire, entreprise, date ; rien sur la personne).

CREATE TABLE IF NOT EXISTS shop_partners (
  id serial PRIMARY KEY,
  name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS shop_products (
  id serial PRIMARY KEY,
  partner_id integer NOT NULL REFERENCES shop_partners(id),
  category text NOT NULL,
  name text NOT NULL,
  image_pathname text,
  public_price_cents integer,
  member_price_cents integer,
  discount_bps integer,
  promo_code text,
  url text NOT NULL,
  ends_on date,
  active boolean NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT shop_products_url_https CHECK (url LIKE 'https://%'),
  CONSTRAINT shop_products_public_price_positive CHECK (public_price_cents IS NULL OR public_price_cents > 0),
  CONSTRAINT shop_products_member_price_positive CHECK (member_price_cents IS NULL OR member_price_cents > 0),
  CONSTRAINT shop_products_discount_range CHECK (discount_bps IS NULL OR (discount_bps > 0 AND discount_bps < 10000)),
  CONSTRAINT shop_products_price_xor_discount CHECK (member_price_cents IS NULL OR discount_bps IS NULL),
  CONSTRAINT shop_products_has_advantage CHECK (
    member_price_cents IS NOT NULL OR discount_bps IS NOT NULL OR promo_code IS NOT NULL
  ),
  CONSTRAINT shop_products_member_below_public CHECK (
    member_price_cents IS NULL OR public_price_cents IS NULL OR member_price_cents < public_price_cents
  )
);

CREATE TABLE IF NOT EXISTS shop_clicks (
  id serial PRIMARY KEY,
  product_id integer NOT NULL REFERENCES shop_products(id),
  partner_id integer NOT NULL REFERENCES shop_partners(id),
  "companyId" integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shop_products_partner_idx ON shop_products (partner_id);
CREATE INDEX IF NOT EXISTS shop_clicks_product_idx ON shop_clicks (product_id, created_at);
CREATE INDEX IF NOT EXISTS shop_clicks_partner_idx ON shop_clicks (partner_id, created_at);
CREATE INDEX IF NOT EXISTS shop_clicks_company_idx ON shop_clicks ("companyId");
