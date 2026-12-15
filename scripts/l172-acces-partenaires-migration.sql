-- L172 — Espace partenaire : quels comptes consultent quelle marque de la boutique.
-- Additive et idempotente : 1 table NOUVELLE, aucune table existante modifiée, aucune donnée insérée.
-- Nécessite la migration boutique-partenaires (L111). À appliquer à la main (Preview d'abord, puis prod).
--   shop_partner_access : un compte = une seule marque (user_id unique) ; retirer l'accès = supprimer la ligne.

CREATE TABLE IF NOT EXISTS shop_partner_access (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  partner_id integer NOT NULL REFERENCES shop_partners(id),
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shop_partner_access_partner_idx ON shop_partner_access (partner_id);
