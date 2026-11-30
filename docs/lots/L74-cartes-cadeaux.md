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

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décision de Clément (27/11 23:59) — tranchée par Apollon par délégation
La fiche consolidée du 27/11 (21 h 20) fait foi : vente et utilisation des cartes seulement si le pro a le droit `online_payments` (gratuit compris, uniquement s'il a ce droit), aucune commission DetailFlow sur la vente, et remboursement de l'achat fait par Clément depuis Stripe (partiel : solde baissé sans passer sous zéro ; total : carte désactivée), sans nouveau code pour ces trois points.
Avant la relecture métier, le développeur recopie la fiche telle quelle avec `cp ~/lots-a-venir/L74-cartes-cadeaux.md docs/lots/L74-cartes-cadeaux.md`, la commite sur `lot/L74-cartes-cadeaux`, puis suit les gestes B et C du plan (base recalée, re-approbation si la garde la demande, contrôle BDD) sans contourner la garde.

## Décision de Clément (28/11 00:36) — tranchée par Apollon par délégation
**Décision :** la fiche consolidée du 27/11 (`~/lots-a-venir/L74-cartes-cadeaux.md`) fait foi et répond aux points commerciaux relevés (20 à 500 € y compris cartes manuelles, droit `online_payments` obligatoire, aucune commission, reste sous 0,50 € sur place, recrédit unique, remboursement partiel) : aucune nouvelle règle ni aucun nouveau code pour ceux-ci, et un relecteur qui les conteste est simplement noté au rapport.
Le développeur, dans son terminal sur `lot/L74-cartes-cadeaux`, fait le geste A (`cp ~/lots-a-venir/L74-cartes-cadeaux.md docs/lots/L74-cartes-cadeaux.md` puis commit), puis B1 et B2 du plan (`git merge main` sur un `main` à jour, recalage avec l'ancien état archivé, `/lot L74` et approbation ; en cas de conflit, suivre B1 du plan), sans contourner la garde.
Ensuite : « Cartes cadeaux » dans « Plus > Mon activité » sous « Devis & factures », corrections des seuls BLOQUANT/MAJEUR techniques conformes à la fiche (dont un incident enregistré pour tout paiement encaissé sans carte et le remboursement arrivé avant la création de la carte), nouvelles relectures et contrôle BDD (geste C), sans fusion ni mise en production tant qu'ils ne sont pas au vert.
