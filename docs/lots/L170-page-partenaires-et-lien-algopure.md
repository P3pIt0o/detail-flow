# L170 — Page publique « Partenaires » et lien vers Algopure

Risque : faible (contenu public, aucune donnée, aucun paiement).
Demande de Clément (11/12/2026) : « il faut aussi leur faire un backlink sur notre site DetailFlow, qu'ils voient qu'on a fait le nécessaire ».
Annonce du partenariat sur Instagram le **13/12** : le lien doit être en ligne avant.

## À faire
- Nouvelle page publique **`detailflow.fr/partenaires`** (site marketing DetailFlow, rendu serveur, indexable) : titre « Nos partenaires », une phrase
  d'introduction (« Les marques que nous recommandons aux detailers qui utilisent DetailFlow. »), puis une fiche par partenaire.
- Fiche Algopure :
  - logo : `docs/lots/L170-medias/algopure-logo.png` (fourni par Algopure dans leurs vidéos ; le recadrer proprement, fond blanc, `alt="Algopure"`) ;
  - texte (factuel, tiré de leur site, rien d'inventé) : « Algopure fabrique des produits d'entretien et de cosmétique automobile, à Aussillon (Tarn).
    Leur Pack Découverte Intérieur réunit le nettoyant multi-surfaces MS-I, le rénovateur plastiques RP-I, des pinceaux de detailing, des microfibres
    Laser Polish et un parfum d'ambiance. » ;
  - lien principal **« Découvrir Algopure »** vers `https://algopure.fr/` et lien secondaire « Le Pack Découverte » vers
    `https://algopure.fr/produits/pack-decouverte-interieur-nettoyage-de-lhabitacle/` ;
  - **liens suivis** (pas de `rel="nofollow"` ni `sponsored`, c'est un partenariat éditorial voulu par Clément) ; `target="_blank" rel="noopener"`.
- Lien **« Partenaires »** dans le pied de page du site marketing DetailFlow (toutes les pages), et la page ajoutée au `sitemap.ts`.
- Si la page du concours de Noël existe déjà sur detailflow.fr au moment du lot : le nom « Algopure » dans la description du lot (Pack Découverte)
  devient un lien vers `https://algopure.fr/`.
- Données des partenaires dans un fichier de configuration unique (`config/partners.ts`), pour en ajouter d'autres sans code ; marque via `lib/brand.ts`,
  aucune chaîne « DetailFlow » en dur hors de ce fichier.
- Balises : `<title>` « Partenaires — DetailFlow », meta description, Open Graph.
- Aucun emoji, aucune mention d'IA.

## Tests exigés
La page répond sans connexion, contient le lien vers `https://algopure.fr/` sans `nofollow`, figure dans le sitemap ; le pied de page contient le lien.

## Pour les clients
- Nouvelle page « Partenaires » : les marques de produits que DetailFlow recommande, à commencer par Algopure.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
