# L78 — Référencement des sites des detailers + blog sur leur propre site

Risque : moyen (pages publiques de tous les tenants, une migration additive). Aucun paiement, aucun envoi.
Remplace la partie « blog » de L56 : si L56 n'est pas commencé, le retirer de la file au profit de ce lot.

## Objectif (Clément)
Pouvoir dire aux detailers : « votre site sur DetailFlow est bien référencé sur Google ». Chaque detailer doit pouvoir
écrire des articles de blog **sur son propre site** (sous-domaine DetailFlow ou domaine perso), pour se faire trouver localement.

## Déjà en place (ne pas refaire)
- `app/sitemap.ts` + `lib/seo/host-sitemap.ts` : sitemap par hôte (domaine perso → pages de ce seul tenant).
- `app/robots.ts` par hôte, `lib/seo/tenant-metadata.ts` (canonical par tenant), JSON-LD LocalBusiness dans `app/(site)/layout.tsx`.
- Sous-domaine `{slug}.detailflow.fr`, redirection 308 vers le domaine perso via une **table fermée** (`middleware.ts`, Cleanyzer seulement).

## Constat (24/11) : le point faible
La plupart des detailers débutent SANS nom de domaine. Aujourd'hui leur page est servie sous `{slug}.detailflow.fr`
mais leur adresse officielle (canonical, sitemap) est `www.detailflow.fr/?tenant={slug}` (`lib/seo/tenant-url.ts`) :
Google voit une page de detailflow.fr avec un paramètre, pas le site du detailer. C'est ce qu'il faut corriger en premier.

## À faire
1. **Une seule adresse par detailer, propre** :
   - sans domaine perso → adresse officielle = `https://{slug}.detailflow.fr/…` (canonical, Open Graph, sitemap, liens internes) ;
   - `www.detailflow.fr/?tenant={slug}…` et `/p/{slug}/…` redirigent en 308 vers le sous-domaine (même chemin) ;
   - avec domaine perso (optionnel, colonne additive sur `companies`, ex. `customDomain`, validée et unique, remplace la
     table fermée de `middleware.ts` / `tenant-shared.ts` en gardant Cleanyzer et Spirit) → tout bascule sur ce domaine,
     le sous-domaine redirige en 308 vers lui ;
   - chaque sous-domaine a son `robots.txt` et son `sitemap.xml` (uniquement ses pages) ; tests pour les trois cas.
   Jamais de contenu indexable servi sous deux adresses.
2. **Blog du detailer** (sur son site : sous-domaine ou domaine perso) : `/blog` (liste) et `/blog/[article]` rendus côté serveur ; article = titre,
   adresse courte modifiable, résumé, photo de couverture (Vercel Blob, texte alternatif obligatoire), contenu, ville(s), prestation liée,
   date. Brouillon / publié. Données structurées `BlogPosting` + fil d'Ariane. Articles publiés ajoutés au sitemap de l'hôte.
   Chaque article finit par un bouton « Réserver » vers la prestation liée.
3. **Réglages « Référencement »** dans « Plus » (pas de nouvelle entrée de menu principal) :
   - titre et description Google de l'accueil, préremplis (« Detailing à {ville} — {entreprise} ») ;
   - code de validation Google Search Console (balise `google-site-verification` ajoutée à l'accueil de ce seul tenant) ;
   - lien de sa fiche d'établissement Google (ajouté au JSON-LD `sameAs`) ;
   - aperçu du résultat Google (titre bleu, adresse, description) avec compteur de caractères.
4. **Pages locales** : vérifier que chaque page `[localSlug]` a un titre, une description et un H1 uniques (ville + prestation),
   et qu'aucune page vide ou dupliquée n'est indexable (noindex sinon).
5. **Qualité technique** : images en `next/image` avec tailles, `alt` partout, une seule balise H1 par page,
   Open Graph (image de partage) par tenant et par article.
6. **Detailers qui gardent leur propre site + le widget** : le widget ne doit pas ralentir leur page (chargement différé de
   l'iframe, hauteur réservée pour éviter les sauts) ; les pages du widget restent `noindex` (déjà le cas pour `/book/[slug]`).
   Dans « Plus → Référencement », un bloc « Vous avez déjà votre site ? » fournit un code à copier contenant la fiche
   entreprise lisible par Google (JSON-LD LocalBusiness généré depuis leurs données : nom, adresse, téléphone, horaires,
   zone, prestations, note des avis) à coller sur leur propre site.
7. Isolation : le blog et les réglages d'un tenant ne sont ni visibles ni modifiables par un autre (tests tenant A / tenant B),
   article d'un tenant introuvable sous le domaine d'un autre (404).

## Droits par plan
Ne rien inventer : si le blog doit être réservé à certains plans, **poser la question à Clément** avant de coder
(par défaut proposé : ouvert à tous les plans avec site).

## Avant de coder
Aperçu `.lot-state/L78.apercu.html` : écran réglages « Référencement » (mobile), éditeur d'article (mobile), page blog publique.

## Vérification
- Tests : canonical/sitemap par domaine perso, redirections 308, article publié dans le sitemap, brouillon absent, isolation tenants.
- Migration additive et idempotente, non exécutée.
- Aucune mention d'IA ni de Claude dans ce qui est visible par les detailers ou leurs clients.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
