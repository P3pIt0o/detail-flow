# L160 — Photos du véhicule : historique dans la fiche client + avant/après envoyé au client (au choix)

Risque : moyen (photos déjà stockées par L105, nouvel affichage + envoi au client). Migration seulement si indispensable
(additive, `IF NOT EXISTS`). Tenant : toutes les lectures filtrées par `companyId` ; test tenant A / tenant B obligatoire.

## Contexte
L105 (en ligne) : écran « Fin de visite », photos Avant / Après stockées par réservation (`lib/visits/`, Vercel Blob privé,
route `/api/admin/visit-photo`), texte actuel « Photos internes, jamais envoyées au client ».

## 1. Les photos remontent dans la fiche client et l'historique du véhicule
- Fiche client : dans chaque ligne d'historique (réservation / prestation terminée), vignettes Avant / Après de la visite.
- « Véhicules connus » : toucher un véhicule ouvre son historique avec les photos de chaque visite, la plus récente en
  premier (revoir l'état d'une visite à l'autre : rayures, jantes, sièges). Compte rendu de la visite affiché à côté.
- Galerie plein écran au toucher, glissement entre photos, cibles ≥ 44 px. Images servies par la route admin existante
  (contrôle du tenant), jamais d'URL publique.

## 2. Envoyer l'avant / après au client (choix du detailer, visite par visite)
- Dans « Fin de visite », sous les photos : interrupteur « Envoyer l'avant / après au client » (désactivé par défaut ;
  réglage par défaut modifiable dans Plus > Réglages). Le texte « jamais envoyées au client » devient « Envoyées au client
  seulement si vous activez l'envoi ».
- Si activé : les photos choisies (Avant/Après) partent avec l'e-mail de fin de prestation / la facture et, s'il est activé,
  le message de demande d'avis. Lien signé à durée limitée vers une page client sobre (photos + nom du detailer), pas de
  pièce jointe lourde. Aucune photo envoyée sans cet interrupteur.
- Texte de l'e-mail dans la voix du detailer, sans emoji, vouvoiement.

## 3. Petites corrections vues sur les captures (09/12)
- Fiche client : la section « FACTURES & AVOIRS » apparaît deux fois → une seule.
- « Véhicules connus » : doublons à la casse près (« Range rover SV » / « Range Rover SV ») → regrouper (même immatriculation
  prioritaire, sinon marque+modèle sans tenir compte de la casse ni des espaces).
- Bloc « Photos jointes (0) — Aucune photo n'a été jointe à cette demande » affiché dans une fiche client issue des
  réservations : ne l'afficher que pour les demandes personnalisées qui ont des photos.
- Réservation en ligne : un jour fermé par le préavis minimum s'affiche « Complet ». Afficher à la place un libellé juste
  (ex. « Trop proche ») et, sous les dates, une ligne « Réservable à partir du <jour> » ; « Complet » seulement si le jour est
  réellement plein.

## Avant de coder
Aperçu mobile : fiche client avec vignettes, historique d'un véhicule, interrupteur dans Fin de visite, e-mail client.

## Vérification
Tests : isolation tenant (B ne voit ni ne charge les photos de A, y compris par la route média) ; aucune photo envoyée si
l'interrupteur est désactivé ; lien signé expiré refusé ; dédoublonnage des véhicules ; libellé « Trop proche ».

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Pour les clients
Les photos de chaque véhicule restent dans la fiche du client, et vous pouvez lui envoyer l'avant/après en un toucher.
