# L107 — Factures et encaissements conformes à la loi (France et Suisse)

Dépend de : L87
Risque : critique (factures, numérotation, données légales). Demande de Clément (27/11) : « la facturation DetailFlow et GroomFlow aux normes, bien
évidemment ». À faire **avec ou juste après L87** (Factur-X). Ne pas inventer de règle : chaque exigence ci-dessous est à vérifier dans le plan sur une source
officielle (service-public.fr, impots.gouv.fr / BOFiP, Légifrance, AFC pour la Suisse) et la source est citée dans `docs/audits/L107-conformite.md`.

## 1. Audit (dans le plan) de `lib/invoice/` et des PDF, case par case
**Mentions obligatoires (France)** : numéro unique, chronologique, **sans trou** ; date d'émission ; date de la prestation ; identité, adresse, SIREN du
vendeur, mention « EI » ou forme juridique, n° TVA intracommunautaire s'il existe ; identité et adresse du client (SIREN du client s'il est professionnel) ;
désignation, quantité, prix unitaire HT ; taux et montant de TVA par taux ; totaux HT, TVA, TTC ; remises ; date d'échéance ; pour un client professionnel :
pénalités de retard et indemnité forfaitaire pour frais de recouvrement ; franchise en base : « TVA non applicable, art. 293 B du CGI ». Nouvelles mentions
liées à la facturation électronique (catégorie de l'opération : prestation de services / livraison de biens ; option pour le paiement de la TVA d'après les
débits si choisie ; adresse de livraison si différente) : vérifier les dates d'entrée en vigueur et les ajouter si déjà requises.
**Règles** : facture émise **jamais modifiable ni supprimable** (correction = avoir lié à la facture d'origine) ; numérotation par entreprise, sans trou,
résistante aux envois simultanés (contrainte ou verrou + test de concurrence) ; devis ≠ facture ; conservation 10 ans (pas de suppression en cascade
d'une facture quand un client est supprimé : anonymiser le client, garder la facture).
**Suisse (detailers de Suisse romande)** : mentions de la TVA suisse (n° IDE/TVA « CHE-… TVA » si assujetti), montants en CHF quand l'entreprise est en
Suisse, et **QR-facture** (bulletin de versement QR) si un IBAN/QR-IBAN est renseigné.
**Encaissements** : si DetailFlow enregistre des paiements de particuliers (espèces, carte sur place), vérifier les obligations des logiciels de caisse
(art. 286 CGI, conditions d'inaltérabilité, de sécurisation, de conservation et d'archivage ; la loi de finances 2026, art. 125, a rétabli l'attestation de
l'éditeur) : journal des encaissements inaltérable (chaînage), clôtures, archivage, et modèle d'attestation de l'éditeur à faire signer par Clément.

## 2. Corriger tout écart
Champs manquants ajoutés aux réglages « Mon entreprise » (SIREN, TVA, forme juridique, régime de TVA, IBAN) avec une phrase d'aide ; facture bloquée avec un
message clair tant qu'une mention obligatoire manque (pas de facture non conforme émise en silence) ; migrations additives si besoin, exécutées par Clément.

## 3. Facturation électronique (réforme française)
Calendrier officiel (service-public.fr, mis à jour le 27/02/2026) : **réception** des factures électroniques obligatoire pour toutes les entreprises au
1er septembre 2026 ; **émission** et e-reporting au 1er septembre 2027 pour les PME et micro-entreprises, via une **plateforme agréée** par l'État.
Les clients des detailers sont surtout des particuliers : leurs ventes relèvent surtout de l'e-reporting. Ce lot prépare les données (Factur-X de L87,
export structuré des ventes) et branche la plateforme agréée choisie.

### Plateforme agréée : décision de Clément (27/11, déléguée à Claude) — ne pas redemander
- **Principale : SUPER PDP** (superpdp.tech). API pour éditeurs en marque grise, refacturable ; immatriculée par la DGFiP le 22/12/2025 ;
  tarif public : gratuit jusqu'à 1 000 factures/mois, puis 0,01 € HT par facture (0,005 € au-delà de 10 000), vérification d'entreprise
  (KYB) 2 € HT par detailer inscrit. Le moins cher pour le lancement.
- **Secours : Iopole** (iopole.com). API et marque blanche pour éditeurs, immatriculée depuis décembre 2025, Factur-X, UBL, CII, Peppol,
  hébergement en France, archivage NF 461 ; prix sur devis.
- **À faire dans ce lot** : une interface `lib/einvoicing/provider.ts` indépendante du prestataire (envoyer, recevoir, statut, inscrire une
  entreprise dans l'annuaire), une implémentation SUPER PDP et une implémentation Iopole vide (même interface), le choix par la variable
  `EINVOICING_PROVIDER` (`superpdp` par défaut, `none` pour éteindre). Clés et adresses en variables d'env documentées dans `.env.example`,
  jamais en dur ; environnement de test du prestataire uniquement, aucun envoi réel.
- **Au début de l'audit, vérifier dans la documentation API de SUPER PDP** que l'envoi en Factur-X (PDF/A-3 avec XML EN16931, déjà produit
  par L87) et la réception sont pris en charge, et que la plateforme figure bien dans la liste officielle (impots.gouv.fr). Si l'un des deux
  manque : passer Iopole en principale, le noter dans le rapport, sans redemander.
- **Réservé aux abonnés (décision de Clément, 27/11)** : l'envoi et la réception par la plateforme agréée sont une fonctionnalité de l'offre
  payante (droit dans PLAN_MATRIX, contrôlé côté serveur avec `canUseFeature`, pas seulement masqué). L'offre gratuite garde des factures
  conformes (mentions, Factur-X téléchargeable) mais sans branchement ; dans l'admin, une phrase invite à passer à l'offre payante.
  Test : un compte gratuit ne peut ni inscrire son entreprise ni envoyer par la plateforme.
- Les detailers suisses ne sont pas concernés (pas de réforme équivalente) : `EINVOICING_PROVIDER` ignoré pour eux.
- Ouverture du compte chez le prestataire et signature : Clément, après la fusion. Le rapport liste ce qu'il devra faire (5 lignes max).

## Réussite
Tests : chaque mention présente quand les données existent, facture bloquée si une mention manque, numérotation sans trou sous concurrence, avoir lié,
facture introuvable pour le tenant B, QR-facture valide (structure). Aperçu : une facture France et une facture Suisse.

## Décision de Clément (27/11/2026, 18 h 15) — reprendre le code déjà fait sur GroomFlow
Le même travail vient d'être terminé et fusionné sur GroomFlow (lot L326, même cœur `lib/invoice`). **Partir de ce code** pour aller plus vite :
- source (lecture seule) : le dépôt local `~/groom-flow`, branche `lot/L326-factures-conformes` (aussi sur GitHub), commits `5bf72bbe`, `bee520b3`,
  `268e4b5a`, `4ed78953`, `188153ab` ;
- fichiers : `lib/invoice/legal-mentions.ts`, `lib/invoice/swiss-qr.ts`, `lib/invoice/pdf.tsx`, `lib/invoice/actions.ts`, `components/admin/invoice-editor.tsx`,
  `lib/company/provision.ts`, ajouts de `lib/db/schema.ts`, `scripts/l326-invoice-legal-form-migration.sql` (à renommer `scripts/l107-…-migration.sql`,
  additive et idempotente), tests `tests/l326-*.test.ts` (renommés `l107-*`), `docs/audits/L107-conformite.md` ;
- adaptation : vocabulaire DetailFlow (véhicule, prestation de detailing) au lieu de toilettage/animal ; marque via la configuration DetailFlow
  (pas de `lib/brand.ts` s'il n'existe pas ici) ; ne rien casser de Factur-X (L87).
- méthode : copier/adapter fichier par fichier (pas de fusion de l'historique GroomFlow), puis compléter ce que la fiche L107 demande en plus
  (encaissements art. 286, plateforme agréée SUPER PDP, réservé aux abonnés). Ne jamais écrire dans `~/groom-flow`.


## Précision (28/11, 15 h 35)
La recherche web n'est pas disponible pour l'agent : ne pas bloquer dessus. S'appuyer sur les règles déjà vérifiées et citées par L87 (Factur-X, mentions) et
sur les articles de loi cités dans cette fiche ; lister dans `docs/audits/L107-conformite.md` les points restant « à vérifier par Clément » avec la source à consulter.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
