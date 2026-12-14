# L178 — Formation DetailFlow : les kits PDF au nom du detailer (documents prêts à servir)

Base : L175 (lot empilé : remplit la rubrique « Tes outils » et la Bibliothèque créées par L175)
Risque : moyen (génération de documents, données du compte, aucun paiement).
Demande de Clément (12/12/2026, 0 h) : « des kits complets basés sur les conversations Vista, des PDF utiles dont ils puissent se servir, des
ressources métier ». Source : `docs/lots/L175-medias/PLAN-FORMATION-N1.md`, partie 5 (catalogue des 25 kits) et partie 4 (cadre légal vérifié).

## Ce que livre le lot
- Un **générateur de PDF** (réutiliser la bibliothèque PDF déjà dans le projet pour les factures, aucune nouvelle dépendance) qui produit
  chaque kit à la charte DetailFlow (fond clair pour l'impression, A4, typographie de la marque, en-tête avec le logo du detailer s'il en a un).
- **Pré-remplissage au nom du detailer** : nom de l'entreprise, prénom, SIREN, adresse, téléphone, e-mail, logo, assurance, médiateur, prix et
  formules, depuis ses réponses de formation (L175) et, s'il a une entreprise DetailFlow, depuis son profil — lecture seule, côté serveur, jamais
  les données d'un autre utilisateur (tests « B ne génère pas un PDF avec les données de A »). Champ inconnu → ligne vide à remplir à la main.
- **Version vierge** téléchargeable sans compte pour chaque kit (page publique /formation, contenu complet après inscription comme L175).
- Rubrique « Tes outils » : chaque kit avec son aperçu (première page), « Télécharger à mon nom » et « Version vierge ».
- Ordre de livraison (priorité Vista) : 9 État des lieux · 8 CGV + politique d'annulation · 4 Checklist assurance · 3 Facture conforme ·
  2 Créer sa micro · 1 Arbre micro/TVA/société · 7 Grille de prix · 17 Contrat pro + bon d'intervention + relance d'impayé · 12 30 cibles pros ·
  13 Séquence e-mail · 10 Plan 30 jours · 11 Fiche Google + carte avis QR · 5 Matériel en 3 paliers · 19 Abonnement d'entretien · le reste
  du catalogue ensuite (le lot est fini quand les 14 premiers sont en ligne ; les suivants peuvent faire l'objet d'un lot suivant).

## Règles
- Documents juridiques (CGV, contrats, état des lieux, facture) : mention « Modèle à adapter. Ne remplace pas un conseil juridique. Vérifié le
  JJ/MM/AAAA » et liens officiels de `PLAN-FORMATION-N1.md` partie 4 ; CGV avec rétractation, médiateur obligatoire, règle des 7 jours hors
  établissement ; état des lieux avec photos, signature, objets trouvés (la jurisprudence fait peser la preuve sur le professionnel).
- Aucun prix imposé : « [TON PRIX] » ou les prix du detailer lui-même. Aucun chiffre de revenu promis. Aucun emoji, aucune mention d'IA.
- Messages destinés aux clients du detailer au vouvoiement ; textes pour le detailer au tutoiement.
- Le contenu texte des kits commerciaux et techniques vient de L176 (`content/formation/…`) : ne pas le réécrire, le mettre en page.

## Tests exigés
Chaque PDF se génère (vierge et pré-rempli), mentions obligatoires présentes sur la facture et les CGV, un document juridique sans lien officiel
fait échouer le test, isolation entre utilisateurs, champs manquants rendus vides sans erreur, accès au contenu complet après inscription.

## Pour les clients
- Formation DetailFlow : des documents prêts à servir (état des lieux, conditions de vente, contrat pro, facture, checklists), à votre nom.

## Décisions (14/12/2026, 19 h 15)
- L178 a été refusé à la fusion (conflit avec `main` après la fusion de L175). `main` est intégré dans la branche (commit `052245c8`). Le socle L175 de `main` fait foi pour la connexion : lien demandé par `requestMagicLink` (choix « Ticket » signé dans le lien, aucune inscription directe), limites `MAGIC_LINK_LIMITS` / `allowMagicLink`, `onExistingUserSignUp` de L175 (e-mail pour définir son mot de passe).
- Ne pas refermer la route `/sign-in/magic-link` (`disabledPaths`) : `requestMagicLink` l'utilise quand `BETTER_AUTH_URL` est absent (test `l175-boucle2`).
- `isFormationLinkRateLimited` (règle Vercel Firewall) n'est plus appelée par l'action : ne pas la rebrancher tant que la règle `formation-link` n'existe pas, sinon tout envoi serait refusé en production. La limite de débit en place est celle de `main`.
- À faire dans ce lot : remettre typecheck et tests au vert après l'intégration, en alignant `tests/l178-action-lien.test.ts` et `tests/l178-connexion.test.ts` sur ce socle sans affaiblir la règle (au-delà de la limite : aucun envoi ; compte existant : e-mail de mot de passe). Retirer `sendAccountExistsEmail` / `accountExistsEmail` s'ils ne servent plus. Aucun autre changement.
- Migration `scripts/l175-formation-migration.sql` déjà en production : rien à appliquer.

Prises par délégation à l'implémentation :
- `sendAccountExistsEmail` / `accountExistsEmail` n'étaient plus appelés : retirés.
- `lib/auth-client.ts` reprend la version de `main` (`magicLinkClient`).
- `lib/formation/rate-limit.ts` et ses tests restent en place, non branchés.
