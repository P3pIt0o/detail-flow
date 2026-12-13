# L169 — « Le conseil de la semaine » par e-mail (ticket DetailFlow) et e-mails de campagne

Base : L109 (lot empilé : réutilise destinataires, désinscription, webhook Resend et le modèle « ticket » de L109)
Risque : critique (envois de masse).
Demande de Clément (11/12/2026) : un e-mail par semaine avec un thème (« le conseil de la semaine »…), pragmatique, qui donne envie de venir sur la
plateforme, qui cite Flow (« Flow s'occupe de ça ») et finit par « Flow vous fait gagner tant de temps » ; des thèmes de conseils de detailer pris dans
la base des conversations Vista ; en plus des nouveautés et d'un e-mail de campagne DetailFlow. Aperçu : `docs/lots/apercus/L168-L169-fiches-clients-relances.html`
(écran 4 et plan d'envoi).

## 1. L'e-mail du jeudi
- Même modèle visuel que le ticket des nouveautés (L109, `docs/lots/apercus/L109-ticket-nouveautes.html`) : « Le conseil de la semaine, tiré du terrain »,
  CONSEIL N° xxx, date, POUR : nom de l'entreprise.
- Bloc 01 **LE CONSEIL** : un titre court affirmé + 2 à 3 phrases concrètes. Bloc 02 **FLOW S'OCCUPE DE ÇA** : ce que Flow fait réellement à sa place sur ce
  sujet, avec « Où : Plus › … » (chemin réel dans l'admin) et un bouton qui y mène. Ligne « Temps passé de votre côté : 0 min ». Fin du ticket :
  **« FLOW VOUS FAIT GAGNER TANT DE TEMPS »**. Vouvoiement (comme les nouveautés). Désinscription en un clic.
- Si le conseil touche une question technique, on peut ajouter « Une question sur un produit ou une technique ? Demandez à Flow dans votre espace »
  **seulement si** Flow répond réellement à ce genre de question dans l'admin (vérifier dans `lib/flow`) ; sinon ne rien dire. Jamais « Flow sait tout ».
- Envoi le **jeudi à 10 h** (heure de Paris), à tous les comptes abonnés (mêmes destinataires « comptes » que L109 ; pas les prospects sans accord).

## 2. Les conseils (contenu)
- Source : la banque déjà dans le produit, tirée des conversations Vista anonymisées : `lib/flow/packs/detailing/conseils-techniques.json` (29 conseils)
  et, pour le business, `apollon/lots/L121-medias/conseils-prospection.json` si elle est dans le dépôt (sinon les conseils business déjà dans le pack).
- Nouveau fichier de pack `conseils-semaine.json` : **au moins 12 semaines d'avance**, chaque entrée = conseil reformulé (jamais une citation d'un membre,
  aucun nom, aucun chiffre présenté comme statistique) + fonction Flow associée **qui existe déjà** (vérifiée dans le code, chemin d'écran exact). Pas de
  fonction Flow correspondante → choisir un autre conseil. Alterner technique / business / organisation ; jamais deux semaines de suite le même thème.
- Exemple validé dans l'aperçu : « Diluer juste, c'est de la trésorerie » + suivi de la consommation de produits (L142).
- Jamais deux fois le même conseil au même compte. Stock épuisé → aucun envoi et alerte dans Super-admin › Nouveautés.
- Texte relu avec les règles de rédaction DetailFlow : aucun emoji, aucune mention d'IA, aucune tournure creuse.

## 3. Calendrier et e-mails de campagne
- Calendrier : **mardi** nouveautés (L109 : celle de cette semaine, puis la semaine prochaine, puis à chaque nouveauté), **jeudi** conseil de la semaine,
  relances L168 en semaine. Au plus 2 e-mails « collectifs » par semaine et par adresse.
- **E-mail de campagne** : dans Super-admin › Nouveautés, un type « Campagne » (objet, texte, bouton, date d'envoi) envoyé une seule fois à la date
  choisie, avec le même ticket, la même désinscription et les mêmes limites. Sujet et texte écrits par Clément (ou proposés puis validés) : rien d'inventé.
- Super-admin › Nouveautés : aperçu du prochain conseil et de la prochaine campagne, historique des envois (envoyés, ouverts, désinscriptions).

## Tests exigés
Choix du conseil (jamais deux fois, pas deux thèmes identiques d'affilée, stock vide = rien), jour et heure d'envoi, limites hebdomadaires, désinscrit /
rebond = aucun envoi, idempotence du cron, campagne envoyée une seule fois, chaque fonction Flow citée existe (test qui vérifie le chemin d'écran).

## Pour les clients
- Chaque mardi, un conseil de terrain par e-mail, et ce que Flow fait à votre place sur ce sujet quand il le peut.

## Décision du 11/12/2026, 11 h 20 (remplace ce qui est contraire ci-dessus)
Clément veut **un seul ticket DetailFlow par semaine** : le conseil n'a plus d'envoi séparé le jeudi. Le conseil de la semaine devient la section
« 01 ASTUCE TERRAIN » du ticket du **mardi 10 h** (L109), suivie de « 02 CODE PARTENAIRE » (offres actives de la boutique) et « 03 NOUVEAUTÉS ». Le
ticket part même sans nouveauté. Garder le stock de 12 semaines, la règle « Flow s'occupe de ça » (comptes seulement) et les tests ; supprimer l'envoi
du jeudi. L174 ajoute les inscrits publics (detailflow.fr/ticket).

## Décisions (11/12/2026, 23 h 50 — contrôle, après 3 vérifications en échec)
Les 8 échecs de la dernière vérification sont tous dans 3 fichiers de tests sur PostgreSQL en mémoire (PGlite) qui ne font pas partie du lot :
`tests/cleanyzer-catalog-import.test.ts`, `tests/l19-migration.test.ts`, `tests/publication-migration.test.ts`. Ils passent sur `main` (L67 fusionné
avec tous les tests). Avant tout autre travail :
1. Lance ces 3 fichiers seuls (`pnpm exec vitest run <fichier>`), sur la branche du lot.
2. S'ils échouent : la cause est dans ton lot. Compare avec `main` ce que ton lot change dans ce qu'ils chargent (`scripts/*.sql`,
   `scripts/cleanyzer-catalog-import.mjs`, `vitest.config.*`, `package.json`, `pnpm-lock.yaml`, fichiers de configuration ou de setup des tests) et corrige
   ton code. Ne modifie ni n'affaiblis aucun de ces 3 tests.
3. S'ils passent seuls : c'est la charge du PC pendant la vérification complète. Ne change rien à ces tests ; écris-le dans le rapport et arrête la passe.
4. Committe la modification restée non committée (sauf `docs/lots/*-medias`, ignorés par git).
5. Les 2 alertes « update sans filtre companyId » sur `newsletterScheduledCampaigns` : si la table est propre à la plateforme (sans `companyId`), dis-le
   en commentaire au-dessus de la requête ; sinon ajoute le filtre.

## Décisions prises par délégation (13/12/2026) — à relire par Clément
Écarts avec les sections 1 et 2 ci-dessus, pris au titre de la délégation du 26/11 (non validés par Clément à ce jour) :
- **Conseils sans fonction Flow** : 9 des 12 entrées (C03, C05 à C12) partent sans bloc « Flow s'occupe de ça » ni phrase de fin. La règle « choisir un
  autre conseil » ne permettait pas de tenir 12 semaines sans inventer une fonction.
- **« Temps passé de votre côté : 0 min »** : affiché seulement quand il ne reste rien à faire au pro (`zeroMin`). Aucune des entrées actuelles n'est dans
  ce cas (saisie ou validation nécessaire), la ligne n'apparaît donc pas.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
