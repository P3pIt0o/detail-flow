# L67 — Cleanyzer : titres et aperçus de partage au nom de Cleanyzer

Risque : FAIBLE (métadonnées seulement, sans migration, sans paiement, sans envoi). Branche partie de `main`. Aperçu OBLIGATOIRE avant approbation, car le titre et l'aperçu de partage changent. Aucune mention de Claude/IA.

## Constat
- La page d'accueil Cleanyzer a déjà ses propres balises (`CLZ_HOME_META`, `buildTenantMetadata`). Mais `app/layout.tsx` fournit encore « DetailFlow » comme valeur par défaut : titre, description, `siteName`, image de partage OG/Twitter, `appleWebApp.title` et `generator`.
- Plusieurs pages du site tenant déclarent un `export const metadata` statique, sans `buildTenantMetadata` : `reservation`, `reservation/confirmation`, `reservation/paiement/...`, `prestations`, `formules`, `demande`, `cgv`, `conditions`. Sur cleanyzer.fr, elles risquent d'afficher « DetailFlow » dans l'onglet et dans l'aperçu de partage.
- Cela correspond à l'élément 3 du backlog (« les balises meta affichent DetailFlow au lieu de Cleanyzer »). Leçon du 19/11 : un lot SEO se vérifie domaine par domaine (Spirit, Cleanyzer, detailflow.fr).

## Décisions
- [x] D'abord, relever dans un tableau court quelles pages affichent « DetailFlow » sur l'hôte Cleanyzer. Ne corriger que celles-ci.
- [x] Passer ces pages en `generateMetadata` avec `buildTenantMetadata` (déjà utilisé ailleurs), en gardant `robots: noindex` là où il existe déjà (confirmation, paiement, demande).
- [x] Pour le titre, la description et le nom du site, reprendre les textes Cleanyzer existants (`CLZ_HOME_META`). Ne rien inventer comme texte commercial. Si un texte manque, utiliser « <Nom de l'entreprise> — Réservation » à partir de `tenant.name`.
- [x] Image de partage : celle du tenant si elle existe, sinon celle de la page d'accueil Cleanyzer. Jamais le visuel DetailFlow sur un site tenant.
- [x] Ne rien changer pour detailflow.fr (vitrine SaaS) ni pour Spirit ACS (leurs balises restent identiques).
- [x] Aucun accès base nouveau hors `getCurrentTenant()` (déjà utilisé). Aucune écriture.
- [x] Maximum 8 fichiers : les pages concernées, éventuellement `lib/seo/tenant-seo.server.ts`, et un fichier de tests.

## Critères d'acceptation
- [ ] C1 Sur l'hôte Cleanyzer, `reservation`, `prestations`, `formules` (si accessible) et les pages légales n'affichent plus « DetailFlow » dans le titre, la description, `og:site_name`, `og:title` ni `og:image`. Test unitaire par page.
- [ ] C2 Sur l'hôte Spirit ACS et sur detailflow.fr, les balises sont identiques à avant (test de non-régression).
- [ ] C3 Test tenant A / tenant B : les balises du tenant B ne reprennent jamais le nom, la description ni l'image du tenant A.
- [ ] C4 Les pages qui étaient en `noindex` le restent.
- [ ] C5 Aperçu fourni : capture de l'onglet et de l'aperçu de partage de 3 pages Cleanyzer (accueil, réservation, prestations).
- [ ] C6 Pas plus de tests en échec ni d'erreurs TypeScript qu'avant.
## Après fusion (Clément)
Vérifier sur cleanyzer.fr (réservation et prestations) avec un outil d'aperçu de partage, puis vérifier aussi spiritacs.com et detailflow.fr (une page chacun).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
