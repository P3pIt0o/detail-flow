-- L184 — prix modifiables des sites sur mesure (une ligne par entreprise et par ligne de prix).
-- Additif et idempotent. Sans ligne, le site affiche la valeur du code. À appliquer à la main (Preview d'abord).
CREATE TABLE IF NOT EXISTS custom_site_prices (
  "companyId"  integer   NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  "cle"        text      NOT NULL,
  "priceCents" integer,
  "priceKind"  text      NOT NULL DEFAULT 'exact',
  "note"       text      NOT NULL DEFAULT '',
  "updatedAt"  timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY ("companyId", "cle")
);
