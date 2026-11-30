# L125 — Flow : questionnaire d'accueil, autorisations et plan de prospection

Risque : moyen (nouvelle table additive, écrans admin ; aucun paiement, aucun envoi automatique de message dans ce lot).
Décision de Clément (29/11, 5 h 40, priorité n° 1) : l'assistant de DetailFlow s'appelle **Flow**. Il doit être proactif, s'occuper de tout,
et mettre en avant l'automatisation et la **prospection automatique**, surtout pour ceux qui démarrent. Inclus dans l'essai gratuit.

## Décisions (déjà tranchées, ne pas reposer la question)
- Nom affiché : « Flow ». Il tutoie ? Non : vouvoiement partout, ton simple et direct.
- Pas de nouvelle entrée de menu principal : un bloc « Flow » en haut de l'écran Aujourd'hui + une page `/admin/flow` ouverte depuis ce bloc
  et depuis « Plus ».
- Inclus dans l'essai gratuit et dans l'offre unique tout compris à 39 €/mois (L112) ; aucun contrôle de plan dans ce lot. Rendu « waouh » attendu : moderne, rapide, animations soignées (charte existante). Décision de Clément (29/11, 6 h) : plus tard, deux formules — 39 € sans Flow, et une formule « avec Flow » plus chère (prix décidé par Clément après les premiers clients). Le code prévoit un droit `flow` (registre des droits) ouvert à tous pour l'instant.
- Aucune IA externe dans ce lot : les propositions viennent de règles simples (le lot L127 branchera la rédaction par IA).

## À faire
1. **Questionnaire d'accueil (première connexion, puis modifiable dans /admin/flow)** — 4 écrans, un écran = une question, valeurs pré-cochées :
   - « Où en êtes-vous ? » : je démarre (moins de 6 mois) / j'ai déjà des clients réguliers / je veux grossir (équipe, 2e véhicule).
   - « Qu'est-ce qui vous freine le plus ? » (plusieurs choix) : trouver des clients, fixer mes prix, les clients qui ne viennent pas,
     le temps passé sur le téléphone et les messages, les avis Google, l'administratif (factures, relances).
   - « Comment voulez-vous trouver vos clients ? » (plusieurs choix, Flow coche ceux qui conviennent au profil) :
     garages, loueurs et concessions autour de moi ; entreprises avec des véhicules de service ; ma fiche Google et les avis ;
     Instagram local ; LinkedIn ; bouche-à-oreille (parrainage, cartes cadeaux).
   - « Ce que Flow a le droit de faire » : une ligne par domaine, avec une phrase claire de ce qu'il fait et ne fait pas :
     propositions (toujours actif), relances et rappels clients, prospection (préparer les cibles et les messages), avis Google,
     e-mails de prospection (« bientôt : Flow ne lira qu'une adresse ou un dossier réservé à la prospection, jamais le reste de votre boîte »),
     réseaux sociaux (« bientôt »). Par défaut : propositions + prospection actifs, le reste désactivé.
2. **Table `flow_profiles`** (migration additive `scripts/flow-profiles-migration.sql`, IF NOT EXISTS) : companyId (unique), stage, blockers (text[]),
   channels (text[]), permissions (jsonb), answeredAt, updatedAt. Lecture/écriture uniquement via requireCompanyMember().
3. **Plan de prospection de la semaine** (page /admin/flow, section « Cette semaine ») : généré par règles à partir des réponses, 3 à 5 actions
   concrètes avec un bouton chacune. Exemples : « Contactez 5 garages autour de vous » → ouvre la liste (L126) ; « Demandez un avis aux 3 derniers
   clients » → bouton ; « Mardi est vide : proposez un créneau à vos anciens clients » ; « Publiez votre dernier avant/après ».
   Chaque action : faite / plus tard / pas pour moi (mémorisé, Flow ne la repropose pas avant 2 semaines).
4. **Bloc Flow sur Aujourd'hui** : une phrase + la prochaine action proposée + « Voir tout ». Rendu serveur, dans la requête groupée existante.
5. **Prospects pros dans le CRM existant** (`lib/leads`) : colonne additive `kind` ('particulier' par défaut, 'pro') et source `FLOW` ; libellés FR.

## Très intuitif (exigence de Clément, 29/11)
Pensé pour un detailer ou une toiletteuse sur le terrain, au téléphone, les mains occupées : une question par écran, valeurs déjà
remplies, 3 touches maximum pour toute action courante, gros boutons en bas d'écran, phrases courtes sans jargon, retour immédiat à chaque
geste, rien à paramétrer pour commencer (Flow démarre avec des réglages sensés). Chaque écran est validé sur l'aperçu avant le code.

## Réutilisable dans GroomFlow (décision de Clément, 29/11)
Flow doit pouvoir être repris tel quel dans GroomFlow (fork de DetailFlow, même cœur) :
- tout le code de Flow dans `lib/flow/` et `components/flow/`, sans mot du métier dans la logique (pas de « voiture », « detailing », « jantes »…) ;
- tout ce qui est propre au métier (textes, angles de prospection, conseils, questions fréquentes, référentiel, catégories Google) dans un
  **pack métier** : `lib/flow/packs/detailing/*` ; le reste du code ne lit que l'interface du pack (`getFlowPack()`), choisi par une constante ;
- nom, couleurs et voix de la marque via le module de marque existant (jamais « DetailFlow » en dur dans Flow) ;
- migrations additives et noms de tables neutres (`flow_*`), pour un cherry-pick sans conflit ; GroomFlow n'aura qu'à ajouter
  `lib/flow/packs/toilettage/*`.

6. **Aide spontanée de Flow** (Clément, 29/11) : un petit bouton Flow « ? » discret sur chaque écran de l'admin (coin bas, au-dessus de la barre
   d'actions, cible ≥ 44 px). Au toucher : 2 lignes qui expliquent l'écran actuel, les 3 questions les plus fréquentes sur cet écran, et
   « Faites-le pour moi » quand Flow peut le faire (ex. remplir les horaires, créer la première prestation). Flow propose aussi son aide
   de lui-même quand la personne semble bloquée : plus de 45 s sans rien faire sur un écran de réglage, même champ en erreur 2 fois, va-et-vient
   entre deux écrans, recherche sans résultat → bulle discrète « Je peux vous aider ? » (Oui / Non merci). Au plus une fois par écran et par
   jour, jamais pendant une saisie, désactivable dans /admin/flow. Textes d'aide par écran dans le pack métier (réutilisable GroomFlow).
   Si l'aide ne résout pas le problème (« Ça ne m'aide pas »), Flow propose de contacter l'équipe : boutons « Écrire sur WhatsApp » et
   « Envoyer un e-mail », avec un message prérempli (écran concerné, ce qui a été tenté, nom de l'entreprise ; aucune donnée sensible).
   Coordonnées lues depuis la configuration de marque : e-mail d'assistance DetailFlow = support@detailflow.fr (donné par Clément le 29/11, dans le module de marque), WhatsApp d'assistance = +33 6 74 21 32 85, toujours affiché au format international pour les clients suisses et belges (lien wa.me/33674213285, donné par Clément le 29/11, dans le module de marque) ; surchargeables par `SUPPORT_EMAIL` / `SUPPORT_WHATSAPP` dans `.env.example` (aucune autre valeur
   en dur) ; bouton masqué si la coordonnée est absente. Réutiliser le bouton WhatsApp existant du site s'il y en a un.

## Tests
Questionnaire : valeurs par défaut, réponses enregistrées, modifiables ; permissions par défaut ; plan généré pour chaque profil (démarre / clients
réguliers / grossir) et chaque frein ; action « pas pour moi » non reproposée avant 14 jours ; tenant B ne lit ni ne modifie le profil Flow de A ;
leads existants inchangés (kind = particulier) ; aide spontanée : déclenchée par les 4 signaux, une fois par écran et par jour, jamais pendant une saisie, désactivable.

## Décisions de Clément (29/11, 14 h 33) — réponses à la relecture métier
- Délai avant de reproposer une action : « faite » = 7 jours, « plus tard » = 1 jour, « pas pour moi » = 14 jours (les « 2 semaines » de la fiche = « pas pour moi »). Ce sont les valeurs déjà codées : aucun changement de code.
- Moins de 3 actions disponibles : Flow affiche seulement celles qui existent (2, 1, ou le message existant s'il n'y en a aucune), sans carte de remplissage ni retour anticipé d'une action mise de côté. « 3 à 5 » vaut pour la génération initiale du plan.
- Les deux MAJEURS de la revue métier sont donc tranchés par Clément : les noter ainsi dans le rapport et terminer le lot (relecture métier sur le delta si la garde la demande).

## Décision de Clément (29/11, 16 h 49) — écran 3 du questionnaire
- Le choix « Bouche-à-oreille (parrainage, cartes cadeaux) » devient « Bouche-à-oreille et recommandations » (DetailFlow n'a ni parrainage ni cartes cadeaux : ne rien laisser croire). Seul ce libellé change, dans le pack métier (`lib/flow/packs/detailing/index.ts`) ; terminer ensuite le lot.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décision de Clément (29/11/2026)
« Bouche-à-oreille et recommandations », déjà dans la fiche, termine le lot
Ne pas redemander cette décision.

## Décision de Clément (30/11 01:32) — tranchée par Apollon par délégation
J'ai lu la fiche, le plan, le code concerné et les relectures ; je rends maintenant la décision.

Je valide le report à L126 de la seule déclaration Drizzle de `kind` : gardez le code tel quel et la colonne dans la migration, puis notez dans les notes du lot et le rapport, sous « Décisions prises par délégation » (Apollon, par délégation de Clément), que cet écart au plan et au point 5 de la fiche est accepté (badge « Pro » reporté à L126), sans réécrire le plan approuvé, et relancez la relecture métier sur ce point si la garde le demande.
Les tests de base de données restent **non prouvés** : écrivez en tête du rapport et de la description de PR qu'avant toute fusion, Clément doit lancer `node .claude/hooks/dfguard.mjs check L125` avec succès, puis créer une branche Neon de sauvegarde et appliquer `scripts/flow-profiles-migration.sql` sur Preview puis en prod (obligatoire, notamment pour `flow_profiles`, et avant L126) ; cette décision ne les dispense pas et n'autorise aucun contournement si la garde bloque encore la clôture.
