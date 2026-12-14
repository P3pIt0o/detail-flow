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

## Décisions prises par délégation (14/12) — elles remplacent « À faire » (Performance)
- Offre unique ; aucun nouveau prix, quota, remise ni durée d'essai. Aucune migration, aucune variable nouvelle.
- SMS : libellé et essai inchangés ; complément N4-B sans objet (FREE = 0, une seule offre payante).
- Sans Price mensuel du tarif applicable : « Bientôt disponible », aucun bouton, aucune erreur, pas de fenêtre « offre de lancement ».
- Abonnement en pause : « Reprendre mon abonnement » (propriétaire, moyen de paiement requis), tarif affiché avant le bouton, prélèvement immédiat. Droits rendus uniquement par le webhook.
- Prospects après retour à Essentiel : lecture seule (consultation et contacts directs), écritures refusées, pas d'export.
- Lifetime et BUSINESS : rien ne change. À lancer par Clément, en lecture seule : requêtes 1 à 4 de `PERF-decisions.md` §2. Résultat attendu : aucune ligne modifiée par ce lot ; Lifetime sans crédit SMS mensuel ; BUSINESS non Lifetime avec droits et 30 SMS/mois inchangés ; aucune allocation Lifetime active sans `billingMode lifetime`.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
