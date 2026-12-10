# L74 — Cartes cadeaux (achat en ligne par les clients des pros)

Échéance (Clément) : en ligne avant les fêtes, au plus tard le 12 décembre 2026 ; promis à un client pour la semaine du 30/11/2026.
Risque : CRITIQUE (paiement Stripe, nouvelle table, argent des clients des pros). Migration additive uniquement, jamais exécutée en
production par le lot (Clément l'applique). Isolation stricte entre pros.

> **Version consolidée du 27/11/2026 (21 h 20).** Cette fiche remplace TOUTES les versions précédentes : les anciens blocs datés, qui se
> contredisaient (commission, recrédit, remboursement partiel), ont été retirés. Seules les règles ci-dessous sont en vigueur.
> Elles viennent des réponses écrites de Clément (25/11 → 27/11) ; ne pas les redemander et ne pas les signaler comme « inventées ».

## S'inspirer de GroomFlow
GroomFlow (même base de code) a un lot L203-cartes-cadeaux : lire ~/groom-flow/docs/lots/L203-cartes-cadeaux.md et le code
(lib/gift-cards/, components/gift-cards/) EN LECTURE SEULE, et reprendre ce qui s'applique. Ne jamais modifier ~/groom-flow.

## Règles en vigueur (décisions de Clément)
1. **Activation** : le pro active les cartes cadeaux dans ses réglages et choisit des montants fixes (par défaut 50, 100, 150 €) et/ou un montant libre.
2. **Montants** : de **20 € à 500 €** par carte (centimes entiers). Pas de recharge d'une carte existante.
3. **Qui peut acheter** : tout visiteur de la page du pro, sans compte, si le pro a activé les cartes cadeaux ET dispose du droit
   `online_payments`. Sans ce droit : bouton d'achat masqué ET achat refusé côté serveur (`canUseFeature`), avec un test. Sans ce droit,
   la carte n'est pas non plus utilisable en ligne.
4. **Achat** : bouton « Offrir une carte cadeau » sur la page publique du pro : montant, nom de l'acheteur, nom et e-mail du bénéficiaire
   (ou « je l'imprime moi-même »), message facultatif. Paiement sur le compte Stripe du pro, par le flux déjà utilisé pour ses paiements.
5. **Commission** : **aucune commission DetailFlow sur la vente des cartes cadeaux**, quelle que soit l'offre du pro (gratuite comprise) :
   aucun `application_fee` sur ces paiements, avec un test.
6. **Après paiement (webhook signé, idempotent)** : code unique non devinable (ex. CADEAU-XXXX-XXXX), carte imprimable aux couleurs du pro,
   envoyée par e-mail au bénéficiaire et à l'acheteur. Validité 12 mois, affichée sur la carte.
7. **Renvoi de l'e-mail** : bouton « Renvoyer l'e-mail » dans l'admin, sur la carte, limité pour éviter les abus (la limite par défaut est
   un choix technique de l'agent, à indiquer dans le rapport). Un envoi resté bloqué n'empêche pas le renvoi.
8. **Utilisation** : champ facultatif « Code carte cadeau » au moment du paiement de la réservation (pas d'étape séparée). Le solde couvre tout
   ou partie ; le reste se paie normalement ; le solde non utilisé est conservé. Une carte n'est utilisable que chez le pro qui l'a vendue.
9. **Reste à payer en ligne inférieur à 0,50 €** après la carte : la carte est déduite, le reste se règle **sur place** (le code actuel pour un
   acompte sous 0,50 € est conservé).
10. **Réservation payée par carte puis annulée ou remboursée** : le montant pris sur la carte **revient sur la carte, une seule fois**
    (aucun double recrédit si le webhook est rejoué ; testé, y compris à deux connexions).
11. **Remboursement de l'achat d'une carte** : fait par Clément depuis Stripe pour l'instant (le remboursement par le pro est le lot L115, hors L74).
    Un remboursement **partiel baisse le solde** du montant remboursé (sans passer sous zéro) ; la carte n'est **désactivée que si tout est remboursé**.
12. **Vente désactivée par le pro** : les cartes déjà vendues restent utilisables jusqu'à leur expiration.
13. **Admin du pro** : liste des cartes (code, montant, solde, acheteur, bénéficiaire, date, expiration, statut), ajout manuel d'une carte vendue
    en main propre, désactivation, renvoi de l'e-mail. Pas de bouton sur l'accueil de l'admin, pas de nouvelle entrée dans le menu principal :
    la gestion des cartes cadeaux va dans « Plus ».
14. **Paiements existants** : une réservation payée sans carte cadeau doit fonctionner exactement comme avant (test obligatoire).

## Hors périmètre
Cartes de fidélité, cartes multi-pros, cartes physiques, recharge, remboursement par le pro (L115), TVA spécifique (le reçu reprend la mention
existante des paiements).

## Vérification
- Tests : création après paiement réussi uniquement (idempotent), code unique, solde décrémenté une seule fois, carte d'un autre pro refusée,
  expiration respectée, carte désactivée refusée, aucune commission, restes de 1, 49 et 50 centimes, recrédit unique, remboursement partiel,
  renvoi limité, achat refusé sans `online_payments`, tenant B ne voit/modifie pas les cartes du tenant A, réservation sans carte = paiement OK.
- Captures : page publique, e-mail/carte, étape paiement, admin. Aucune mention d'IA visible par les clients.
- Contre-expertise indépendante obligatoire (paiement).

## Procédure (lot en IMPLEMENTED avec relectures « à corriger »)
1. Corriger d'abord les tests en échec (dont le chargement de `tests/l74-gift-cards-behaviour.test.ts`) et mettre les anciennes assertions
   (commission, reste) en accord avec les règles ci-dessus.
2. `verify L74`, puis `pack L74`, relecteurs indiqués, verdicts enregistrés avec `lot.mjs review`.
3. Si A_CORRIGER : `fix L74`, corriger uniquement les BLOQUANT/MAJEUR **qui contredisent cette fiche** ; un point qui reproche une règle écrite
   ci-dessus n'est pas à corriger : le noter dans le rapport.
4. Recommencer jusqu'à OK partout, `verify L74` final, `done L74`. Ne jamais écrire dans `.lot-state/` à la main.

## Décisions (10/12 matin, Clément : « fait le »)
- La version principale (`main`, 703 versions) a été intégrée dans la branche par Claude (commit `0ddb25e7`). Conflits résolus :
  - schéma = celui de `main` + le bloc des tables L74 ;
  - paiement : `startBookingCheckout(bookingId, type, codeCarte, "tunnel")` garde à la fois la carte cadeau et le retour dans le tunnel `/r/<slug>` (L108) ;
  - webhook : e-mail « pro seul » si le RDV est annulé (L74), plus la notification sur le téléphone (L123) ;
  - menu : « Cartes cadeaux » masqué pour les tunnels historiques comme « Offres » et « Mon lien de réservation » ; entrée ajoutée à la page Plus (« Mon activité ») avec la phrase d'aide « Vendre et suivre vos cartes cadeaux ».
- L'ancien état du lot est archivé et le lot redémarre sur cette base. Le nouveau plan couvre :
  1. remettre la vérification de types et les tests au vert après l'intégration (les tests doivent décrire la réalité de `main` ; aucune règle d'argent affaiblie) ;
  2. corriger le point bloquant et les 6 points majeurs de la dernière relecture métier (archive `.lot-state/archive/L74.json.avant-recalage` et dossier de revue), en tranchant chaque point avec l'option la plus logique ;
  3. puis verify, relectures, done. La migration `scripts/gift-cards-migration.sql` est appliquée en production par Claude après le done, avec sauvegarde.

## Décision de Clément (06/12 04:20) — tranchée par Apollon par délégation
1. **Recréditer la carte** quand la réservation est annulée ou remboursée, une seule fois, comme le dit la règle 10 de la fiche. Un remboursement Stripe n'ajoute aucun recrédit en plus, et la carte reste utilisable jusqu'à son expiration d'origine.
2. **Reste Stripe sur une réservation terminée :** aucun recrédit et aucun remboursement automatique, car la prestation a eu lieu. Le cas est signalé dans le rapport et l'admin du pro, et Clément traite tout remboursement à la main depuis Stripe.
3. **Carte expirée :** elle est refusée, avec le même message neutre que pour un code inconnu. Si la réservation annulée avait consommé la carte avant son expiration, le recrédit se fait quand même, mais la carte reste expirée et inutilisable. Je ne prolonge pas la durée de 12 mois.

**Retard de la branche (444 commits) :** fusionner `main` selon le plan approuvé (étape B2), puis corriger seulement les points BLOQUANT/MAJEUR de la relecture qui contredisent la fiche.

## Résultat du contrôle BDD (06/12 10:54) : à corriger
```
  BLOQUANT tests : 1 NOUVEL(S) échec(s)
  ATTENTION 11 test(s) déjà en échec avant le lot (baseline)
  échec : tests/l108-relecture-paiement.test.ts › (erreur de chargement du fichier)
ERREUR : verify L74 en échec : colle la sortie à Claude (rien d'autre n'a été lancé)
```

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
