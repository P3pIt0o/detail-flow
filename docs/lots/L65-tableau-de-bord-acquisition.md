# L65 — Tableau de bord d'acquisition (réservé à Clément)

Risque : MOYEN (lecture seule de données agrégées de tous les tenants ; accès réservé au super-administrateur ; aucune
écriture, aucun prix, aucun paiement modifié). Branche partie de `main`. **Aperçu OBLIGATOIRE** en 1440 px et 390 px.
Aucune mention de Claude/IA.

## Besoin (Clément, 20/11/2026)
Voir d'un coup d'œil si DetailFlow gagne des clients et qui relancer, pour que le bras droit (agent Acquisition) prépare
les relances.

## Décisions
- [x] Page réservée au super-administrateur, en réutilisant le mécanisme d'accès super-admin existant (le plan le cite) ;
  sinon 404. Jamais visible par un tenant.
- [x] Indicateurs (par semaine, 12 dernières semaines) : inscriptions ; pages configurées (≥ 1 prestation et des horaires) ;
  tenants avec une 1re réservation ; tenants actifs sur 30 jours (≥ 1 réservation ou connexion admin) ; tenants par formule
  (Essentiel / Indépendant / Performance / Équipe / Fondateur).
- [x] Liste « À relancer » : inscrits depuis plus de 3 jours sans page configurée, et tenants sans activité depuis 30 jours :
  nom de l'entreprise, date d'inscription, étape atteinte, e-mail du compte (déjà connu de DetailFlow). Bouton « Copier ».
- [x] Export JSON en lecture seule protégé par un jeton serveur (variable d'environnement, jamais affichée), pour que le
  bras droit lise les chiffres ; pas d'export des clients finaux des detailers.
- [x] Aucune modification de données ; requêtes agrégées, sans boucle par tenant (budget Neon).

## Critères d'acceptation
- [ ] C1 Un compte non super-admin reçoit 404 sur la page et l'export (tests).
- [ ] C2 Les indicateurs correspondent à un jeu de données de test (tests).
- [ ] C3 Export sans jeton → 401 ; aucune donnée des clients finaux (tests).
- [ ] C4 Pas plus de tests en échec ni d'erreurs TypeScript qu'avant.

## Après fusion (Clément)
Ajouter la variable du jeton dans Vercel et sur la machine du bras droit (jamais dans Git).

## Décisions (prises par Apollon le 22/11/2026 : toutes les recommandations ci-dessous sont ACCEPTÉES)
Ne pas redemander ces décisions. Appliquer chaque « Reco ». Ce qui touche .claude/hooks/** ou la garde reste hors de ce lot.
**Décisions qui manquent, avec ma recommandation**
1. **Auth de l'export par jeton.** Le middleware ou la garde de session bloque peut-être `/api`. Recommandation : route `app/api/acquisition-export/route.ts`, comparaison du jeton en temps constant, variable `ACQUISITION_EXPORT_TOKEN`, 401 si elle est absente ou fausse. Pour la page, le super-admin existant suffit.
2. **« Connexion admin » pour les tenants actifs.** Il n'y a pas de champ « dernière connexion ». Recommandation : `session.createdAt` des membres du tenant, avec ce que `session` conserve réellement. Les sessions expirées peuvent être purgées, donc le chiffre est approximatif. Sans migration, on ne fait pas mieux.
3. **Définition de « page configurée ».** La fiche dit au moins une prestation et des horaires. Recommandation : au moins un `services` actif et au moins une ligne `businessHours` ouverte.
4. **Libellés des formules.** Le mot « Fondateur » est à faire correspondre aux plans de `lib/licensing/registry.ts`. Recommandation : `lib/pricing/plans.ts` fait foi, et les valeurs inconnues vont dans « Autre ».
5. **E-mail du compte.** Recommandation : celui du propriétaire (`company_members.role = OWNER`, le plus ancien). Il est affiché uniquement sur la page et dans l'export, jamais dans les logs.
6. **Bouton « Copier ».** Recommandation : un texte par ligne (entreprise, date, étape, e-mail), sans message de relance rédigé. Les textes commerciaux restent à Clément.

Pour chaque lot qui te va : node .claude/hooks/dfguard.mjs approve <LOT>

## Décision de Clément (22/11/2026)
29 € par mois
Ne pas redemander cette décision.

## Décision de Clément (22/11/2026)
ignorer la ligne « 29 € par mois », c'était un exemple, aucune décision de prix dans ce lot
Ne pas redemander cette décision.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
