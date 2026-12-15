# L168 — Super-admin : fiches clients et relances automatiques sur ce qui bloque le detailer

Base : L109 (lot empilé : réutilise l'envoi, la liste des désinscrits et le webhook Resend de L109)
Risque : critique (envois automatiques d'e-mails, données personnelles des comptes).
Demande de Clément (11/12/2026) : « je ne veux plus une longue page avec en premier les adresses mail, puis leur espace admin ; il faut des fiches
clients, et des relances automatiques avec le message de ce qui bloque le detailer, pour l'inciter à revenir ». Aperçu validé à présenter :
`docs/lots/apercus/L168-L169-fiches-clients-relances.html` (écrans 1, 2 et 3, et le plan d'envoi).

## 1. Super-admin › Clients (remplace la longue page actuelle)
- La page d'accueil du super-admin devient une **liste compacte** (une ligne par entreprise, listes à filets, pas de grosses cartes) : initiales, nom,
  prénom du contact et date de création ou ville, et à droite **ce qui bloque** (pastille) + l'état de la relance (« relance 1/3 hier », « prochaine 14/12 »).
- Onglets en haut : **À relancer** (défaut) · Tous · Payants · Demandes (les demandes bêta, aujourd'hui en tête de page, passent dans cet onglet ; les
  recharges SMS en attente restent en haut seulement quand il y en a). Recherche par nom, e-mail, ville. Réutiliser les filtres purs de L157
  (`lib/super-admin/company-filters.ts`) plutôt que d'en réécrire.
- **Doublon à corriger** : WaxLab (`waxlab`) apparaît deux fois dans la liste actuelle (capture du 11/12). Trouver la cause (jointure qui duplique les
  lignes, ou deux entreprises réelles) et la corriger ; test qui le prouve.
- Une seule requête groupée pour la liste (comme `listCompanies()`), rendu serveur.

## 2. Fiche client (nouvelle page `/super-admin/clients/[id]`)
- Contact : prénom (du propriétaire), e-mail et téléphone cliquables, date de création, offre (Gratuit / Payant / Lifetime), lien de sa page publique.
- Deux boutons en haut : **Ouvrir son admin** (accès existant) et **Lui écrire** (mailto prérempli).
- **Où il en est** (liste cochée, calculée côté serveur) : compte activé, prestations (nombre), horaires d'ouverture, première réservation, paiement en
  ligne si l'offre le permet, dernière visite dans l'admin. Le premier point non coché = « ce qui bloque » affiché dans la liste.
- **Relances automatiques** : historique (date, objet, envoyée / ouverte si Resend le donne), prochaine relance prévue, et un interrupteur « Relances pour
  ce client » (pause individuelle). Si le client a cliqué « Oui, remplis-les pour moi » : bandeau « Demande : remplir ses prestations » en haut de la fiche.
- Accès réservé au super-admin (`requireSuperAdmin`), comme le reste du super-admin. Tests : un non-super-admin ne voit ni la fiche ni l'historique.

## 3. Relances automatiques (cron quotidien, lundi au vendredi, 10 h heure de Paris)
Blocages, dans cet ordre (un seul traité à la fois, le premier non levé) :
| Blocage | Quand | Objet de l'e-mail |
|---|---|---|
| Aucune prestation | 1 jour après la création | « Tes prestations, on les remplit pour toi ? » |
| Aucun horaire | 1 jour après les prestations | « Tes horaires, et ta page est prête » |
| Aucune réservation | 7 jours après la création, prestations et horaires faits | « Ta page de réservation est prête : voici ton lien » (lien de sa page, conseil : le mettre dans sa bio Instagram et sa fiche Google) |
| Pas revenu | 14 jours sans visite de l'admin | « Il se passe des choses sur ton compte » (ce qui a changé pour lui : réservations reçues, nouveautés) |

Texte de la première relance, mot pour mot (demande de Clément) — tutoiement, signé Clément, la réponse arrive chez lui :
> Salut [prénom],
> Tu as ouvert ton compte DetailFlow et tu n'as pas encore rentré tes prestations.
> Tu veux qu'on les remplisse à ta place ? Réponds à ce mail avec ta grille de prix, une photo suffit. On s'occupe du reste et ta page de réservation est prête.
> [Oui, remplis-les pour moi] · [Je les ajoute moi-même]
> Clément, fondateur de DetailFlow

Les autres relances suivent le même modèle (3 à 4 phrases, un seul bouton principal, aucun emoji, aucune mention d'IA, aucune promesse chiffrée). Sans
prénom connu : « Salut, ». Rappels 2 et 3 du même blocage : plus courts, angle différent (« une photo de ta grille suffit », « 2 minutes depuis ton
téléphone »), jamais le même texte deux fois.
- Bouton « Oui, remplis-les pour moi » : lien signé (réutiliser `lib/newsletter/token.ts`) qui enregistre la demande (fiche client + notification à
  Clément par le canal existant) et affiche une page « C'est noté, Clément te recontacte aujourd'hui. » Bouton « Je les ajoute moi-même » : lien vers
  l'écran Prestations de son admin.
- Expéditeur : l'adresse d'envoi de L109 avec le nom « Clément de DetailFlow » ; réponse : variable d'env `RELANCE_REPLY_TO` (à documenter dans
  `.env.example` ; sans elle, réponse vers `NEWSLETTER_FROM`). Aucune adresse en dur.
- Limites : **1 relance par semaine au plus** par entreprise, **3 au plus par blocage**, jamais le même jour qu'un autre e-mail DetailFlow (nouveautés,
  conseil). Arrêt immédiat dès que le blocage est levé (vérifié juste avant l'envoi), si le compte est désinscrit, en rebond ou plainte (liste L109), ou
  en pause sur sa fiche. Pas de relance aux entreprises supprimées ni aux comptes de test. Cron idempotent (une relance = une ligne unique par
  entreprise, blocage et numéro de rappel ; relancer le cron deux fois n'envoie rien de plus).
- Mise en route : actif dès que l'envoi L109 est activé dans Super-admin › Nouveautés (même interrupteur général ; rien d'autre à faire pour Clément).
  Premier passage : au plus 20 e-mails par jour, pour ménager le domaine d'envoi.
- Migration additive (`scripts/l168-relances-migration.sql`) : table des relances envoyées et des demandes « remplir pour moi », pause par entreprise.

## Tests exigés
Calcul du blocage (chaque cas, ordre, levée), limites (1 par semaine, 3 par blocage, pas le même jour qu'un autre envoi), désinscrit / rebond / pause =
aucun envoi, idempotence du cron, lien signé invalide ou expiré refusé, prénom absent, doublon WaxLab, accès super-admin seul.

## Pour les clients
- Si votre compte n'est pas encore prêt, DetailFlow vous écrit pour vous aider, et peut remplir vos prestations à votre place.

## Décisions prises par délégation (revues)
- Une prestation d'exemple (« avec démo ») restée à son prix d'origine ne compte pas comme une prestation du pro. Dès qu'il change le prix, elle compte.
- « Pas revenu » sans réservation ni nouveauté à montrer : envoi direct du message du rang 2 (« Ton espace t'attend »), puis rang 3 ;
  le rang 1 (« Il se passe des choses ») n'est pas envoyé, et aucun texte n'est envoyé deux fois.
- Les nouveautés marquées `skipRelance` (L168, L184 réservée aux sites sur mesure) ne sont jamais citées dans une relance.
- Envoi non configuré = « Envoi suspendu » à l'écran. Des réservations reçues cochent « Horaires d'ouverture » sur la fiche.
- Des réservations reçues valent aussi « prestations faites » (relance et fiche), même avec des prestations d'exemple au prix d'origine.
- Blocage « horaires » : chaque compte a des horaires par défaut ; le rang 1 demande de les vérifier et la pastille dit
  « Horaires à vérifier » (l'objet de l'e-mail ne change pas).
- Comme sur l'aperçu : onglets sans compteurs, « Gestion » dans la seconde colonne de la fiche.
- Réservation en ligne coupée (mode « désactivé » ou licence sans réservation) : pas de blocage « Aucune réservation », donc aucun
  e-mail « ta page est prête ».
- « Prochaine relance » : un délai qui expire à 10 h ou après reporte au jour d'envoi suivant.
- Comme sur l'aperçu : pas de pastille « À remplir » dans la liste (le compte demandeur reste dans « À relancer ») ni de date sur
  le bandeau de demande de la fiche.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
