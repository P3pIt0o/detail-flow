# Audit UX mobile des 10 parcours les plus fréquents (L188)

**Mention : audit statique, sans captures.** Lecture du code uniquement (décision de Clément du 16/12, option A).
Rien n'a été mesuré à l'écran : tailles déduites des classes CSS, touchers comptés d'après le code.

Seuils : cible tactile 44 px, contraste 4,5:1, 3 touchers maximum, action principale en bas, aucun jargon.

## Correction commune faite

Sur écran tactile seulement (`pointer-coarse:`), tous les `Button` (avant : 24 à 36 px) et tous les `Input`
(avant : 32 px) font désormais au moins 44 px. Le rendu à la souris est inchangé.
Exception : les boutons superposés au contenu (croix de fermeture des fenêtres) gardent leur taille, car les agrandir
recouvrait le statut d'un rendez-vous. Ils restent sous 44 px.
Ne sont pas couverts : les `<button>`, `<a>`, `<select>` écrits à la main et les composants `Select`, `Switch`, `Tabs`.

## Tableau des 10 parcours

Touchers : hors saisie au clavier, à partir de l'écran d'accueil (ou de la page publique).

| # | Parcours | Touchers / écrans | Constats principaux | Corrigé ici | Reste à faire |
|---|----------|-------------------|---------------------|-------------|---------------|
| 1 | Voir le prochain rendez-vous | 0 / accueil | Heure, nom, adresse, Itinéraire, Appeler visibles d'emblée ; boutons de 48 px ; état vide avec une action | Rien à corriger | Rien |
| 2 | Créer un rendez-vous | environ 8 / 1 | Total et bouton fixés en bas, motif de blocage affiché ; retour (36 px), choix du lieu (36 px) et liste des clients trop petits | Retour, lieu, liste des clients ; champs et boutons via le composant commun | Plus de 3 touchers ; un écran pose plusieurs questions |
| 3 | Terminer et encaisser | 3 / accueil, facture | Confirmation claire, action principale en premier, erreur avec une issue | Boutons de la facture via le composant commun | « Marquer comme payée » est en haut de la facture ; le commentaire du code parle d'un autre libellé (« Émettre & marquer payée ») |
| 4 | Envoyer un devis | 3 / demandes, détail | L'état vide renvoie à « Paramètres » sans lien ; « Ouvrir » est un simple texte (environ 20 px) ; libellés « proposition » et non « devis » ; durée sans valeur par défaut | Champs via le composant commun | Cible « Ouvrir » ; lien vers le réglage ; liste en cartes sur téléphone |
| 5 | Répondre à une demande de réservation | 2 à 3 / accueil, détail | « Annuler » seul était ambigu (fermer ou annuler le rendez-vous) ; « Erreur inconnue » sans solution | Libellé « Annuler le rendez-vous » ; message « Le statut n'a pas été modifié. Réessayez. » ; boutons de 44 px | Fiche : « Supprimer », « Rembourser » et « Annuler » côte à côte, à espacer |
| 6 | Modifier une prestation et son prix | 3 / prestations, fenêtre | Cibles déjà à 44 px, état vide avec action, erreurs avec solution | Rien à corriger | Le prix par gabarit se règle ailleurs : à vérifier à l'écran ; un prix laissé vide est enregistré à 0 € sans message |
| 7 | Ajouter une fiche client | 3 / clients, formulaire | Champs et boutons à 32 px ; « Email » au lieu de « E-mail » | Champs et boutons via le composant commun ; « E-mail » | Action principale en haut du clavier, pas fixée en bas |
| 8 | Consulter le chiffre de la semaine | introuvable | L'accueil montre les RDV de la semaine et des chiffres mensuels ; « Analyse » propose 30 jours et plus : **aucun chiffre d'affaires de la semaine** | Lien « Planning complet » agrandi (44 px, 14 px) sur le tableau de bord Spirit | Ajouter un chiffre de la semaine (nouvelle logique, donc hors de ce lot) |
| 9 | Réserver côté client final | environ 10 / 4 étapes | Plusieurs cibles sous 44 px : « Retour » et « Continuer » (environ 40 px), gabarits, créneaux (environ 38 px), flèches du mois (32 px), « Retirer » (24 à 28 px) ; bouton « Calculer les frais de déplacement » obligatoire pour continuer, sans le dire ; « Champ obligatoire » en rouge avant toute saisie ; « Votre devis » pour un récapitulatif | Champs des coordonnées via le composant commun | Tailles des boutons écrits à la main ; expliquer pourquoi « Continuer » est grisé ; calcul automatique du déplacement |
| 10 | Régler l'acompte | 2 à 3 / paiement | Montant et reste à payer clairs, erreurs expliquées ; « Paiement indisponible » sans action proposée ; « Modifier mon choix » et « Revenir au paiement sans la carte » sont de petits liens (environ 20 px) | Bouton « Continuer » du choix via le composant commun | Agrandir les deux liens ; proposer « Réessayer » ou « Contacter l'entreprise » |

## Contrastes

Corrigé : remises en vert et avertissements en ambre de « Nouveau RDV », trop clairs sur fond clair (teintes 700).
Les autres couleurs viennent de variables de thème, parfois propres à chaque entreprise, et n'ont pas été calculées.
À vérifier à l'écran : texte gris des jours passés du calendrier public (`text-muted-foreground/30`), quasi illisible
mais désactivé ; mention ambre « Type à confirmer » de la fiche client.

## Attentes (plus de 300 ms)

Repérées dans le code, durée non mesurée : calcul du prix d'un nouveau RDV (délai volontaire de 350 ms, sans
indicateur) et lecture des créneaux libres du « Nouveau RDV » (sans indicateur). Côté public, les créneaux, les
frais de déplacement et l'ouverture du paiement affichent un indicateur.

## Effets à surveiller de la correction commune

Les boutons icône et les boutons compacts grandissent sur téléphone (fermeture des fenêtres, barres d'outils,
champs étroits). Un chevauchement est possible et ne se voit qu'avec des captures.

## Décisions prises par délégation

- Les mesures de temps d'attente et les chevauchements visuels restent à confirmer par Clément avec des captures
  (fiche proposée : `docs/lots/L190-captures-audit-ux.md`, à valider).
- « Annuler » devient « Annuler le rendez-vous » dans les actions de statut.
- Le minimum de 44 px ne s'applique qu'aux écrans tactiles.
- Les corrections hors des fichiers du plan approuvé (réservation publique, demandes, paiement) ne sont pas
  faites : elles figurent dans la fiche proposée.
- Aucune « nouveauté » n'est annoncée : à décider après les captures.
