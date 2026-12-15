# L189 — Formation : nouvelle interface « académie » et appli Formation installable seule

Risque : moyen (interface publique + manifeste d'appli ; aucune migration, aucun prix, aucun droit de formule).
Accord de Clément : 14/12/2026 22 h 02 (« C'est mieux », sur l'aperçu ; « il faut qu'il puisse télécharger le logiciel de formation aussi, mais
qu'il ait accès qu'à la formation »).

Aperçu validé : `lots/apercus/L189-formation-v2.html` (+ `L189-telephone.png`, `L189-ordinateur.png`), à copier dans
`docs/lots/apercus/`. Le reproduire fidèlement avec les composants du projet ; contenus réels de `content/formation/*.json` (aucun texte inventé).

## 1. Interface (toutes les pages /formation)
- Thème sombre unique (fond #070B16, cartes #101830, filets #1E2A47, bleu #1F6BFF / #5AA2FF), en clair comme en sombre côté téléphone :
  la formation a sa propre identité d'appli (fini le mélange avec la barre claire du site vitrine).
- Ordinateur (≥ 900 px) : barre latérale fixe = sommaire (Accueil ; Parcours 1 avec ses 6 étapes et une case cochée par étape faite, l'étape
  en cours mise en avant ; Parcours 2 ; Développer et Structurer « Bientôt » ; Tes outils ; Bibliothèque). En haut : recherche (étapes, outils,
  conseils de la bibliothèque, côté client sur les contenus déjà chargés), « Mon dossier », « Mes 90 premiers jours ».
- Accueil connecté : grande carte du parcours en cours (progression segmentée, prochaine étape, bouton « Continuer l'étape N ») + cartes à bord
  coloré : dossier d'entreprise, Parcours 2, outils (nombre d'outils prêts calculé), bibliothèque (nombre de conseils calculé), kit commercial
  « Bientôt ». Puis la rangée « Outils prêts ».
- Accueil public (non connecté) : même habillage, avec « Commencer gratuitement » comme seule action principale.
- Téléphone : en-tête plein (logo + « Formation » + recherche), grande carte en premier, barre du bas sur UNE ligne avec icônes :
  Accueil, Parcours, Outils, Conseils (cibles ≥ 44 px, texte ≥ 14 px). Aucun contenu masqué par l'en-tête ou la barre du bas.
- Les pages /formation n'affichent plus l'en-tête et le pied de page du site vitrine (le lien « detailflow.fr » reste dans le pied de la
  barre latérale / du menu).

## 2. Appli « Formation DetailFlow » installable, limitée à la formation
- Manifeste propre à la formation : `/formation/manifest.webmanifest` — `id: "/formation"`, `name: "Formation DetailFlow"`,
  `short_name: "Formation"`, `start_url: "/formation"`, `scope: "/formation/"`, `display: "standalone"`, couleurs #070B16, icônes existantes
  de `lib/brand.ts`. Les pages /formation déclarent CE manifeste (pas celui de l'espace pro `/admin`).
- L'appli installée ne s'ouvre que sur la formation : tout lien hors de `/formation` (espace pro, site vitrine) s'ouvre dans le navigateur, pas
  dans l'appli. Aucune entrée vers `/admin` dans l'appli (le lien « J'ai déjà un compte DetailFlow » reste, il mène à la connexion formation).
- Bouton « Installer l'appli Formation » : dans le menu (ordinateur) et sur l'accueil (téléphone), caché quand l'appli est déjà installée.
  Réutiliser la logique de `components/admin/pwa-install-hint.tsx` / `lib/push/client` (Android : invite native ; iPhone : 3 étapes « Partager →
  Sur l'écran d'accueil » ; ordinateur : invite du navigateur). Le service worker de l'espace pro reste limité à /admin : ne pas l'élargir.
- Tests : le manifeste formation a scope /formation/ et start_url /formation ; les pages /formation pointent vers lui ; le manifeste admin
  est inchangé.

## 3. Vérification (obligatoire avant « terminé »)
- Revue UX outillée (`studio/ux/verifier_ux.py` ou Playwright) sur les vraies pages en local : accueil public, accueil connecté, parcours, une
  étape, outils, un outil, bibliothèque, connexion — téléphone 390 × 844 en clair ET en sombre, ordinateur 1440. Note ≥ 9 par page, aucun
  chevauchement, aucun texte sous l'en-tête. Captures jointes au rapport.
- Aucun emoji ; tutoiement (formation des detailers) ; aucun chiffre inventé.

## Revue UI/UX (avant inscription)
Aperçu passé à l'outil : 7,9 → 9,6/10. Corrigé : textes < 14 px, contrastes 4,2–4,4:1 (gris éclairci), cible « Lire » < 44 px, libellé vague
« Continuer » → « Continuer l'étape 2 ». Reste signalé : nombre de boutons pleins (garder un seul bouton principal par écran à l'implémentation).

## Pour les clients
Rien à annoncer.

## Décidé par défaut (L189)
- Thème sombre unique à l écran, impression claire ; vitrine masquée sous /formation par SiteNav/SiteFooter ; manifeste par route physique app/formation/manifest.webmanifest ; onglet « Bibliothèque » renommé « Conseils » ; pas de nouveau service worker.
- Écart assumé : `scope: "/formation"` (sans barre finale) car `start_url: "/formation"` doit être dans la portée, sinon les navigateurs ignorent le manifeste.
- Revue UX outillée refusée par la garde : revue faite à la main, SANS capture ni test de contraste ; la vérification visuelle (390 px clair/sombre, 1440 px) et l'installabilité réelle restent à faire par le développeur.
