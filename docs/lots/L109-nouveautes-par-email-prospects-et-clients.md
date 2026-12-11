# L109 — « Les nouveautés DetailFlow » par e-mail aux prospects et aux comptes, le mercredi et le dimanche

Risque : critique (envois de masse, données personnelles, réputation du domaine d'envoi). Demande de Clément (27/11) : prévenir par e-mail tous ses
prospects dont il a l'adresse, et les comptes qui n'utilisent plus DetailFlow, à chaque mise à jour, le mercredi et le dimanche, sans tomber dans les spams.

## Contenu
- Source : les lots **fusionnés sur main** depuis le dernier envoi. Chaque fiche de lot reçoit une section « ## Pour les clients » (2 lignes simples, sans
  jargon, aucune mention d'IA ni d'outil interne) ; ajouter cette section aux fiches existantes encore non fusionnées et l'exiger dans les futures.
- Page publique **/nouveautes** (liste datée des nouveautés, avec captures quand il y en a) ; l'e-mail reprend 2 à 4 nouveautés et renvoie vers cette page
  et vers la connexion / l'inscription.
- E-mail sobre : objet clair et concret (« Nouveau : prenez un rendez-vous d'un simple toucher dans l'agenda »), prénom si connu, texte court, un seul
  bouton, version texte brut incluse, pas d'image lourde, aucune promesse inventée, aucun prix nouveau.
- **Rien de nouveau depuis le dernier envoi → aucun e-mail.**

## Destinataires (super-admin, rien à faire par Clément au quotidien)
- Prospects : table existante des prospects bêta (`listBetaLeads`) + import CSV dans le super-admin (e-mail, prénom, entreprise, pays, source).
- Comptes DetailFlow : propriétaires de toutes les entreprises, actives ou non.
- Statut par adresse : abonné / désinscrit / adresse en erreur (rebond définitif ou plainte → plus jamais d'envoi). Désinscription en **un clic**, sans
  connexion, respectée immédiatement.
- Règles légales (à vérifier et citer dans le plan : CNIL pour la prospection B2B par e-mail, et la loi suisse contre la concurrence déloyale) :
  professionnels français : envoi possible s'il est lié à leur métier, avec identification de l'expéditeur et désinscription ; **prospects suisses sans
  relation client : seulement s'ils ont donné leur accord** (champ « accord » de l'import) ; comptes existants : relation client.

## Ne pas tomber dans les spams
- Envoi par Resend (déjà utilisé) depuis une adresse dédiée aux nouveautés (variable d'env `NEWSLETTER_FROM`, ex. un sous-domaine `nouveautes.` du domaine)
  pour protéger les e-mails de réservation ; SPF, DKIM et DMARC de ce domaine : **liste exacte des enregistrements DNS à ajouter, écrite pour Clément**
  dans le rapport (il les ajoute chez son hébergeur DNS ; tant que ce n'est pas fait, l'envoi reste désactivé avec un message clair dans le super-admin).
- En-têtes `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (exigés par Gmail et Yahoo pour les envois en nombre).
- Montée en charge progressive (les premiers envois par petits paquets), envois étalés, rebonds et plaintes traités par le webhook Resend (signature vérifiée,
  idempotent), arrêt automatique si le taux de plaintes dépasse le seuil recommandé par Gmail.

## Envoi automatique
Tâche planifiée **mercredi et dimanche à 10 h (heure de Paris)**, ajoutée aux crons existants (respecter L81 : 2 réveils par semaine seulement), idempotente
(jamais deux envois le même jour), journal des envois dans le super-admin (date, nouveautés, envoyés, ouverts si disponible, désinscriptions). Clément
reçoit une copie de chaque envoi. Bouton « Suspendre les envois » dans le super-admin.
Migration additive (`scripts/l109-newsletter-migration.sql`), exécutée par Clément. Tests : rien de nouveau → pas d'envoi, désinscrit exclu, rebond exclu,
Suisse sans accord exclu, en-têtes présents, double déclenchement sans doublon.
Aperçu : l'e-mail (téléphone) + la page /nouveautes + l'écran super-admin.

## Précision (28/11/2026, 09 h 05 — délégation de Clément : « prends les décisions nécessaires »)
Seuil de plaintes : **0,1 %**, le taux que Gmail recommande de ne pas dépasser (0,3 % est la limite à partir de laquelle Gmail sanctionne).
L'envoi s'arrête automatiquement au-delà de 0,1 %. C'est un réglage technique de délivrabilité, pas une décision commerciale : ne pas redemander.
Les 12 fichiers de tests qui « ne se chargent plus » (l20-pglite-store, l27-*, l36, l96-requete…) : vérifier d'abord s'ils se chargent sur `main`
(`git stash; pnpm exec vitest run <fichier>`) ; s'ils échouent aussi sur main, c'est préexistant (le noter, ne pas corriger) ; sinon c'est une
régression du lot (schéma ou import modifié) à corriger.

## Décisions (28/11/2026, 15 h 35 — délégation de Clément) : les 3 points de la relecture métier
1. **Premier envoi** (aucun envoi précédent) : il reprend les 4 nouveautés fusionnées sur main les plus utiles des 30 derniers jours (sections
   « Pour les clients »), avec le même gabarit que les suivants, et renvoie vers /nouveautes. Pas d'e-mail de bienvenue ni de texte commercial à part.
2. **Seuil de plaintes : 0,1 %** (décidé le 28/11 à 9 h 05, voir plus haut) : arrêt automatique au-delà. Ne pas redemander.
3. **Lots pas encore fusionnés** : seuls les lots fusionnés sur main apparaissent dans l'e-mail et sur /nouveautes. La section « Pour les clients »
   ajoutée aux fiches non fusionnées sert seulement le jour de leur fusion ; aucune nouveauté n'est annoncée avant d'être en ligne.

## Reprise du 05/12 (Clément : « que les mails des mises à jour partent automatiquement, maintenant »)
- Lot prioritaire. Si le plan n'existe pas : rédige `.lot-state/L109.plan.md` à partir de cette fiche, puis `plan-ready L109` ; l'approbation est
  automatique (feu vert). Ne t'arrête pas en attendant une approbation qui n'existe pas encore : écris d'abord le plan.
- Si le code existe déjà sur la branche : garde-le, intègre main (`git merge origin/main`, en gardant tout ce que main a reçu), corrige les points
  restants des revues, verify, revues en delta, done.
- La migration `scripts/l109-newsletter-migration.sql` est appliquée en production par Claude (avec sauvegarde) au moment de la fusion.
- Le rapport final donne à Clément la liste exacte des enregistrements DNS (SPF, DKIM, DMARC) du sous-domaine d'envoi et le nom de la variable
  `NEWSLETTER_FROM` à créer dans Vercel : tant que ce n'est pas fait, l'envoi reste désactivé avec un message clair.

## Décisions (10/12/2026, 20 h — Clément a validé le modèle)
Elles remplacent ce qui est contraire plus haut.
- **Modèle validé : le « ticket »** (aperçu : `docs/lots/apercus/L109-ticket-nouveautes.html`, rendu `L109-ticket-nouveautes.png`). Fond bleu nuit, bords
  dentelés, police à chasse fixe pour le corps (repli `"Courier New", monospace`), logo DetailFlow, en-tête « RELEVÉ N° xxx », date, « De la part de :
  DetailFlow », « Pour : <entreprise> ». Une ligne par nouveauté : numéro sur fond bleu, nom de la rubrique, étiquette NOUVEAU ou AMÉLIORÉ, phrase
  « ce que vous pouvez faire » + « Inclus », 2 lignes « ce que ça change pour vous », ligne « Où : Plus › … », lien d'action. Bloc TOTAL
  (« N nouveautés », « Montant à payer : 0 €, tout est inclus dans votre abonnement »), un seul bouton « Ouvrir mon espace DetailFlow », désinscription
  en un clic. Couleurs et nom via `lib/brand.ts`. Aucune image lourde (icônes en SVG simple ou rien si le client e-mail ne les affiche pas), version
  texte brut incluse, vouvoiement, aucun emoji, aucune mention d'IA.
- **Premier envoi : toutes les nouveautés récentes**, pas seulement 4. Toutes les fonctionnalités utiles aux pros fusionnées sur main depuis le
  15/11/2026 (au moins : campagnes pub L100, factures conformes L107, résumé des avis L157, cartes cadeaux L74 si fusionnée, et les autres lots
  visibles côté pro de cette période). Si la liste dépasse 8 lignes, **deux tickets** (deux e-mails le même soir, à 30 minutes d'écart, « 1/2 » et
  « 2/2 »). Ensuite, uniquement ce qui a été fusionné depuis l'envoi précédent.
- **Destinataires du premier envoi : les comptes DetailFlow** (propriétaires des entreprises inscrites, actives ou non, e-mail valide, non
  désinscrits). Les prospects (import CSV, bêta) restent prévus mais ne partent pas tant que leur liste n'est pas importée.
- **Adresse d'envoi** : `NEWSLETTER_FROM` si elle existe ; sinon, **pour les seuls comptes DetailFlow** (relation client, faible volume),
  `nouveautes@` sur le domaine d'envoi déjà vérifié chez Resend (celui d'`EMAIL_FROM`). Les prospects exigent `NEWSLETTER_FROM` (sous-domaine dédié).
  Ne pas bloquer le premier envoi sur un DNS à ajouter.
- **Calendrier** : premier envoi **dès que le lot est fusionné et la migration appliquée** (le soir même si c'est avant 21 h, sinon le lendemain à
  10 h). Puis **chaque mardi à 10 h (heure de Paris)**, à partir du mardi 15/12/2026, toujours seulement s'il y a du nouveau. Le mercredi et le
  dimanche sont abandonnés.
- Clément reçoit une copie de chaque envoi. Bouton « Suspendre » et journal des envois dans le super-admin, comme prévu.

### Décidé par défaut à la reprise (à relire)
- Ticket « 2/2 » : même campagne, même ligne d'envoi par adresse ; le 2/2 est repris au passage horaire suivant, ≥ 30 min après le 1/2 (migration
  `scripts/l109-newsletter-tickets-migration.sql`, colonnes `part2SentAt` / `part2MessageId`). Pas de 2/2 pour un désinscrit, un rebond ou une plainte.
- Comptes plafonnés à 500 par jour (prospects : paliers 20/50/100/200 inchangés), 90 envois au plus par passage (limite de durée de la fonction).
- Fenêtre : mardi 10 h–18 h ; le premier envoi part n'importe quel jour de 10 h à 20 h 59, son ticket 2/2 jusqu'à 21 h 59, sinon le mardi suivant.
- Liste du premier envoi = tout `news.ts` daté du 15/11/2026 ou après (L74, L100, L107, L157 ajoutées ; chemins « Plus › … » lus dans `lib/admin/nav.ts` de main :
  la facture s'y appelle « Devis & factures », d'où l'écart avec l'aperçu). L'aperçu dit « À DIMANCHE PROCHAIN » : le ticket dit « À MARDI PROCHAIN ».
- Couleurs et nom : `lib/brand.ts` n'existe pas encore sur cette branche ; constante locale dans `template.ts`, à rebrancher après l'intégration de main.
- Les prospects exigent `NEWSLETTER_FROM` ; sans elle, ils sont écartés (la campagne se ferme sans eux).

## Pour les clients
Rien à annoncer.
