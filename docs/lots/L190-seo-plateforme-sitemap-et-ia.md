# L190 — Référencement de la plateforme : sitemap complet, pages des detailers, fichiers pour les IA

Risque : faible (fichiers publics de référencement, aucune migration, aucun prix modifié, aucun droit de formule).
Accord de Clément : 15/12/2026 10 h 02 (« il faut faire le nécessaire pour les plateformes qui recommandent les logiciels et Google Search Console pour le sitemap »).

## Constat (vérifié le 15/12 sur detailflow.fr)
- `https://www.detailflow.fr/sitemap.xml` ne contient que 9 adresses : l'accueil et les pages d'UN seul pro, toutes au format
  `https://www.detailflow.fr/...?tenant=rozancleaningservice`. Les pages des autres pros, leurs articles de blog et leurs pages
  « detailing/[commune] » n'y sont pas.
- `https://www.detailflow.fr/marketing/sitemap.xml` liste 17 adresses (nouveautés, ticket, partenaires, formation et ses 13 étapes), déclaré
  dans robots.txt. Il manque les autres pages publiques indexables de la formation (`/formation/outils`, `/formation/outils/[id]`,
  `/formation/bibliotheque`, `/formation/parcours`) si elles sont indexables.
- Aucun `llms.txt` à la racine ; pas de données structurées « logiciel » (SoftwareApplication) sur l'accueil.

## À faire
1. **Sitemap index** : `https://www.detailflow.fr/sitemap.xml` devient (ou pointe vers) un index qui regroupe : vitrine, formation,
   pros (une entrée par pro public et indexable), blogs des pros. Garder robots.txt cohérent (une seule déclaration suffit si c'est un index).
2. **Pages des pros** : toutes les pages publiques indexables de chaque pro actif (accueil, prestations, pages communes, avis, cartes
   cadeaux, blog et articles publiés), avec l'adresse CANONIQUE réelle de la page (domaine vérifié / sous-domaine si actif, sinon la forme
   actuelle). Exclure : pros en noindex, inactifs, comptes de test, pages de réservation/paiement/confirmation, `cleanyzer-preview`, `capture`.
   Requête groupée filtrée par pro ; une erreur base de données → partie statique servie quand même (comportement actuel).
   `lastmod` = vraie date de mise à jour quand elle existe, sinon absent (jamais une fausse date).
3. **Formation** : ajouter les pages publiques indexables manquantes (outils, fiches outils, bibliothèque, parcours) si elles ne sont pas en noindex.
4. **`/llms.txt`** (texte brut, généré depuis `lib/brand.ts` et `lib/pricing/plans.ts`, rien en dur) : ce qu'est DetailFlow en 3 lignes
   (logiciel de réservation, facturation et assistant Flow pour les detailers, présent en France, Belgique et Suisse), pour qui (detailers
   indépendants, surtout ceux qui démarrent), les fonctionnalités réellement en ligne (lire le code, ne rien inventer), l'offre gratuite et
   l'offre payante avec le prix lu dans `plans.ts`, liens : accueil, formation gratuite, nouveautés, partenaires, contact.
5. **Données structurées de l'accueil** : `SoftwareApplication` (nom, catégorie BusinessApplication, système « Web », offres avec les prix
   de `plans.ts`, `url`) + `Organization` (nom, logo, `sameAs` Instagram @detailfl0w). Pas de note ni d'avis dans le balisage.
6. **Tests** : sitemap de la plateforme contient vitrine + formation + au moins un pro de test ; un pro en noindex n'y est pas ; aucune URL
   d'un autre hôte ; `llms.txt` contient le prix lu dans `plans.ts` ; un pro B n'apparaît jamais dans le sitemap du domaine d'un pro A.

## Pour les clients
Rien à annoncer.

## Hors code (Clément, après la fusion)
Google Search Console : propriété « domaine » detailflow.fr (vérification DNS chez Infomaniak), envoi de `https://www.detailflow.fr/sitemap.xml`.
Bing Webmaster Tools : import depuis la Search Console en un clic (Bing alimente aussi les réponses de ChatGPT et Copilot).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
