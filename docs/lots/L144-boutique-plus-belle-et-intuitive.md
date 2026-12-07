# L144 — Boutique : plus belle et plus intuitive pour le pro

Fait par Johnny (ouvrier 3, compte de Cindy), après L143. Risque : faible (interface seulement : aucune migration, aucun paiement, aucun prix inventé).
Dépend de : L111 (boutique) fusionné dans main.
Demande de Clément (01/12, 22 h 44, capture de la boutique sur téléphone) : « Il faut améliorer les visuels de la boutique. Plus beau, plus intuitif pour le pro. »
Aperçu validé à reprendre tel quel : `lots/L144-medias/apercu.html` (copier dans `.lot-state/L144.apercu.html`, approuvé automatiquement).
Modèle : sonnet (plus aucun opus).

## Problèmes vus sur la capture
- Une seule carte géante par écran : le pro ne voit qu'un produit à la fois.
- Photo coupée (`object-cover` sur 160 px de haut) : le flacon est tronqué en haut et en bas.
- Badge « Offre partenaire » inutile (tout est une offre partenaire), titre de rubrique en majuscules grises.
- L'économie n'est pas mise en avant ; le bouton ne dit pas chez qui on commande.

## Décisions (déjà tranchées)
### 1. Liste
- Grille de **2 produits par ligne** sur téléphone (3 sur tablette, 4 sur ordinateur) : `grid-template-columns: repeat(2, minmax(0, 1fr))`.
- Vignette : photo **carrée, produit entier** (`object-contain`, fond clair neutre fixe, même en thème sombre), coins arrondis ; dessous : fournisseur (petit, gris), nom (2 lignes max), prix DetailFlow en gras + prix public barré.
- Pastille en haut à gauche de la photo :
  - prix DetailFlow + prix public → « −N % » avec N = arrondi **vers le bas** de (public − DetailFlow) × 100 / public, calcul en entiers ; pas de pastille si N < 1 ;
  - remise saisie (`discountBps`) → `formatDiscount` existant ;
  - code seul → « Code promo ».
- Plus de badge « Offre partenaire ». Rubriques en casse normale.
- En haut : titre « Boutique » + une phrase : « Prix négociés pour les pros {nom de la marque}. Vous commandez directement chez le fournisseur. » (nom via `lib/brand.ts`, texte dans `lib/shop/types.ts`).
- Rubriques en pastilles défilantes, collées en haut au défilement : « Tout » + les rubriques non vides ; un toucher **filtre la grille sur place** (état local, retour immédiat), plus d'ancres. Masquées s'il n'y a qu'une rubrique.
- Barre de recherche (nom ou fournisseur) seulement au-delà de 12 offres visibles.

### 2. Fiche produit (un toucher sur une vignette)
- Feuille qui monte du bas sur téléphone (fenêtre centrée sur ordinateur), fermeture par glissement, toucher hors de la feuille ou Échap.
- Contenu : grande photo entière, fournisseur, nom, prix DetailFlow en grand + prix public barré, « Vous économisez X € » (= public − DetailFlow, en centimes, `formatPrice`) ; lignes à filets : rubrique, fournisseur, « Offre valable jusqu'au … » seulement si `endsOn`.
- Bouton principal en bas : **« Commander chez {fournisseur} »** → même route de comptage `/admin/boutique/commander/[id]` (nouvel onglet, jamais préchargée). Petite ligne dessous : « Commande, paiement et livraison chez {fournisseur}. »
- Offre avec code : ligne « Votre code » + bouton « Copier » ; le bouton principal devient « Copier le code et commander » (copie puis ouvre le lien). Si la copie échoue : le code reste affiché, sélectionné, et le lien s'ouvre quand même.
- Vignette et fiche accessibles au clavier ; cibles ≥ 44 px, texte ≥ 14 px, contraste ≥ 4,5:1.

### 3. Super-admin (petit plus)
- Sous le champ photo du formulaire produit : « Photo du produit entier, de préférence sur fond blanc. »

### Règles communes
- Page toujours rendue côté serveur, une seule lecture (`listVisibleOffers`) ; seuls la grille filtrable et la feuille sont des composants client.
- Aucun prix n'est calculé à partir d'une remise ; la pastille et l'économie se calculent à partir des deux prix saisis, en centimes entiers.
- Catalogue plateforme (aucune colonne tenant) : aucun changement d'accès ; `requireCompanyMember()` reste en tête de page ; `shop_clicks.companyId` toujours depuis la session.
- Aucun emoji, aucun anglicisme, vouvoiement, aucune mention d'IA.

## Tests
- Pourcentage : 995 → 895 = « −10 % » ; 1000 → 999 = pas de pastille ; 300 → 200 = « −33 % » ; remise 1250 bps = « −12,5 % » ; code seul = « Code promo ».
- Économie : 995 − 895 = « 1,00 € » ; prix public absent = pas de ligne.
- Filtre : « Tout » montre tout ; une rubrique ne montre qu'elle ; une seule rubrique = pas de pastilles.
- Recherche absente à 12 offres, présente à 13.
- Le bouton pointe toujours vers la route de comptage, jamais vers l'adresse du fournisseur en direct.
