# L162 — Blog : cache des images après dépublication

Risque : FAIBLE (un en-tête de cache ; aucune migration, aucun changement d'affichage). Branche partie de `main`. Pas d'aperçu : rien ne change à l'écran. Aucune mention de Claude/IA.

## Constat
- Mineur reporté de L56 (backlog n°9) : `app/api/blog-image/route.ts` sert les images publiées avec `max-age=300`. Après une dépublication, une image peut rester visible 5 minutes depuis le cache.
- L'autre mineur du même point (`request.json()` hors `try` dans `blog-upload`) est déjà corrigé.

## Décisions
- [x] Image publiée : `public, max-age=60, must-revalidate`. Pas de cache à zéro, pour ne pas solliciter la base à chaque affichage.
- [x] Brouillon : reste `private, no-store`.
- [x] Aucun changement des règles d'accès.

## Critères d'acceptation
- [ ] C1 Une image publiée est servie avec un cache de 60 secondes, en réponse 200 comme en réponse 304.
- [ ] C2 Une image dépubliée ou en brouillon répond 404 à un visiteur, et reste en `private, no-store` pour un membre de l'entreprise.
- [ ] C3 Tenant A / tenant B : un membre de B ne voit pas un brouillon de A, et une image de A demandée avec l'entreprise B répond 404.
- [ ] C4 Pas plus de tests en échec ni d'erreurs TypeScript qu'avant.

## Après fusion (Clément)
Rien à faire. Passer le point 9 du backlog dans « Fait ».

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Pour les clients
Rien à annoncer.
