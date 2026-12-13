# L184 — Prix des sites sur mesure modifiables depuis l'espace du detailer

Demande d'un client qui a un site sur mesure (12/12/2026), relayée par Clément : pouvoir changer ses prix lui-même.
Aujourd'hui les prix des sites sur mesure sont écrits dans le code (`components/custom-sites/<client>/` : seo-content.ts,
configurator/flow-data.ts…) : chaque changement de prix demande un développement (ex. L183).
Risque : moyen (affichage de prix publics, multi-tenant). Modèle : sonnet. Clément a validé le lancement (« Oui lance le lot »).
Aperçu : `.lot-state/L184.apercu.html` (écran « Prix de mon site »), approuvé automatiquement.

## But
Le detailer qui a un site sur mesure modifie lui-même les prix et les petites notes de prix de son site, depuis son espace,
et le site affiche le nouveau prix immédiatement, partout où il apparaît (tarifs, FAQ, formulaire de demande).

## À faire
1. Chaque ligne de prix des sites sur mesure reçoit un identifiant stable (ex. `<client>:peinture-etriers`). Une même ligne
   affichée à plusieurs endroits (tarifs, FAQ, tunnel) utilise le même identifiant : on ne change le prix qu'une fois. Les
   textes de FAQ qui citent un prix le prennent de cette source (gabarit avec le prix, pas de chiffre écrit en dur).
2. Table additive `custom_site_prices` (companyId, cle, priceCents, priceKind « exact » | « a_partir_de » | « sur_devis »,
   note courte, updatedAt), migration `scripts/custom-site-prices-migration.sql` idempotente. Sans ligne enregistrée,
   le site affiche la valeur actuelle du code (aucun changement visible à la mise en ligne).
3. Écran dans Plus › Mon site › « Prix de mon site » (visible seulement pour une entreprise qui a un site sur mesure) :
   liste à filets des lignes de prix groupées par page, montant en euros, type (prix exact / à partir de / sur devis),
   note ; enregistrement ligne par ligne avec retour immédiat ; bouton « Voir sur mon site ». Charte `docs/design/DESIGN.md`.
4. `companyId` uniquement depuis `requireCompanyMember()` ; clés vérifiées comme appartenant au site de l'entreprise ;
   test « l'entreprise B ne modifie pas les prix de A ». Centimes entiers ; refus des montants négatifs ou > 100 000 €.
5. Le site public relit les prix à chaque affichage (cache invalidé à l'enregistrement).
6. Tests : valeur par défaut sans ligne, prix modifié affiché aux trois endroits, note, « sur devis », isolation des
   entreprises, montant invalide refusé.

## Décisions
- Inclus pour les entreprises qui ont un site sur mesure ; aucun prix d'abonnement inventé.
- Vouvoiement, aucun jargon à l'écran.

## Décisions prises par délégation (13/12)
- Sites concernés : Cleanyzer, Spirit ACS et Rozan.
- Un montant = une ligne (un tarif par véhicule = une ligne par véhicule). Sans ligne enregistrée : montants du code.
- Écran réservé au propriétaire et aux administrateurs. Montant de 0 à 100 000 €, note de 160 caractères au plus.
- « Sur devis » est refusé sur les prix au kilomètre ; les « à partir de » calculés ignorent les lignes sur devis.
- La réservation en ligne (Cleanyzer) garde ses propres prix (Prestations et réglages) : l'écran le signale.
- Sans ligne modifiable : matelas, tapis, moquette, « autre besoin », Diamond et nettoyage moteur Cleanyzer.
- Rozan : l'acompte reste 30 % du montant affiché ; la mention « tarifs indicatifs » est inchangée.
- Spirit ACS : un paragraphe d'introduction réécrit par le client garde ses montants.

## Pour les clients
Vous pouvez désormais modifier vous-même les prix de votre site sur mesure, depuis Plus › Mon site › Prix de mon site.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
