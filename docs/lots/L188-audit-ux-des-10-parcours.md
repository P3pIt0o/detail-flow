# L188 — Audit UX mobile des 10 parcours les plus fréquents, puis corrections rapides

Risque : faible (aucune donnée de production ; données de démonstration en local). Accord de Clément (13/12/2026, 11 h 41 : « oui aussi pour la
plateforme »).

## Méthode
- Application lancée en local avec les données de démonstration (seed), compte de test du seed, téléphone 390 × 844 (Playwright) et ordinateur 1440.
- Les 10 parcours : voir le prochain rendez-vous ; créer un rendez-vous ; terminer une prestation et encaisser ; envoyer un devis ; répondre à une
  demande de réservation ; modifier une prestation et son prix ; ajouter une fiche client ; consulter le chiffre de la semaine ; réserver côté client
  final (page publique) ; régler l'acompte (après L185).
- Pour chacun : nombre de touchers, écrans traversés, attentes (> 300 ms), textes ambigus, cibles < 44 px, contraste < 4,5:1, erreurs sans solution,
  éléments qui se chevauchent. Référence : `docs/design/DESIGN.md` (L180) et les règles « 3 touchers maximum, actions principales en bas, aucun jargon,
  un écran = une question ».
- Livrable 1 : `docs/ux/audit-13-12.md` (tableau des 10 parcours, captures avant) + `docs/ux/audit-13-12.html` (planche des captures).
- Livrable 2 : corrections « rapides » dans ce lot (textes, tailles, ordre des boutons, chevauchements, états vides, messages d'erreur) — rien qui change
  un prix, un droit de formule ou la logique métier. Captures après.
- Ce qui demande plus qu'une correction rapide → une fiche de lot proposée par parcours dans `docs/lots/` (statut « à valider »), avec son aperçu.

## Règles
Vouvoiement, aucun emoji, aucun texte de vente nouveau. Tenants : aucune requête nouvelle sans `companyId` de `requireCompanyMember()`. Tests existants
verts ; nouveaux tests seulement si une logique change.

## Pour les clients
Rien à annoncer avant les corrections ; ensuite, une nouveauté « Plus simple sur téléphone » si les changements sont visibles.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décision de Clément (16/12 01:06) — tranchée par Apollon par délégation
Option A : faites un audit statique du code pour les 10 parcours. Lisez les composants et les pages, et vérifiez les cibles de moins de 44 px, les contrastes calculables, les textes ambigus, le nombre de touchers, les états vides et les messages d'erreur. Corrigez seulement ce qui est rapide (textes, tailles, ordre des boutons). Écrivez `docs/ux/audit-13-12.md` avec la mention « audit statique, sans captures » (pas de planche HTML, pas de captures avant/après). Notez sous « Décisions prises par délégation » que les mesures de temps d'attente et les chevauchements visuels restent à confirmer par Clément avec des captures, puis proposez une fiche de lot « à valider » pour ces captures.

Je n'ai relu que la fiche : `.lot-state/L188.plan.md` n'existe pas et je n'ai pas ouvert les autres fichiers de `.lot-state/`. Le risque de l'option A est de manquer des défauts qui ne se voient qu'à l'écran.
