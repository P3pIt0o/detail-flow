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

## Décisions (12/12/2026, 7 h 15 — contrôle de supervision)
- L'ancienne branche `lot/L104-nouveau-rdv-et-fiche-client-comme-groomflow` (9054378f, partie de da5aa187, 397 versions de retard) a été refusée à la fusion le 12/12 à 5 h 38 : 7 conflits « ajout/ajout » avec `main`. `main` contient déjà le Nouveau RDV repris de GroomFlow (L103, L106) dans les mêmes fichiers : `app/admin/(dashboard)/reservations/nouveau/actions.ts` et `page.tsx`, `components/admin/new-booking-form.tsx`, `lib/booking/admin-booking.ts`.
- Le lot repart de `main` (même traitement que L106 le 05/12) : **garder l'implémentation de `main`** et n'ajouter que ce qui manque encore par rapport à cette fiche. Ne pas réécrire ni remplacer les fichiers de L103/L106.
- Ce qui manque le plus probablement (à confirmer à l'audit, sur `main`) : fiche client (boutons Appeler · SMS · Itinéraire · E-mail · WhatsApp, encadré « Dernière visite » avec photos, compteurs, « Prendre rendez-vous »), mêmes boutons sur la fiche rendez-vous, prestation proposée = la dernière faite sur ce véhicule.
- L'ancien travail reste consultable : branche locale `archive/L104-ancien-20261212` et branche GitHub d'origine (9054378f). On peut en reprendre des morceaux (`lib/admin/last-service.ts`, `components/admin/booking-contact-actions.tsx`, tests `tests/l104-*.test.ts`) en les adaptant au code de `main`.
- L'e-mail du client reste facultatif (décision du 10/12).
- Aucun prix, montant ni texte de vente nouveau.

## Décisions prises à l'audit (délégation)
- « Ajout du 27/11 » : formules et options existent déjà au catalogue, et « Modifier » recalcule un RDV.
- Implémentation de `main` conservée : ajouts uniquement.
- Véhicules reconstruits des réservations non annulées avec `vehiclesWithVisits` (même regroupement que la fiche client). Prestation de la dernière visite terminée si encore active ; options non reprises.
- Recherche sur les fiches enregistrées ; client sans fiche via `?booking=`.
- « Dernière visite » = première entrée « Prestation terminée » de la chronologie déjà calculée.
- SMS = `sms:` sans texte. E-mail facultatif.
- Fiche virtuelle : adresse de l'atelier non présentée comme celle du client.
- Ajustement libre du prix sur place (photo + accord) : reporté dans un lot à part.
- Correction de revue (sécurité) : la plaque du véhicule choisi est enregistrée avec le RDV (facultative, 20 caractères au plus ; plus envoyée dès que la marque ou le modèle est retapé). Aucun effet sur le prix.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
