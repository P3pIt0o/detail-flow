# L120 — Statistiques de visite des sites : vérifier et corriger les chiffres

Risque : moyen (comptage des visites ; aucune donnée personnelle ajoutée, aucune migration attendue).
Demande de Clément (28/11) : « vérifier que les statistiques de visite des sites des tenants et des sites personnalisés sont justes, j'ai un doute ».

## Défauts déjà repérés à la lecture du code (à confirmer par des tests, puis corriger)
1. **Pages servies sous `/p/<slug>` jamais comptées** : `components/site/site-tracker.tsx` envoie `/api/track` sans le tenant, sauf si
   `?tenant=` est dans l'URL. Sous `/p/<slug>`, le middleware a réécrit le chemin (tenant porté par le chemin) : l'appel `/api/track` arrive sans
   tenant, la route journalise `tenant_unresolved` et ne compte rien. Concerne les sites sur mesure sans domaine propre, l'intégration (embed) et
   tous les liens `/p/…`. **Correction attendue** : le layout `(site)` passe au tracker l'identifiant public du tenant résolu côté serveur, et le
   tracker l'ajoute toujours à l'appel. Le companyId reste résolu côté serveur, le navigateur ne choisit jamais l'entreprise.
2. **Visites du detailer lui-même** : il ouvre son site (« Voir mon site », aperçu dans l'admin, tests) et elles sont comptées. **Correction** :
   ne pas compter un visiteur connecté membre de l'entreprise (vérification côté serveur dans /api/track), ni l'aperçu affiché dans l'admin.
3. **Déploiements Preview de Vercel** : vérifier qu'ils n'écrivent pas dans les statistiques de production. Si c'est le cas, ne rien compter quand
   `VERCEL_ENV !== "production"`.
4. **Libellés** : l'accueil admin affiche « N visites sur 30 jours ». Vérifier ce qui est additionné (`pageViews` = pages vues, ou
   `uniqueVisitors` = visiteurs uniques par jour) et écrire le bon mot. Un visiteur unique le même jour n'est compté qu'une fois ; sur 30 jours,
   c'est la somme des visiteurs uniques de chaque jour. Le dire simplement si c'est affiché.
5. **Sites sur domaine personnalisé** (Cleanyzer, Spirit ACS, JustClean…) : confirmer par un test que l'hôte personnalisé résout bien le tenant pour
   `/api/track`, y compris sur `www.` et sans `www.`.
6. **Robots** : garder le filtre actuel. Ajouter les robots des aperçus de liens les plus courants s'ils manquent (WhatsApp, Telegram, Slack,
   Discord, Applebot, Googlebot…).

## Vérification attendue dans le rapport
Un tableau par type de site : standard sous-domaine, standard `?tenant=`, `/p/<slug>`, sur mesure avec domaine, sur mesure sans domaine, embed.
Pour chacun : compté avant ? compté après ? Indiquer aussi l'ordre de grandeur des visites perdues jusqu'ici, s'il est mesurable sans données
personnelles (par exemple le nombre de lignes `tenant_unresolved` dans les journaux, si on peut les lire). Ne pas modifier les anciennes statistiques.

## Tests
Chaque type de site ci-dessus est compté, sauf le membre connecté et l'aperçu admin. Un robot n'est pas compté. Le tenant B n'est jamais crédité
d'une visite du tenant A, et un paramètre forgé ne change pas l'entreprise d'un domaine personnalisé.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
