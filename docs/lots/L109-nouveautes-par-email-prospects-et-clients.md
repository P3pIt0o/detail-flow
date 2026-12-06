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

## Pour les clients
Rien à annoncer.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décision de Clément (06/12 12:36) — tranchée par Apollon par délégation
La fiche L109 (décisions du 28/11) et le plan approuvé tranchent déjà les trois points, donc ne les rouvrez pas.

1. **Ordre du premier e-mail :** gardez L82, L123, L115, L75, dans cet ordre. Ce sont les quatre nouveautés fusionnées les plus utiles des 30 derniers jours. L'aperçu `L109.apercu.html` doit afficher exactement cette liste.
2. **Seuil de plaintes :** arrêt automatique au-delà de 0,1 %. Le code doit comparer avec `>` et non `>=`. Il n'y a pas de minimum d'envois : 1 plainte pour 1 000 envois ne suspend pas, 1 pour 999 suspend.
3. **Fiches sans section « Pour les clients » :** seuls les lots fusionnés sur main sont annoncés. Les fiches sans la section ne sont pas annoncées et on ne leur ajoute rien. Le test des fiches exige la section seulement pour L109, L113 et les lots ≥ L151, hors les sous-lots L1251, L1263 et L1391 à L1393. La fiche L109 doit contenir « Rien à annoncer. ».
