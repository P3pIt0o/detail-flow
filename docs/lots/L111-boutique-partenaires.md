# L111 — Boutique des detailers : produits à prix préférentiels (phase 1)

Risque : critique (argent, partenaires). Demande de Clément (27/11) : « une boutique en ligne pour que les detailers achètent des produits, comme une
marketplace, à prix préférentiel ».

## Phase 1 (ce lot) : vitrine de partenaires, sans stock ni encaissement par DetailFlow
- Écran « Boutique » dans « Plus » : produits et offres de **fournisseurs partenaires**, rangés par tâche (lavage, intérieur, polissage, céramique,
  matériel…), avec le prix préférentiel ou le code de réduction du partenaire et un bouton « Commander chez le partenaire » (lien suivi).
- Catalogue géré par Clément dans le super-admin (partenaire, produit, photo, prix public, prix ou remise DetailFlow, lien, code, date de fin) ; **aucun
  partenaire, prix ni remise inventé** : tant que Clément n'a rien saisi, l'écran n'apparaît pas.
- Lien avec le coach (L110) : un conseil « produit » peut proposer l'offre partenaire correspondante, signalée comme « Offre partenaire ».
- Statistiques pour Clément : clics par partenaire et par produit (pour négocier).

## Phase 2 (hors lot, décisions de Clément) : vraie place de marché (paiement dans DetailFlow, vendeurs payés via Stripe Connect, commission, livraison,
retours, obligations d'un opérateur de place de marché) — à cadrer quand des partenaires sont signés.
Migration additive, exécutée par Clément. Tests : écran masqué sans catalogue, lien suivi, offre expirée masquée.
Aperçu : la boutique (téléphone) + l'écran super-admin.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
