# L92 — Domaine personnalisé pour la page professionnelle (Performance et Équipe)

Risque : critique (domaines, routage multi-tenant). Fonction annoncée « Prochainement » dans Performance et Équipe.

## À faire
- Feature gated `custom_domain` (BUSINESS, ENTERPRISE). Le pro saisit son domaine (ex. reservation.monentreprise.fr) ; DetailFlow l'ajoute au projet
  Vercel par l'API (jeton en variable d'env, documenté, jamais en dur), affiche les enregistrements DNS à créer avec des explications simples, vérifie
  automatiquement, puis active (HTTPS géré par Vercel).
- Routage : le domaine vérifié résout le tenant **uniquement** via une table de domaines vérifiés (jamais l'en-tête Host brut sans vérification) ;
  domaine non vérifié ou retiré → aucune donnée tenant servie. Réutiliser la logique existante des sites sur mesure (`customSiteKey`, domaines Cleanyzer,
  L50/L61 sitemaps par domaine) sans la casser : Cleanyzer, Spirit, JustClean, Rozan inchangés (tests de non-régression).
- Retour à un plan sans le droit : le domaine reste affiché 30 jours avec un avertissement puis est détaché (pas de suppression de données).
- Migration additive (`scripts/l92-domaines-migration.sql`), exécutée par Clément. Tests tenant B ne peut pas revendiquer le domaine de A.
Aperçu : écran « Domaine » (étapes, DNS à copier, état vérifié).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
