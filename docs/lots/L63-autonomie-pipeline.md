# L63 — Pipeline autonome total : approbation auto (tous risques), PR et fusion auto, garde-fous renforcés pour les lots critiques, retour arrière

Risque : CRITIQUE (modifie le kit DFGuard et la CI ; aucune donnée, aucun prix, aucun paiement). Branche partie de `main`.
**Ce lot est approuvé par Clément lui-même (CRITIQUE L63).** Une fois fusionné, plus aucun lot n'aura besoin de lui : les lots
critiques passent aussi, avec des contrôles automatiques renforcés et une fenêtre de veto de 2 h. Aucune mention de Claude/IA dans ce qui est visible par les clients.

## Décision (Clément, 19/11/2026)
« Je veux qu'il fasse tout, pour que tout soit fait rapidement. » puis « même les lots critiques, qu'il fasse tout ». Autonomie de
bout en bout pour TOUS les lots. Clément est notifié et peut opposer un veto ; sans veto, le pipeline continue.

## État de livraison (L63b)
Une case cochée = livré dans ce lot. « Reporté à L63a » = à faire par un humain (kit, autopilot, veto, Discord). Les briques
livrées ne sont branchées à aucun orchestrateur : rien ne pousse, ne fusionne ni n'annule tout seul.

**Aucune fusion automatique n'est possible en l'état** (voulu, prudent). `smoke --strict` échoue toujours pour deux raisons :
1. Contrôle JavaScript « non configuré » : Playwright n'est pas dans `package.json`.
2. « Compte admin de démo » « non configuré » : aucun compte branché ; contrôle prévu à la main par le développeur (26/11).

La page de tenant testée est `/book/<slug>` (et non `/reservation`). `smoke.mjs` traite un domaine par appel ; pour une Preview,
passer `--expected-host <domaine canonique>`. Le build CI sans variable n'a pas pu être vérifié en local : la première
exécution CI fera foi.

## A. Approbation automatique (kit DFGuard) — reporté à L63a
- [ ] Nouveau mode `DFGUARD_AUTOPILOT=1` (variable d'environnement du serveur, absente par défaut → comportement actuel inchangé).
- [ ] En autopilot, `plan-ready` approuve automatiquement tous les lots, enregistré comme `auto` avec la raison et le risque.
- [ ] Lots faibles/moyens : approbation immédiate.
- [ ] Lots critiques : approbation automatique **après une fenêtre de veto de 2 h** : notification à Clément (résumé du plan,
  fichiers critiques, commande `veto <LOT>` à taper pour annuler). Sans veto, le lot démarre. Le pipeline traite les autres lots
  pendant l'attente.
- [ ] Exception unique : une modification du kit DFGuard lui-même (`.claude/hooks/**`, règles d'autopilot) exige toujours
  l'approbation humaine, pour que l'autopilot ne puisse jamais se désactiver ses propres garde-fous.

## B. Garde-fous automatiques des lots critiques (remplacent l'humain)
- [x] Relectures obligatoires : revue-metier, revue-securite ET verificateur doivent tous rendre OK ; 0 BLOQUANT, 0 MAJEUR.
  (Exigé par `scripts/merge-decision.mjs`.)
- [x] Isolation multi-tenant : tests tenant A / tenant B obligatoires sur tout lot touchant données, routes API ou requêtes
  (lecture et écriture refusées entre tenants). (Exigé par `scripts/merge-decision.mjs`, quel que soit le risque.)
- [ ] Migrations : rejouées d'abord sur une branche Neon de **dev** ; en prod, **branche de sauvegarde Neon créée juste avant**
  (point de restauration instantané, nom `backup-<LOT>-<date>`) ; migration idempotente ; journal de la migration dans le rapport.
  Une migration destructive (DROP, suppression de colonne/table, DELETE massif) ajoute une seconde fenêtre de veto de 2 h juste
  avant son exécution en prod. (Non livré, reporté à L63a : les migrations restent manuelles et tout lot avec migration est
  refusé à la fusion automatique.)
- [ ] Stripe : modifications de code autorisées et testées en mode test ; aucune opération live sur le compte Stripe (remboursement,
  changement de prix, suppression d'abonnement) par l'agent. (Non livré : règle existante, rien d'ajouté par ce lot.)
- [x] Secrets : jamais affichés, jamais commités ; lus uniquement depuis l'environnement du serveur.

## C. PR et fusion automatiques
- [ ] Après `done` : push de la branche, ouverture de la PR (`gh pr create`) avec le rapport du lot en description. (Reporté à L63a.)
- [ ] Fusion automatique (squash) si : CI GitHub verte (typecheck sans nouvelle erreur, tests sans nouvel échec, build), contrôle de
  la Preview Vercel OK (D), et pour les lots critiques les 3 relectures OK. Sinon la PR reste ouverte et Clément est notifié.
  (Seul le script de décision est livré ; la fusion est reportée à L63a.)
  Le script refuse aussi tout lot qui modifie un garde-fou (`.claude/**`, `CLAUDE.md`, `.github/**`, scripts de décision,
  de contrôle et de CI, `tests/known-failures.json`, `package.json`, `tsconfig.json`, `vitest.config.ts`).
- [x] Workflow GitHub Actions `ci.yml` s'il n'existe pas : install, typecheck (comparé à la baseline), tests, build.

## D. Contrôles automatiques et retour arrière
- [ ] Script `scripts/smoke.mjs <url>` : pages clés en 200 (accueil DetailFlow, `/reservation` d'un tenant de démo, cleanyzer.fr,
  spiritacs.com, leurs `sitemap.xml` limités à leur domaine, connexion admin de démo), aucune erreur JS bloquante (Playwright).
  (Partiel : accueil, robots, sitemap et `/book/<slug>` ; connexion admin et Playwright non livrés.)
- [ ] Avant fusion : `smoke` sur l'URL de Preview. Après déploiement production : `smoke` sur la prod ; en cas d'échec :
  `git revert` du commit de fusion + push sur main (redéploiement Vercel) + notification ; si une migration a eu lieu, indiquer la
  branche de sauvegarde Neon à restaurer. Jamais de `push --force`. (Seul le plan de retour arrière et la notification sont
  livrés ; l'enchaînement est reporté à L63a.)

## E. Notifications et rapport
- [x] `scripts/notify.mjs` : envoi via ntfy (`NTFY_TOPIC`), titre + texte court + lien PR.
- [ ] Un message par lot (fusionné / en veto / bloqué + raison), un message avant chaque fenêtre de veto, un récapitulatif de nuit.
  (Reporté à L63a.)
- [ ] Commande `veto <LOT>` (depuis Termux) : annule l'approbation automatique ou la migration en attente. (Reporté à L63a.)

## F. Toujours interdit
- `push --force`, accès en écriture à la base de prod hors migration encadrée (B), opérations live Stripe, modification de
  l'autopilot ou du kit sans approbation humaine, affichage de secrets.

## G. Approbation et veto depuis Discord (Apollon) — ajouté le 21/11/2026 — reporté à L63a
- [ ] Le bot Apollon (identifiant Discord de Clément vérifié, liste d'autorisation) peut transmettre une approbation humaine :
  `approuve Lxx` pour un lot faible ou moyen, `CRITIQUE Lxx` pour un lot critique. Elle est enregistrée comme approbation
  humaine de source `discord` (date, identifiant), avec le même effet qu'une approbation tapée au terminal.
- [ ] `veto Lxx` depuis Discord annule une approbation automatique ou une migration en attente (même effet que la commande Termux).
- [ ] Le canal Discord ne peut jamais approuver une modification du kit DFGuard lui-même (`.claude/hooks/**`) : terminal uniquement.
- [ ] Le superviseur d'Apollon (`~/.config/apollon/superviseur.sh`) appelle ce mécanisme au lieu de demander le terminal.
- [ ] C6 Approbation Discord acceptée seulement pour l'identifiant autorisé ; refusée pour un autre ; refusée pour un lot qui modifie le kit (tests). (Reporté à L63a.)

## Critères d'acceptation
- [ ] C1 Sans `DFGUARD_AUTOPILOT` : comportement identique à aujourd'hui (tests du kit). (Reporté à L63a.)
- [ ] C2 Autopilot : lot moyen approuvé `auto` immédiatement ; lot critique approuvé après 2 h sans veto ; `veto` annule ; lot
  modifiant le kit jamais auto-approuvé (tests). (Reporté à L63a.)
- [x] C2b Lot critique : fusion refusée si une des 3 relectures n'est pas OK ou si les tests d'isolation manquent (tests).
- [ ] C2c Migration prod : branche de sauvegarde Neon créée avant, veto supplémentaire si destructive (test du script).
  (Reporté à L63a ; en attendant, tout lot avec migration est refusé à la fusion automatique.)
- [x] C3 Fusion refusée si CI rouge ou smoke KO (test du script de décision).
- [x] C4 Échec du smoke prod → revert préparé et notification (test avec URL simulée).
- [x] C5 Pas plus de tests en échec ni d'erreurs TypeScript qu'avant.

## Après fusion (Clément)
Valable seulement une fois L63a livré : d'ici là, `DFGUARD_AUTOPILOT` n'a aucun effet.
Ajouter les secrets du serveur (`GH_TOKEN`, `NTFY_TOPIC`, accès Neon pour créer les branches de sauvegarde et migrer), activer
`DFGUARD_AUTOPILOT=1` sur le serveur uniquement.

## Décisions (prises par Apollon le 22/11/2026 : toutes les recommandations ci-dessous sont ACCEPTÉES)
Ne pas redemander ces décisions. Appliquer chaque « Reco ». Ce qui touche .claude/hooks/** ou la garde reste hors de ce lot.
**Décisions qui manquent**
1. **Branche :** Clément lance `git switch -c lot/L63-autonomie-pipeline`, puis relance `/lot L63`. C'est le seul moyen de continuer.
2. **Qui écrit le kit :** je recommande de découper en L63a, que Clément ou un humain implémente dans son terminal (kit `.claude/hooks/**`, autopilot, veto, Discord), et L63b, que je fais (`scripts/smoke.mjs`, `scripts/notify.mjs`, `ci.yml`, script de décision de fusion, tests).
3. **Règle 6 du `CLAUDE.md` du dépôt :** je recommande de la réécrire à la main pour autoriser le push et la fusion uniquement quand `DFGUARD_AUTOPILOT=1`. Sans cela, la partie C est bloquée par la garde.
4. **Approbation Discord des lots critiques (`CRITIQUE Lxx`) :** je recommande de la garder, mais seulement avec l'identifiant Discord autorisé, un enregistrement horodaté et un refus pour tout lot touchant le kit (critère C6).
5. **Migrations en prod par l'agent :** la fiche promet une branche de sauvegarde Neon avant chaque migration. Je recommande de reporter cette partie, car elle demande un accès Neon en écriture côté serveur. L'autopilot ferait d'abord le PR, la fusion et le smoke, et les migrations resteraient manuelles au début.
6. **Smoke de production :** `smoke.mjs` doit viser des URL publiques en lecture seule, avec un compte de démo dédié. Je recommande de confirmer quel tenant de démo et quel compte admin de démo servent.
7. **Le `ci.yml` actuel ne fait pas de build :** je recommande d'ajouter un job `pnpm build` sans secret, pour respecter la décision du 02/11 selon laquelle une PR ne reçoit aucune adresse de base.

Une fois la branche créée, je relance l'audit et j'écris le plan jusqu'à `plan-ready`. Il faudra trancher le découpage de la décision 2 avant que je liste les fichiers.

Pour chaque lot qui te va : node .claude/hooks/dfguard.mjs approve <LOT>

## Décision de Clément (25/11/2026)
applique la correction demandée par la relecture métier, puis relance la relecture.
Ne pas redemander cette décision.

## Décision de Clément (25/11/2026)
applique la correction demandée par la relecture métier, puis relance la relecture
Ne pas redemander cette décision.

## Décision de Clément (26/11/2026)
applique la correction demandée par la relecture métier, puis relance la relecture.
Ne pas redemander cette décision.

## Décision de Clément (26/11)
Appliquer la correction demandée par la relecture métier (sans élargir le lot), verify, puis relancer et ENREGISTRER la relecture (lot.mjs review). Le contrôle du compte admin de démo sur la base de test sera fait par le développeur : ne pas bloquer dessus, le signaler dans le rapport.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
