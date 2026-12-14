# L175 — Formation DetailFlow : le centre de formation gratuit des detailers (socle, parcours, boîte à outils)

Risque : critique (nouveau type de compte, données personnelles, page publique).
Demande de Clément (11/12/2026) : « créer le centre de formation DetailFlow, un logiciel qui aide à développer les entreprises de detailing, gratuit pour
tout le monde, avec énormément de ressources, inspiré de techniques des États-Unis ». Référence montrée : l'espace de formation d'un autre acteur
(parcours, manuel, classeur d'annexes et calculateurs, kit commercial, tableau de pilotage, programme 90 jours, bibliothèque). **S'en inspirer pour la
structure seulement : aucun texte, nom de module, visuel ou contenu repris.** Aperçu validé à reproduire : `docs/lots/apercus/L175-centre-de-formation.html`.

## Accès
- `detailflow.fr/formation` : page d'accueil publique (présentation + liste des ressources visibles), contenu complet après **inscription gratuite**
  (prénom, e-mail, lien de connexion par e-mail, Better Auth existant). Case non cochée « Recevoir le Ticket DetailFlow chaque semaine » qui inscrit au
  ticket (L174, même double confirmation).
- Les comptes DetailFlow existants y accèdent avec leur connexion, depuis **Plus › Formation** dans l'admin (aucune nouvelle entrée de menu principal).
- Compte « formation » distinct des entreprises : aucun accès à `/admin` ni à une entreprise ; progression stockée par utilisateur. Migration additive
  `scripts/l175-formation-migration.sql` (progression, cases cochées, réponses des calculateurs facultatives).
- Gratuit, sans limite, pour tous : aucune vérification de plan sur ce module.

## Écrans (aperçu)
1. **Accueil** : titre, « Ta prochaine étape » (bouton Continuer + barre de progression), le parcours à gauche, les ressources à droite en listes à filets.
2. **Parcours « Lancer » (90 jours)** : 13 étapes ordonnées (J1 à J90) ; chaque étape = un texte court et actionnable, un outil, une liste de cases à cocher,
   un bouton « Étape suivante » en bas de l'écran (mobile d'abord). Étapes : statut, matériel, assurance et obligations, taux horaire réel, 3 formules,
   page de réservation, 10 premiers clients, avis Google, clients pros, abonnement d'entretien, céramique, fidéliser, piloter ses chiffres.
3. **Boîte à outils** : calculateurs interactifs (taux horaire réel, prix d'une céramique, frais de déplacement), checklists imprimables (état des lieux
   véhicule, intérieur complet, extérieur), fiche dilutions, modèle de conditions de vente. Calculs en centimes entiers, testés aux cas limites ; tout
   chiffre affiché par défaut est marqué « exemple ».
4. **Bibliothèque** : les astuces terrain du pack Flow (`conseils-techniques.json`) et les archives du Ticket.
- Contenus stockés en fichiers (`content/formation/*.md|json`) pour que les lots suivants en ajoutent sans code. Ce lot livre le parcours complet
  (13 étapes rédigées), les 3 calculateurs et 3 checklists ; Kit commercial, Méthodes US et Manuel technique arrivent avec L176 (rubriques visibles
  avec « Bientôt » tant qu'elles sont vides).
- Rédaction : tutoiement, concret, aucun emoji, aucune mention d'IA, aucun chiffre présenté comme une statistique sans source ; obligations légales
  (statut, assurance) écrites avec prudence et lien vers la source officielle (service-public.fr, URSSAF).
- SEO : pages d'étape indexables en version résumée (titre, intro), `sitemap.ts`, balises.

## Tests exigés
Compte formation refusé sur `/admin` et `/super-admin` ; progression d'un utilisateur invisible pour un autre ; calculateurs (zéro, valeurs extrêmes,
arrondis) ; inscription ticket seulement si la case est cochée ; accès depuis Plus › Formation pour un compte DetailFlow.

## Pour les clients
- Nouveau : Formation DetailFlow, un centre de formation gratuit avec un parcours de 90 jours, des calculateurs et des checklists, dans Plus › Formation.

## Décisions du 11/12/2026, 11 h 30 (Clément) — prioritaires sur ce qui précède
- **DA DetailFlow** partout : couleurs et nom via `lib/brand.ts`, `docs/design/charte-visuelle.md`, même famille visuelle que l'admin et le Ticket (fond
  marine, bleu DetailFlow) ; l'aperçu L175 est la référence. Aucun rendu « par défaut ».
- **But : la confiance.** Le detailer doit sentir que DetailFlow l'accompagne vraiment, pour ne plus avoir peur de payer l'abonnement. Donc : rien de
  commercial agressif, de la valeur concrète d'abord ; quand une étape correspond à une fonction DetailFlow existante (page de réservation, devis,
  demandes d'avis, abonnements d'entretien, cartes cadeaux, relances), un bloc discret « Le faire dans DetailFlow » avec le chemin exact et un lien
  (création de compte gratuit si besoin). Jamais de fonction promise qui n'existe pas.
- **Accompagnement du début à la fin, étape par étape** : quatre parcours qui s'enchaînent, chacun débloqué à la fin du précédent (le suivant reste
  visible) : **1. Démarrer** (avant le premier client : statut, assurance, matériel, prix, formules, page de réservation) ; **2. Lancer** (les 90 premiers
  jours : premiers clients, avis, réseaux, clients pros) ; **3. Développer** (panier moyen, céramique, abonnement d'entretien, flottes, fidélisation,
  saisonnalité) ; **4. Structurer** (piloter ses chiffres, local ou atelier, premier salarié ou sous-traitant, déléguer). Ce lot livre les parcours 1 et 2
  rédigés en entier ; 3 et 4 avec leurs étapes nommées et leur contenu dans L176.
- **Suivi** : sur l'accueil, « Ta prochaine étape » ; chaque semaine, le Ticket (L174) ajoute pour les inscrits à la formation une ligne « Ta prochaine
  étape : … » avec le lien (aucun e-mail supplémentaire). Badge de fin de parcours (« Parcours Démarrer terminé »), sans gamification envahissante.

## Décision du 11/12/2026, 11 h 35 — Flow reprend le parcours du detailer
- Les réponses utiles de la formation sont **enregistrées sur le compte** de l'utilisateur (pas seulement dans le navigateur) : étapes faites, statut
  choisi, taux horaire calculé, formules construites (noms, contenu, prix), zone et frais de déplacement, matériel, objectifs. Phrase visible sous
  chaque outil : « Tes réponses sont gardées sur ton compte. Si tu ouvres ton espace DetailFlow, Flow s'en sert pour le préparer. »
- **Quand ce même utilisateur crée son entreprise DetailFlow** (ou s'il en a déjà une) : Flow reprend ces informations dans son profil
  (`lib/flow/types` / profil Flow existant) et **propose** (jamais d'écriture sans un toucher de confirmation) : prestations préremplies depuis ses
  3 formules, taux horaire de référence, frais de déplacement, et la suite du parcours là où il s'est arrêté (« Tu en étais à l'étape 7 : les 10
  premiers clients »). Le point du jour de Flow peut citer l'étape suivante du parcours.
- Copie **uniquement** vers l'entreprise créée ou rejointe par ce même utilisateur (identité vérifiée côté serveur par la session) ; jamais d'une
  personne à une autre ; tests « l'utilisateur B ne récupère pas les réponses de A ».
- Super-admin › fiche client (L168) : ligne « Formation : parcours Démarrer, étape 5/7 » quand l'utilisateur est inscrit.

## Décision du 11/12/2026, 17 h 10 — interface ultra optimisée et étapes qui font progresser
- **UX/UI au plus haut niveau** : une seule action principale par écran ; « Continuer » toujours au même endroit (en bas sur téléphone, cible ≥ 48 px) ;
  temps de lecture affiché ; progression visible sans chercher ; texte ≥ 16 px sur téléphone, lignes courtes ; aucun écran qui demande de défiler pour
  trouver quoi faire ; calculateurs qui répondent en direct à chaque saisie ; retour immédiat quand une case est cochée (moins de 100 ms) ; accessibilité
  (contraste ≥ 4,5:1, navigation clavier, `prefers-reduced-motion`). Vérifier chaque écran en capture téléphone et ordinateur avant de finir.
- **Chaque étape suit le format de L176** (« Ce que tu sauras faire », « Le problème », « La méthode », « L'outil », « La preuve que c'est fait », « Le
  faire dans DetailFlow ») et répond à un problème réel tiré de `docs/lots/L176-medias/vista-anonymise.txt`. Une étape sans résultat concret est supprimée.

## Décisions du 12/12/2026, 0 h 20 (Clément) — maquette v2, prioritaires sur l'aperçu L175 (à livrer le 12/12)
Plan d'ensemble : `docs/lots/L175-medias/PLAN-FORMATION-N1.md`. Ce lot reste le **socle** et doit être en ligne
le 12/12 : n'ajoute ici que ce qui suit ; les kits PDF sont dans L178, les animations et l'étape 7 adaptative dans L179.
- **Vocabulaire** : jamais « chantier ». La rubrique s'appelle « Tes outils ». « Méthodes US » devient « Ce qui marche ailleurs ».
- **Accueil** : titre qui dit ce qui reste (« Encore N étapes et tu peux prendre ton premier client »), carte « Ta prochaine étape » (temps,
  « Ce que tu sauras faire », barre segmentée par étape, un seul bouton principal), et à côté le bloc **« Ton dossier d'entreprise »** : une ligne
  par réponse déjà enregistrée (statut, assurance, matériel, taux horaire, formules, page de réservation, premier client), cochée quand l'étape
  est faite, en pointillés sinon (« étape N »). C'est le cœur de la motivation : le detailer voit son entreprise se construire.
- Les 4 parcours en cartes (le suivant reste visible avec « S'ouvre à la fin de … »). Outils et Bibliothèque en **listes à filets** avec
  « Prêt » / « Bientôt » (plus de mur de pastilles).
- **Téléphone** : thème clair par défaut (lecture en plein soleil ; sombre si le téléphone est en mode sombre), barre de navigation en bas
  (Accueil, Parcours, Outils, Bibliothèque), bouton principal fixé en bas, cibles ≥ 48 px, texte ≥ 16 px.
- **Calculateur du taux horaire** : champs charges du mois, revenu net voulu, **taux de cotisations** (21,2 % par défaut = micro, prestations de
  services BIC 2026, lien https://entreprendre.service-public.gouv.fr/vosdroits/F36232, modifiable), heures facturées. Formule en centimes :
  (charges + revenu × 100 / (100 − taux)) / heures. Afficher aussi le résultat sans cotisations et l'écart (« soit X € de moins à chaque heure »).
  Tests : zéro heure, taux 0, taux ≥ 90 borné, arrondis.
- **Flow** : une seule ligne discrète quand il apporte quelque chose (« Flow · … »), jamais de publicité pour l'abonnement.
- **Animations minimales dès ce lot** (le reste dans L179) : barre de progression qui se remplit, case cochée avec un trait animé, résultat du
  calculateur mis à jour en direct ; 150 à 300 ms ; aucune si `prefers-reduced-motion`.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décision de Clément (12/12 21:24) — tranchée par Apollon par délégation
**Option A, on ne code pas la reprise des réglages :** dans `components/formation/answer-form.tsx:23` et `components/formation/calculators.tsx:71`, remplacer la seconde phrase par « Si tu ouvres ton espace DetailFlow, Flow peut ajouter tes formules à tes prestations, avec ton accord. », et à `app/marketing/formation/reprise/page.tsx:24`, « reprendre tes réponses de la formation » par « reprendre tes formules de la formation ».

Le taux horaire et les frais de déplacement restent affichés « pour mémoire » sur la page de reprise, sans écriture dans les réglages ; noter dans le rapport du lot cet écart avec la phrase de la fiche, à relire par Clément avant fusion (les rapports de relecture n'ont pas été lus : la Garde DetailFlow a refusé ma commande de recherche qui incluait `.lot-state/`).

## Décision de Clément (13/12 07:47) — tranchée par Apollon par délégation
Reporter : ne rien coder dans l'admin pour L175, la proposition de Flow reste sur `/formation` (accessible par Plus › Formation) ; inscrire ce report sous « Hors périmètre » du plan et dans le rapport, à relire par Clément avant fusion. Le développeur commite lui-même, sur `lot/L175-centre-de-formation-socle`, `components/formation/answer-form.tsx`, `components/formation/calculators.tsx`, `components/formation/save-on-leave.ts`, `lib/auth.ts` et `tests/l175-boucle2.test.ts` après une vérification complète du lot, sans contourner la Garde (je n'ai ni relu ces modifications ni lancé les tests).
