# L149 — Remettre les tests de main au vert (avant les lots Flow)

Risque attendu : faible (tests et fichiers d'images uniquement, aucun changement de comportement du site).

## Problème (03/12/2026)
Les lots L142 et L145 sont bloqués dès la vérification de départ : sur `main` actuel, environ 17 tests échouent AVANT tout code du lot
(« 5541 réussis, 8 échoués » pour L145). Tant que `main` n'est pas au vert, tous les lots suivants se bloqueront.

Tests en échec relevés :
- `tests/l148-brand-icons.test.ts`, `tests/l148-brand-meta.test.ts`, `tests/l83-seo-spirit.test.ts` : fichiers absents dans
  `public/brand/` (`icon-192-v2.png`, `apple-touch-180-v2.png`, `favicon-48-v2.png`…) ; `/favicon.ico` répond 307 au lieu de 200.
- `tests/l78-redirections.test.ts` (8 routes dynamiques sous `app/(site)` au lieu de 7) et `tests/l78-reglages.test.ts`
  (menu « Mon site » : `/admin/flow` présent) : suite à la fusion de L78 (blog) avec Flow et L92.
- `tests/onboarding-two-choices.test.ts` (ShareBlock, « Votre lien DetailFlow est prêt »).
- `tests/spirit-acs-hero-avis-contact.test.ts`, `tests/spirit-acs-hero-google-services.test.ts`.
- `tests/invoice-credit.test.ts` (avoir : `creditNoteOriginalCountedInRevenue`, mois d'émission).

## Démarche
1. Lancer la suite complète sur `main` et lister CHAQUE test en échec avec sa cause (fichier manquant, assertion périmée, vrai bug).
2. Fichiers d'images manquants : les retrouver dans l'historique git (branche ou commit de L148) et les remettre. Ne jamais les
   générer au hasard. Si introuvables, le dire dans le rapport et s'arrêter pour ce point.
3. Assertion périmée (le code a changé volontairement par un lot fusionné depuis) : mettre l'assertion à jour pour décrire le code
   actuel, en citant le lot responsable dans le commit.
4. Vrai bug du code (par exemple facturation des avoirs, `/favicon.ico`) : corriger avec la modification minimale ET le signaler dans le rapport.
5. Interdits : supprimer un test, `skip`, affaiblir un test de sécurité, d'isolation des entreprises ou d'argent. Aucune migration.
   Ne pas toucher `lib/billing`, `lib/payments` sauf vrai bug prouvé par le test, signalé.

## Critères
C1. `verify` complet sur la branche : 0 test en échec (hors tests BDD/réseau ignorés).
C2. Le rapport liste chaque test réparé et la cause.
