# L104 — Nouveau RDV et fiche client repris de GroomFlow

Risque : moyen (création de rendez-vous admin, réutilise les actions serveur existantes ; l'ID client/véhicule reçu est re-vérifié côté serveur).
Code source : `~/groom-flow` (fork de DetailFlow, même cœur), **lecture seule, ne jamais le modifier**. Reprendre le code des lots GroomFlow cités (`~/groom-flow/docs/lots/` + `git log --grep`), l'adapter à DetailFlow : vocabulaire **véhicule / gabarit / detailing** (jamais animal, toilettage, pelage), marque par `lib/brand.ts`, charte et composants de DetailFlow, aucune table ni fichier du cœur renommé. Ce qui est propre au toilettage ne vient pas. Tenants : `requireCompanyMember()`, filtres `companyId`, tests tenant B ≠ A. Captures de référence (GroomFlow, 27/11) : `~/lots-a-venir/L103-medias/`.

## À reprendre
- **Nouveau RDV** (GroomFlow L112, L118, L120, L195, L225) : recherche « Nom, véhicule ou téléphone », clients récents en un toucher, « + Nouvelle fiche
  client » sans quitter l'écran, choix du véhicule du client, prestation proposée = la dernière faite sur ce véhicule, date avec les rendez-vous déjà prévus
  ce jour-là, heures en grille de boutons (créneaux réellement libres), « Autre heure », total et bouton « Créer le RDV » fixés en bas avec la raison quand
  il est grisé (« Choisissez une fiche client. »). Ouvert depuis le « + », depuis un créneau de l'agenda (L103) ou depuis une fiche client.
- **Fiche client** (GroomFlow L121, L161, L184, L210, L226) : coordonnées, boutons **Appeler · SMS · Itinéraire · Envoyer un e-mail · WhatsApp**, encadré
  « Dernière visite » avec ses photos avant/après et « Voir », compteurs réservations / visites terminées, véhicules du client, « Prendre rendez-vous ».
- **Fiche rendez-vous** : mêmes boutons Appeler / SMS / Itinéraire, confirmation avant d'annuler (L215).
Aperçu : Nouveau RDV + fiche client (téléphone).

## Ajout du 27/11
Formules + options (ex. essentielle / complète / prestige ; options céramique, protection cuir, ozone, poils d'animaux, taches) et ajustement du prix sur place quand l'état du véhicule ne correspond pas à la réservation (avec photo et accord du client).

## Décision de Clément (10/12 01:09) — tranchée par Apollon par délégation
**Décision (par délégation) :** l'e-mail reste facultatif, et on ajoute au plan, par la procédure normale sans contourner la garde, `reservations/[id]/actions.ts`, `booking-edit-dialog.tsx`, `lib/admin/queries.ts` et `lib/email/notifications.ts` : accepter un e-mail vide à la modification (validé seulement s'il est rempli) et n'envoyer aucun e-mail sans adresse.
Dans `getClients`, regrouper par e-mail, sinon téléphone normalisé, sinon id du RDV (comme `today-query.ts:66`), avec des tests « modification sans e-mail », « deux clients sans e-mail restent distincts » et « tenant B ≠ A », sans migration ni réécriture des données.
Enregistrer ensuite les modifications en attente avec ces corrections dans un commit local sur la branche du lot, puis relancer la vérification et les relectures.

## Décisions prises par délégation (revue métier, 12/12)
- Heure : aucune heure n'est présélectionnée dans le formulaire (choix volontaire) ; la « 11:00 » de la maquette n'est qu'un exemple d'état rempli. L'utilisatrice choisit l'heure dans la grille ou « Autre heure », ce qui évite de réserver un créneau par erreur.
- Ordinateur : le récapitulatif (total + « Créer le RDV ») est une colonne à droite ; sur mobile il est fixé en bas.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
