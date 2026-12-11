# L78 — Référencement des sites des detailers + blog sur leur propre site

Risque : moyen (pages publiques de tous les tenants, une migration additive). Aucun paiement, aucun envoi.
Remplace la partie « blog » de L56 : si L56 n'est pas commencé, le retirer de la file au profit de ce lot.

## Décisions de Clément (24/11, déjà prises — ne pas les redemander)
1. Forfaits : blog et réglages « Référencement » ouverts à TOUS les plans, sans limite.
2. Domaine personnel : rien à faire dans ce lot (ni saisie, ni branchement Vercel). Aucun écran ne le propose.
3. `www.detailflow.fr/?tenant={slug}` et `/p/{slug}` : OUI, redirection 308 vers `https://{slug}.detailflow.fr` (même chemin).
4. Un ou deux temps : au choix du plan (choix technique) ; si deux temps, faire d'abord les adresses + réglages, puis le blog.

## Objectif (Clément)
Pouvoir dire aux detailers : « votre site sur DetailFlow est bien référencé sur Google ». Chaque detailer doit pouvoir
écrire des articles de blog **sur son propre site** (son sous-domaine DetailFlow), pour se faire trouver localement.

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
   - domaines perso : HORS PÉRIMÈTRE (décision de Clément du 24/11, « on verra par la suite »). Ne rien ajouter en base ;
     les sites sur mesure déjà branchés (Cleanyzer, Spirit, table fermée existante) gardent leur domaine et ne bougent pas ;
     aucun écran ni texte ne propose de brancher un domaine ;
   - chaque sous-domaine a son `robots.txt` et son `sitemap.xml` (uniquement ses pages) ; tests pour les trois cas.
   Jamais de contenu indexable servi sous deux adresses.
2. **Blog du detailer** (sur son site : son sous-domaine, ou le domaine déjà branché pour les sites sur mesure) : `/blog` (liste) et `/blog/[article]` rendus côté serveur ; article = titre,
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
Décision de Clément (24/11) : le blog et les réglages « Référencement » sont ouverts à TOUS les plans, sans limite d'articles.
Ne pas ajouter de restriction par plan (une évolution par formule viendra plus tard, dans un autre lot).

## Avant de coder
Aperçu `.lot-state/L78.apercu.html` : écran réglages « Référencement » (mobile), éditeur d'article (mobile), page blog publique.

## Vérification
- Tests : canonical/sitemap par domaine perso, redirections 308, article publié dans le sitemap, brouillon absent, isolation tenants.
- Migration additive et idempotente, non exécutée.
- Aucune mention d'IA ni de Claude dans ce qui est visible par les detailers ou leurs clients.

## Décision de Clément (25/11)
Toutes les questions sont tranchées, ne rien redemander :
1. Blog et réglages « Référencement » : TOUS les plans, sans limite (aucun droit par plan à ajouter).
2. Domaine personnel : rien dans ce lot — ni colonne `customDomain`, ni saisie, ni branchement. Les sites sur mesure déjà branchés ne bougent pas.
3. Redirections 308 de `www.detailflow.fr/?tenant=` et `/p/{slug}` vers `https://{slug}.detailflow.fr` : oui.
4. Découpage : deux temps dans ce même lot si besoin (d'abord adresses + réglages, puis blog), au choix du plan.

## Décision de Clément (26/11) — sous-domaines et blog existant
- Les sous-domaines `{slug}.detailflow.fr` sont servis par `middleware.ts` (réécriture vers le site du tenant) : la fiche fait foi,
  un commentaire de code contraire est simplement périmé (le corriger). Si un test montre qu'un sous-domaine ne répond pas, le faire
  fonctionner dans ce lot (middleware uniquement, aucun réglage DNS ou Vercel à faire).
- Le blog de L56 : s'il est déjà dans `main`, partir de lui ; sinon reprendre son code depuis la branche `lot/L56-*`
  (`git checkout lot/L56-… -- <fichiers du blog>`) et le compléter selon cette fiche. Ne pas recoder ce qui existe.
