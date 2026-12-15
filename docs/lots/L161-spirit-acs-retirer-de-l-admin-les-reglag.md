# L161 — Spirit ACS : admin allégé

Risque : MOYEN (menu et réglages d'un client en production ; aucune migration, aucune donnée modifiée, aucun droit de formule changé). Branche partie de `main`. Aperçu OBLIGATOIRE avant approbation : admin Spirit avant/après, sur téléphone et ordinateur. Aucune mention de Claude/IA.

## Constat
- Demande en attente (backlog n°6) : masquer dans l'admin de Spirit ACS les réglages qui ne le concernent pas.
- `lib/admin/custom-site-admin-profile.ts` (L102) ne contient qu'un profil pour Cleanyzer. Spirit a un profil vide.
- La seconde partie de la demande (changer les photos des cartes prestations) existe déjà dans les réglages (`spirit-service-photos.tsx`). Elle n'est pas à refaire.
- Le site Spirit lit la galerie, la galerie photos, les avis et leurs titres. Le profil Cleanyzer ne peut donc pas être recopié tel quel.

## Décisions
- [x] Ajouter un profil Spirit dans le fichier existant, avec la clé `customSiteKey` réelle du tenant et une raison pour chaque élément masqué.
- [x] Masquer `/admin/site-personnalise` : Spirit a déjà son site sur mesure.
- [x] Pour tout autre élément (page publique standard, lien, QR code, widget, textes standards, premiers pas) : le masquer seulement si le plan prouve, fichier à l'appui, que le site et la réservation de Spirit ne le lisent pas. En cas de doute, le garder.
- [x] Toujours garder : galerie, galerie photos, photos et textes Spirit, avis, prestations, horaires, rendez-vous, demandes, clients, factures, paiements, blog.
- [x] Aucune action serveur supprimée ou affaiblie. Aucun changement du site public de Spirit.
- [x] Aucun nouveau réglage.

## Critères d'acceptation
- [ ] C1 Dans l'admin Spirit, les éléments masqués sont absents du menu, et leur adresse directe renvoie à l'accueil des paramètres.
- [ ] C2 Chaque élément conservé dans la liste ci-dessus reste accessible (test).
- [ ] C3 Tenant A (Spirit) / tenant B (sans site sur mesure) : B ne change pas. Le profil Cleanyzer ne change pas.
- [ ] C4 Le profil est choisi côté serveur à partir du tenant connecté, jamais à partir d'une valeur du navigateur (test).
- [ ] C5 Le plan liste chaque élément examiné, avec « masqué » ou « gardé » et la raison.
- [ ] C6 Pas plus de tests en échec ni d'erreurs TypeScript qu'avant.

## Pour les clients
Rien à annoncer.

## Après fusion (Clément)
Ouvrir l'admin Spirit sur téléphone, puis demander à Corentin s'il reste un réglage qui ne lui sert pas.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décisions prises par délégation
- Les masquages Spirit déjà codés dans `lib/admin/nav.ts` et `lib/admin/settings-nav.ts` (Prestations, Rendez-vous, Horaires, Paiements…) ne sont ni retirés ni déplacés.
- « Mon lien de réservation » reste inchangé (déjà hors du menu de Spirit).
