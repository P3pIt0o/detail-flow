# L101 — Facturation annuelle des abonnements (reprise de L3, décisions prises le 27/11)

Risque : critique (Stripe Billing). Après L89. Fiche de référence : `docs/lots/L3-facturation-annuelle.md`.

> **Remplacé** : le premier bloc de décisions (dont les prix annuels 199 / 349 / 599 €) et la section « À faire » ci-dessous ne sont plus à
> appliquer. Voir « Décision de Clément (27/11/2026) » et « Décision de Clément (06/12 21:22) » en fin de fiche : un seul prix annuel,
> 390 €/an, et un périmètre limité au rappel 15 jours avant l'échéance et aux règles de résiliation.

Clément a délégué les décisions (27/11 : « je te laisse prendre les meilleures décisions »). **Décisions retenues** (à reporter dans la fiche L3) :
- Prix annuel = 10 × le mensuel (« 2 mois offerts », −17 %) : Indépendant **199 €/an**, Performance **349 €/an**, Équipe **599 €/an**, même convention
  HT/TTC que les prix mensuels affichés aujourd'hui. Montants en centimes dérivés de `monthlyPriceCents` × 10 dans `plans.ts` (une seule source).
- Annuel proposé pour toutes les offres payantes ; Price IDs annuels en variables d'env (`STRIPE_PRICE_*_YEARLY`, documentées), offre annuelle masquée si la
  variable manque.
- Passage mensuel → annuel : autorisé à tout moment (prorata Stripe). Annuel → mensuel : à l'échéance seulement.
- Remise de fidélité existante : **non cumulable** avec l'annuel (elle reste sur le mensuel). Promotion de lancement : aucune n'existe, rien à cumuler.
- Essai : inchangé (même règle d'essai avant le premier prélèvement, mensuel ou annuel).
- Résiliation en cours d'année : pas de remboursement au prorata, accès jusqu'à la fin de la période payée. E-mail de rappel 15 jours avant le
  renouvellement annuel.
- Page tarifs : bascule « Mensuel / Annuel (2 mois offerts) », mensuel affiché par défaut.

## À faire
Cases à cocher « Réussite » de la fiche L3 (Checkout, webhook, Price absent, prix affiché = prix facturé) + tests fidélité non appliquée à l'annuel,
passage mensuel → annuel, rappel 15 jours. Aperçu : page tarifs avec la bascule (téléphone).

## Décision de Clément (27/11/2026)
Une seule offre payante à 39 €/mois tout compris (lot L112) : **un seul prix annuel, 390 €/an**. Les prix annuels 199 / 349 / 599 € ci-dessus sont
abandonnés. Si L112 a déjà mis en place l'annuel, ce lot se limite au rappel 15 jours avant l'échéance et aux règles de résiliation.
Ne pas redemander cette décision.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décision de Clément (06/12 21:22) — tranchée par Apollon par délégation
Corriger dans les fichiers du plan : n'envoyer aucun rappel si l'abonnement Stripe a un `pending_update` ou un `schedule` (avec un test), et remplacer le test par regex du cron par un test d'exécution avec mocks prouvant qu'une panne du rappel n'interrompt pas le cron. Garder le montant sans mention HT ni TTC et le texte actuel de l'article 4, sans toucher au portail Stripe par le code : noter dans le rapport que Clément doit confirmer avant fusion que le portail résilie en fin de période, sans remboursement. Ne pas contourner la garde : la correction attend que le lot soit rouvert par la voie prévue (par Clément si nécessaire), et il ne doit pas être fusionné d'ici là.
