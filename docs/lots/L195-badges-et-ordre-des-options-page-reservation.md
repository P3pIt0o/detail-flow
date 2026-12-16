# L195 — Badges « Mise en avant » et ordre des options sur la page de réservation

Risque : faible (affichage public + réordonnancement admin sur une colonne existante ; aucune migration, aucun prix).
Origine : Thimawash (16/12/2026, 12 h 03), avant de mettre son lien en ligne : « on ne voit plus le texte mis en avant »
et « classer les options comme les prestations ».

## Constat (vérifié le 16/12 sur detailflow.fr/r/thimawash et en base)
- Les badges sont bien enregistrés : services 169/170/171 de l'entreprise 131 ont `highlightLabel`
  (« Entrée de gamme », « *Le plus populaire », « Finition showroom »), colonnes présentes en prod.
- `getServices()` (lib/catalog-queries.ts) les renvoie via `attachServiceHighlights`, mais `buildLinkServiceCards`
  (lib/booking-link/view.ts) ne recopie pas `highlightKind` / `highlightLabel` dans `LinkServiceCard`, et
  `booking-link-home.tsx` / `booking-link-service.tsx` ne les affichent pas. Régression depuis L108/L157 (page /r/<slug>) :
  l'ancien parcours (`service-card.tsx`, `booking-v2/step-service.tsx`) les affichait.
- Options : `getOptions` (lib/booking/queries.ts) trie seulement par `options.sortOrder`, qui vaut 0 partout → ordre non
  déterministe, et l'écran Prestations n'a pas de flèches Monter/Descendre pour les options (il en a pour les prestations).

## À faire
1. `LinkServiceCard` : ajouter `highlightLabel: string | null` (et `highlightKind` si utile au style), rempli dans
   `buildLinkServiceCards`. Afficher le badge sur la carte de la liste (/r/<slug>) et dans l'en-tête du tunnel
   (`BookingLinkService`), avec le même rendu que l'ancien `service-card.tsx` (réutiliser son composant ou sa classe).
   Le libellé est affiché tel que saisi (ne pas retirer l'astérisque). Pas de badge si null/vide.
2. Options : tri `asc(sortOrder), asc(id)` partout où les options sont lues (page publique, tunnel, admin).
3. Écran Prestations, bloc Options : flèches Monter / Descendre comme pour les prestations (même composant, cibles ≥ 44 px),
   action serveur `reorderOptions(ids)` calquée sur `reorderServices` : `companyId` via `requireCompanyMember`, chaque id
   re-vérifié comme appartenant au tenant, écriture de `sortOrder` 1..n. Nouvelle option : `sortOrder` = max + 1.
4. Tests : badge présent dans `buildLinkServiceCards` ; tri des options stable ; `reorderOptions` du tenant B refusé sur
   les options du tenant A ; ids inconnus ignorés/refusés.

## Revue UI/UX (avant inscription)
Aperçu : lots/apercus/L195-badges-options.html. Exigences : badge lisible (contraste ≥ 4,5:1, texte ≥ 14 px),
pas de décalage de la carte quand il n'y a pas de badge ; flèches désactivées en haut/bas de liste, mais lisibles (contraste ≥ 4,5:1, fond grisé). UX aperçu : 8,0 → 8,9 (taille du badge et contraste des flèches corrigés ; le reste est dû à la planche à deux écrans).

## Après livraison
Vérifier sur detailflow.fr/r/thimawash (téléphone + ordinateur) que les 3 badges s'affichent, puis prévenir Thibaud
(texte à faire valider par Clément).

## Pour les clients
Rien à annoncer.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
