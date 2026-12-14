# L171 — Boutique : récupérer les photos des articles depuis le site du partenaire

Risque : moyen (requêtes sortantes côté serveur, écriture Vercel Blob).
Contexte (11/12/2026) : Claude a ajouté en production, avec l'accord de Clément, le partenaire Algopure et ses 25 articles (code DETAILFLOW20), **sans
photo** (catalogue : `docs/lots/L171-medias/catalogue-algopure.json`). Clément a demandé qu'un agent s'occupe des photos plutôt que de les déposer une par une.

## À faire
- Super-admin › Boutique : bouton **« Récupérer les photos manquantes »** par partenaire. Pour chaque article actif sans photo : le serveur lit la page
  du lien de l'article (`url`), prend l'image `og:image` (ou la première image produit de la page), la télécharge, la convertit en WebP (taille et format
  des photos actuelles, max `SHOP_IMAGE_MAX_BYTES`), la dépose dans Vercel Blob sous `shop/products/` et renseigne `image_pathname`.
- Sécurité : `requireSuperAdmin` ; seulement des adresses `https` ; l'image doit venir du **même domaine** que le lien de l'article (pas de redirection
  vers un autre domaine, pas d'adresse IP privée ni locale) ; délai court par requête ; types acceptés JPEG/PNG/WebP ; aucun article déjà illustré
  n'est modifié ; résultat affiché en une phrase (« 22 photos ajoutées, 3 introuvables : ajoutez-les à la main »).
- Aucune migration.

## Décisions (par délégation)
- Sur mobile, les boutons d'un partenaire passent à la ligne (le tableau perd sa largeur minimale de 480 px).
- Même domaine = même hôte, `www.` ignoré ; sous-domaine/CDN refusé.
- Sans `og:image` : seulement `<img class="…wp-post-image…">` ou `itemprop="image"`.
- WebP ≤ 1600 px, qualité 80 ; page ≤ 2 Mo, image source ≤ 10 Mo, 5 s par requête ; sortie ≤ `SHOP_IMAGE_MAX_BYTES`.
- 40 s de traitement par clic (4 articles en parallèle), le reste au clic suivant.
- Bouton visible seulement s'il reste des articles actifs sans photo.

## Tests exigés
Extraction `og:image` (présente, absente, relative), refus d'un autre domaine / IP privée / http, article déjà illustré ignoré, accès super-admin seul.

## Pour les clients
- Les articles des marques partenaires de la boutique ont maintenant leur photo.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
