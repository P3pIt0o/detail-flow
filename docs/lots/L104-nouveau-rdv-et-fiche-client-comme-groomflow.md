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

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
