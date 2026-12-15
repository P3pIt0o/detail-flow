# L185 — Acompte : un choix clair à la place des cases à cocher

Demande de Clément (12/12/2026, 16 h 07, capture de Plus › Paiements et factures › Acompte) : « ça n'a plus de sens de
proposer un moyen de paiement, cliquer sur Wero ou Dieu sait quoi […] c'est pas adapté ».
Risque : critique (paiement, Stripe Connect, e-mails clients). Modèle : sonnet.
Aperçu validé à fournir : `docs/lots/apercus/L185-acompte.html` (copie de apollon/lots/apercus/L185-acompte.html).

## Problème actuel
- Quatre cases à cocher (Virement, Wero, Paiement en ligne, Autre) sans effet réel : « Paiement en ligne » ne déclenche pas
  le paiement par carte, et le detailer doit écrire lui-même ses instructions dans un champ libre (placeholder IBAN…).
- L'onglet « Acompte » est coupé à gauche ; le bouton d'aide « ? » recouvre « Enregistrer » sur téléphone.

## Ce qu'il faut faire (voir l'aperçu, 3 écrans)
1. Une seule question « Comment vos clients règlent-ils l'acompte ? », trois choix exclusifs (cartes radio) :
   - **Par carte, au moment de réserver** (recommandé) : utilise le paiement en ligne existant (Stripe Connect,
     `lib/payments/`) ; si le compte de paiement n'est pas relié, bouton « Relier mon compte de paiement » (onglet Paiements).
   - **Par virement ou Wero, après la réservation** : champs IBAN (format vérifié), titulaire, numéro Wero facultatif,
     délai pour payer (24/48/72 h, 48 h par défaut). Instructions écrites automatiquement pour le client (écran de
     confirmation + e-mail) avec une référence unique de réservation et la date limite ; bouton « Copier l'IBAN ».
   - **Pas d'acompte**.
2. Montant (pourcentage ou fixe) seulement si un acompte est demandé, avec un exemple calculé (« pour 150 €, le client
   paie 45 € »).
3. Dans l'agenda / la fiche de réservation : « Acompte de X € en attente » + bouton « J'ai reçu l'acompte » ; une fois le
   délai passé sans paiement, la réservation est signalée au detailer (pas d'annulation automatique).
4. Corriger l'onglet coupé et le chevauchement du bouton d'aide avec « Enregistrer ».

## Données
- Colonnes additives sur les réglages : mode d'acompte (`card` | `transfer` | `none`), IBAN, titulaire, Wero, délai (h) ;
  migration `scripts/deposit-mode-migration.sql` idempotente. Reprise de l'existant : `depositType none` → « Pas
  d'acompte » ; méthodes contenant le paiement en ligne et compte relié → « Par carte » ; sinon « Par virement ou Wero »
  avec les anciennes instructions conservées et affichées tant que l'IBAN n'est pas saisi. Aucune colonne supprimée.
- Sur la réservation : statut d'acompte (en attente / reçu) et date de réception.

## Règles
- `companyId` uniquement depuis `requireCompanyMember()` ; test « l'entreprise B ne voit ni ne modifie l'acompte de A ».
- Montants en centimes ; arrondi de l'acompte en pourcentage testé (cas limites 0 %, 100 %, montants impairs).
- L'IBAN n'est jamais journalisé ; affiché seulement au client de la réservation concernée.
- Vouvoiement, aucun jargon (« Stripe » n'apparaît pas : « compte de paiement »).

## Pour les clients
L'acompte se règle désormais en un choix : par carte au moment de réserver, ou par virement/Wero avec des instructions
écrites pour vous et une référence de réservation. Un toucher pour noter l'acompte reçu.

## Revue UI/UX (13/12, outil studio/ux/verifier_ux.py sur l'aperçu)
L'aperçu validé a des défauts à ne pas reproduire : textes gris clair à 1,8 à 3,9:1 de contraste (« recommandé », descriptions des choix, « 30 % ») → contraste ≥ 4,5:1 ; textes de 12-13 px → 14 px minimum ; bouton « Enregistrer » hors du premier écran du téléphone → barre d'action fixée en bas. Note visée ≥ 9.

## Revue UI/UX (avant inscription, 13/12 12 h 30)
Aperçu corrigé et re-mesuré : 9,6/10 (`verifier_ux.py --planche`). Corrigé : onglet coupé (4 onglets en grille égale, « Codes promo » → « Promos », cibles 44 px), bleu #1A5FE6 au lieu de #2f7bff (blanc dessus 3,9 → 5,6:1), textes 13 → 14 px. À l'implémentation : bouton « Enregistrer » dans une barre fixée en bas de l'écran du téléphone.

## Décision de Clément (14/12 20:40) — tranchée par Apollon par délégation
**Décision : ajouter au plan `components/marketing/v4/faq-data.ts` (remplacer la promesse de « vos propres modalités de règlement » par « par carte au moment de réserver, ou par virement/Wero avec des instructions écrites ») et `lib/booking-link/view.ts` (ligne dérivée de `depositMode` et `depositWero`, avec les anciennes cases seulement si aucun choix n'est enregistré), puis corriger ces deux points sans rien élargir d'autre.**
**Clément, ou le développeur, réapprouve le plan élargi par la procédure normale et fait le commit hors de l'environnement fermé de l'agent, sans contourner la garde ; cette décision ne vaut pas réapprobation.**

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décision de Clément (15/12 09:32) — tranchée par Apollon par délégation
- **Écran de succès (`success-screen.tsx`) :** il doit afficher les anciennes instructions tant que l'IBAN manque, comme dans la maquette.

Clément ou le développeur relance ensuite `dfguard.mjs check L185` pour les tests de base de données, que l'agent ne peut pas lancer.

Ce que je n'ai pas fait : vérifier le code lui-même. Je me suis appuyé sur la fiche et sur `.lot-state/L185.notes.md`, et les tests de base de données restent à lancer.
