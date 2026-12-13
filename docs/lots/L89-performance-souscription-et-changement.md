# L89 — Performance (2/2) : souscription, essai, SMS, changement de formule (reprise de L15 et L16)

Risque : critique. Après L88. Fiches de référence : `docs/lots/L15-perf-souscription.md`, `docs/lots/L16-perf-changement.md`, `docs/lots/PERF-decisions.md`.
Base : L88 (lot empilé, 11/12 : démarre sur la branche de L88 sans attendre sa fusion ; entre dans main après L88)

## Décisions déléguées (propositions déjà rédigées)
N2 libellé SMS et N8 SMS pendant l'essai : propositions en attente de la fiche · N3 : protéger les clients Lifetime et BUSINESS existants (aucun changement
de droits ni de facturation pour eux ; requêtes en lecture seule décrites, à faire lancer par Clément, résultat attendu documenté) · N4 : **N4-B**
(complément différé, idempotent, sans effet dans le webhook).

## À faire
- Performance achetable depuis /admin/abonnement : Checkout avec `STRIPE_PRICE_PERFORMANCE_MONTHLY` (env), essai selon la règle d'essai existante,
  licence attribuée uniquement par le webhook, quota SMS du plan.
- Changement Indépendant ↔ Performance par le portail, prorata Stripe, complément SMS N4-B, prospects (CRM) en lecture seule après retour à Indépendant.
- `availability: "self_serve"` pour Performance **seulement si** la variable d'env du Price est présente (sinon l'offre reste « Bientôt disponible »,
  sans erreur) : Clément créera le Price et la variable lui-même.
- Tests : Price absent, double webhook, upgrade/downgrade en cours d'essai, Lifetime intact.

## Décisions (10/12/2026, 23 h 30 — Clément)
Mêmes règles que L88 : tout ce lot vise **la formule payante unique** (offre DetailFlow, prix existant). Souscription et essai de 30 jours sur cette
offre, SMS inclus selon les quotas déjà écrits dans le code, passage gratuit → payant et retour. Pas de « changement de formule » entre plusieurs offres
payantes : il n'y en a qu'une. Aucun nouveau prix, quota ou remise inventé.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décisions prises par délégation
La section « À faire » date d'avant les décisions du 10/12 : il n'y a plus qu'une offre payante (DetailFlow), « Performance » ne s'applique plus.

- Offre unique ; aucun nouveau prix, quota, remise ni durée d'essai. Aucune migration, aucune variable nouvelle.
- SMS : libellé et essai inchangés. Complément N4-B sans objet (FREE = 0, une seule offre payante).
- Price mensuel du tarif applicable absent : « Bientôt disponible », aucun bouton, aucune erreur.
- Essai terminé sans carte (`paused`) : bouton « Reprendre mon abonnement », propriétaire seulement, prélèvement immédiat. Aucun droit écrit hors webhook.
- Avant ce prélèvement, la page affiche le tarif et la périodicité lus chez Stripe ; sans eux, pas de bouton (ligne absente de l'aperçu validé, à relire).
- Résiliation programmée : reprise refusée. Facture déjà ouverte : renvoi vers sa page de paiement, jamais de second prélèvement.
- Prospects : `full`, `read_only` (droit absent et au moins un prospect) ou `locked`. En lecture seule : liste, fiche et contacts directs ; aucune écriture, pas d'export. Lien « Voir mon abonnement » sur la liste seulement.

### N3 — Lifetime et BUSINESS
Aucun changement de droits ni de facturation. Clément lance les requêtes en lecture seule 1 à 4 de `docs/lots/PERF-decisions.md` §2.
Résultat attendu : aucune ligne modifiée par ce lot ; Lifetime sans crédit SMS mensuel ; BUSINESS non Lifetime avec droits et 30 SMS par mois inchangés ;
aucune allocation Lifetime active sans `billingMode = lifetime`.
