# L88 — Performance (1/2) : affichage de l'offre + sécurité Stripe Billing (reprise de L13 et L14)

Risque : critique. Délégué par Clément (27/11 : terminer les formules). Fiches de référence : `docs/lots/L13-perf-affichage.md`, `docs/lots/L14-sec-stripe.md`,
`docs/lots/PERF-decisions.md`. Vérifier d'abord ce qui est déjà fait sur main (une partie a pu être livrée depuis le 16/10) et ne refaire que le reste.

## Décisions (Clément a délégué : on prend les propositions déjà rédigées dans PERF-decisions.md)
N1 et N7 : la proposition en attente de la fiche · N5 : la proposition en attente · N6 : option qui ne supprime aucune remise existante et ne change aucun
montant (la plus prudente de l'étude). Si une proposition fixe un prix, un quota ou une remise qui n'est écrit nulle part : ne pas l'inventer, le noter
comme question dans le rapport et continuer le reste.

## À faire
- L13 : points forts de Performance cohérents (`lib/pricing/plans.ts`), comparateur, invariants testés, offre toujours non achetable à ce stade.
- L14 : liste blanche des Price IDs acceptés (variables d'env uniquement), portail client configuré côté code (changement de formule limité aux plans
  autorisés), webhooks signés + idempotents, fidélité × prorata selon N6, tests de cas limites.
Aperçu : comparateur des offres (téléphone + ordinateur).

## Décisions (10/12/2026, 23 h 30 — Clément : « il y a une grande utilité, faisons-les, dans la formule payante »)
Elles remplacent ce qui est contraire plus haut.
- Il n'y a plus qu'**une formule payante : l'offre DetailFlow** (`id: "detailflow"`, `ALL_IN_*` dans `lib/pricing/plans.ts`, prix déjà fixé). On ne crée
  **aucune nouvelle formule ni aucun nouveau prix**. Les fonctionnalités prévues pour « Performance » sont livrées **dans la formule payante** et
  réservées à elle côté serveur (`PLAN_MATRIX`, `canUseFeature`) ; la formule gratuite « Essentiel » n'y a pas accès.
- Garder la partie sécurité Stripe Billing (signature, idempotence, licence par webhook uniquement) : elle vaut pour l'offre unique.
- Aucun montant, quota ou remise qui ne figure pas déjà dans le code : ne pas l'inventer, l'écrire dans le rapport.
- Les anciennes formules (Performance, Équipe) restent masquées comme aujourd'hui ; les clients Lifetime et BUSINESS existants gardent leurs droits.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
