# Audit de conformité des factures et encaissements — DetailFlow (lot L107)

Commit de base audité : `38c9e1be`. Le travail est repris de GroomFlow (lot L326, même cœur `lib/invoice`),
adapté fichier par fichier au vocabulaire DetailFlow ; Factur-X (L87) est inchangé.

> **Sources.** Les pages officielles n'ont pas pu être consultées depuis l'environnement de développement (accès web
> refusé). Chaque exigence est rattachée à son article de loi et à la page officielle de référence ; **toutes les
> références sont à revérifier en ligne** avant toute communication commerciale.

## 1. Mentions obligatoires (France)

Sources : Code général des impôts (CGI) art. 242 nonies A de l'annexe II et art. 289 ; Code de commerce
art. L441-9, L441-10 et D441-5 ; art. L526-22 du Code de commerce (mention « EI ») ; fiches
« Facturation : mentions obligatoires » (entreprendre.service-public.fr, vosdroits F31808) et BOFiP
BOI-TVA-DECLA-30-20-20 (bofip.impots.gouv.fr). *À revérifier en ligne.*

| Exigence | Avant L107 | Après L107 | Où |
|---|---|---|---|
| Numéro unique, chronologique, sans trou | Conforme : compteur par entreprise, ligne `settings` verrouillée `FOR UPDATE`, numéro attribué dans la transaction d'émission, contrainte d'unicité `invoices_company_number_unique` | Inchangé + test de concurrence (10 émissions simultanées) | `lib/invoice/actions.ts` (`issueInvoice`), `tests/l107-numerotation-db.test.ts` |
| Date d'émission | Conforme | Inchangé | `lib/invoice/pdf.tsx` |
| Date de la prestation | Conforme (« Prestation réalisée le … ») | Inchangé | `pdf.tsx` |
| Identité, adresse du vendeur | Imprimées si renseignées, adresse déjà bloquante | **Bloquant** si absente (liste « indispensable » de la checklist Facturation) | `lib/invoice/legal-mentions.ts` |
| SIREN / SIRET | Imprimé si renseigné, **non bloquant** | **Bloquant** | idem |
| Mention « EI » ou forme juridique | **Absente** | Imprimée sous le nom ; micro-entreprise ou EI → « Entrepreneur individuel (EI) » ; figée sur la facture (`issuerLegalForm`) ; bloquante si absente | `legal-mentions.ts`, `pdf.tsx`, `scripts/l107-factures-conformes-migration.sql` |
| N° TVA intracommunautaire s'il existe | Imprimé si renseigné | Bloquant si l'entreprise se déclare redevable de la TVA | checklist existante `lib/billing/setup-checklist.ts` |
| Client : identité, adresse ; SIREN si professionnel | Imprimés si renseignés | Nom, adresse et date de prestation **bloquants** ; SIREN client non bloquant (date d'obligation à vérifier) | `legal-mentions.ts` |
| Désignation, quantité, prix unitaire HT | Conforme | Inchangé | `pdf.tsx` |
| Taux et montant de TVA par taux | Conforme (un seul taux par facture) | Inchangé (taux multiples hors périmètre) | `pdf.tsx` |
| Totaux HT, TVA, TTC ; remises | Conforme | Inchangé | `pdf.tsx` |
| Date d'échéance | Conforme | Inchangé | `pdf.tsx` |
| Client pro : pénalités de retard + indemnité forfaitaire 40 € | **Absentes** | Imprimées automatiquement quand le client est un professionnel et le vendeur en France, texte légal sans taux inventé (taux BCE + 10 points, art. L441-10 ; 40 €, art. D441-5) | `legal-mentions.ts` |
| Franchise en base : « TVA non applicable, art. 293 B du CGI » | Conforme (mention des réglages / traitement EXEMPT) ; **bloquante** désormais si le vendeur se déclare exonéré sans mention | `tax-treatment.ts`, checklist |
| Catégorie de l'opération (réforme) | **Absente** | « Catégorie : prestation de services » (toutes les lignes DetailFlow sont des prestations) | `legal-mentions.ts` |
| Option TVA d'après les débits | Aucun réglage | Sans objet : aucune option proposée ; les prestations relèvent par défaut de l'exigibilité à l'encaissement (CGI art. 269) | — |
| Adresse de livraison si différente | Sans objet (prestations de services) | — | — |

Les nouvelles mentions ne s'impriment **que sur les factures émises après L107** (`issuerLegalForm` renseigné) : le
rendu d'une facture déjà émise ne change jamais.

## 2. Règles de cycle de vie

| Exigence | État | Preuve |
|---|---|---|
| Facture émise jamais modifiable | **Corrigé** : statut retesté sous verrou (émission, modification, annulation, suppression) | `lockOwnedInvoice` |
| Facture émise jamais supprimable | Conforme : seul un brouillon est supprimable ; annulation refusée → avoir | `deleteDraftInvoice`, `cancelInvoice` |
| Correction = avoir lié à la facture d'origine | Conforme : `originalInvoiceId`, numérotation AVO propre, plafond du cumul | `createCreditNote`, `issueCreditNote` |
| Avoir émis avec les mêmes exigences | **Ajouté** : émission d'un avoir bloquée tant que le profil est incomplet | `issueCreditNote` |
| Devis ≠ facture | Conforme : les demandes de devis sont une table distincte, jamais numérotées comme facture | `customRequests` (`lib/db/schema.ts`) |
| Conservation 10 ans (C. com. art. L123-22 ; LPF art. L102 B) | Suppression d'un client : aucune (facture = snapshot) ; suppression d'une réservation : factures intactes ; **suppression complète d'une entreprise : effaçait les factures** | **Corrigé** : suppression refusée s'il existe une facture ou un avoir numéroté (« Suppression impossible : cette entreprise a des factures émises, à conserver 10 ans. ») — `lib/company/provision.ts` |
| Isolation entre entreprises | Conforme : toute lecture/écriture filtrée par `companyId` | `loadOwnedInvoice`, tests tenant A/B |

## 3. Suisse (detailers de Suisse romande)

Sources : Loi fédérale régissant la TVA (LTVA) art. 26 (contenu de la facture) ; info TVA « Facturation » de l'AFC
(estv.admin.ch) ; registre IDE (uid.admin.ch) ; SIX « Swiss Implementation Guidelines for the QR-bill » v2.3 et
calendrier de fin de l'adresse combinée « K » au 21/11/2025 (six-group.com / paymentstandards.ch). *À revérifier en ligne.*

| Exigence | État |
|---|---|
| N° IDE/TVA « CHE-… TVA » si assujetti | Conforme (profil pays CH, libellés et validation existants) |
| Montants en CHF | Conforme (devise figée sur la facture) |
| QR-facture si IBAN / QR-IBAN | **Ajoutée** : 2ᵉ page avec récépissé + section paiement, adresse structurée « S », QR-IBAN → référence QRR (modulo 10 récursif), IBAN → sans référence et numéro de facture en message, montant = reste à régler, CHF ou EUR, jamais sur un avoir. Adresse sans « NPA localité » → pas de QR-facture et avertissement dans l'éditeur. `lib/invoice/swiss-qr.ts`, `pdf.tsx` |

## 4. Encaissements (logiciel de caisse)

Sources : CGI art. 286, I-3° bis ; BOFiP BOI-TVA-DECLA-30-10-30 ; loi de finances pour 2026, art. 125 (rétablissement
de l'attestation individuelle de l'éditeur) ; CGI art. 1770 duodecies (amende). *À revérifier en ligne.*

DetailFlow enregistre des paiements de particuliers (`invoice_payments` : espèces, carte sur place, virement…). Il est
donc concerné par les conditions d'**inaltérabilité, de sécurisation, de conservation et d'archivage**.

| Condition | Après L107 (`lib/invoice/payment-journal.ts`) | Limite |
|---|---|---|
| Inaltérabilité | Une écriture par paiement, dans la même transaction, numérotée par entreprise et chaînée par SHA-256 | Aucune écriture corrective : aucune annulation de paiement n'existe. **Les acomptes (`depositCents`) n'entrent pas au journal** : à traiter avant toute attestation |
| Sécurisation | Contrôle de la chaîne et des clôtures à chaque export | **Pas de signature à clé** : un accès direct à la base pourrait recalculer la chaîne |
| Clôtures (jour, mois, année) avec cumuls | Posées au premier encaissement ou à l'export suivant la période | Pas de cron ; aucune clôture pour une période sans encaissement |
| Conservation et archivage | Archive CSV avec empreinte finale (propriétaire et administrateurs) ; suppression d'entreprise refusée | Archive non signée ; paiements antérieurs à L107 non repris |

### Modèle d'attestation de l'éditeur — NE PAS SIGNER avant vérification juridique

> Je soussigné [nom, qualité], représentant [raison sociale, SIREN], éditeur du logiciel DetailFlow, atteste que la
> version [version] mise à disposition de [raison sociale du client, SIREN] depuis le [date] satisfait aux conditions
> d'inaltérabilité, de sécurisation, de conservation et d'archivage des données prévues à l'article 286, I-3° bis du CGI.
> Fait à [lieu], le [date]. Signature.

Le texte officiel de l'attestation est à reprendre du BOFiP. La suffisance d'un chaînage sans signature est à
confirmer par un juriste.

## 5. Facturation électronique (réforme française)

Sources : CGI art. 289 bis et 290 ; loi de finances pour 2024, art. 91 ; fiche « Facturation électronique »
(entreprendre.service-public.fr, mise à jour du 27/02/2026 citée par la fiche du lot) ; liste des plateformes
agréées (impots.gouv.fr, rubrique « Facturation électronique et plateformes agréées »). *À revérifier en ligne.*

- **Réception** obligatoire pour toutes les entreprises au 1er septembre 2026.
- **Émission et e-reporting** au 1er septembre 2027 pour les PME et micro-entreprises, via une plateforme agréée.
- Clientèle des detailers : surtout des particuliers → **e-reporting** des ventes plutôt que facture électronique.
- Préparation dans DetailFlow : données déjà structurées en base (snapshots vendeur et client, lignes, TVA, devise,
  catégorie de l'opération) et Factur-X est déjà produit (L87).

### Plateforme agréée — décision de Clément (27/11), non redemandée

- **Principale : SUPER PDP** (superpdp.tech) ; **secours : Iopole** (squelette vide, même interface).
- `lib/einvoicing/` : interface `provider.ts` (inscrire, envoyer, recevoir, statut), `superpdp.ts`, `iopole.ts`, `index.ts`.
  `EINVOICING_PROVIDER` = `superpdp` (défaut) | `iopole` | `none`.
- Réservé aux abonnés : droit `e_invoicing` (PLAN_MATRIX, L112) contrôlé côté serveur par `canUseFeature`
  (test : compte gratuit refusé). Entreprises suisses : non concernées.
- **Branchement non disponible** : la documentation API n'étant pas accessible, aucune adresse ni format n'est
  supposé. Les deux implémentations répondent « non disponible », sans appel réseau ni envoi.

### À vérifier par Clément (accès web indisponible pour l'agent)

1. Déposer la doc API SUPER PDP dans le dépôt : elle doit confirmer l'envoi Factur-X (PDF/A-3 + XML EN16931) et la
   réception. Si un des deux manque : passer Iopole en principale.
2. Présence de SUPER PDP dans la liste officielle des plateformes agréées (impots.gouv.fr).
3. Ouverture du compte chez le prestataire et signature (après la fusion).

## 6. Points restant hors L107

1. Signature à clé du journal des encaissements, annulation d'un paiement (écriture corrective).
2. Vrai branchement de la plateforme agréée, réception, e-reporting.
3. Taux de TVA multiples sur une même facture, option TVA sur les débits, adresse de livraison (sans objet aujourd'hui).
