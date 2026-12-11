# L105 — « Aujourd'hui », tournée et fin de visite repris de GroomFlow

Risque : moyen (interface ; encaissement via les actions existantes ; carte OpenStreetMap sans clé). À faire **avec L96** (tableau de bord adaptatif) :
si L96 est déjà fait, l'enrichir ; sinon L96 reprend directement ce code.
Code source : `~/groom-flow` (fork de DetailFlow, même cœur), **lecture seule, ne jamais le modifier**. Reprendre le code des lots GroomFlow cités (`~/groom-flow/docs/lots/` + `git log --grep`), l'adapter à DetailFlow : vocabulaire **véhicule / gabarit / detailing** (jamais animal, toilettage, pelage), marque par `lib/brand.ts`, charte et composants de DetailFlow, aucune table ni fichier du cœur renommé. Ce qui est propre au toilettage ne vient pas. Tenants : `requireCompanyMember()`, filtres `companyId`, tests tenant B ≠ A. Captures de référence (GroomFlow, 27/11) : `~/lots-a-venir/L103-medias/`.

## À reprendre
- **Journée** (GroomFlow L136, L178, L214) : en-tête « Bonjour · date · N € prévus aujourd'hui », état de la journée, chiffres de la journée sur une ligne,
  **« Visites à terminer »** (passées non clôturées, pour encaisser et noter le compte rendu), états vides utiles.
- **Tournée, seulement pour les detailers qui se déplacent** (lieu « domicile » ou « les deux ») (GroomFlow L163, L167, L168, L174, L182, L207) : carte
  OpenStreetMap des rendez-vous du jour numérotés avec la photo du véhicule ou l'initiale du client, km et temps de route, ordre optimisé proposé, point de
  départ facile à renseigner, « Voir la carte complète », « Envoyer ma tournée à un proche », frais de déplacement (prix au km, km offerts) affichés.
- **Fin de visite** (GroomFlow L106, L187, L188, L194) : photos avant/après (appareil ou galerie), compte rendu, encaissement, prochain rendez-vous proposé,
  brouillon gardé sur le téléphone si la connexion coupe, « Même prestation que la dernière fois ».
Aperçu : Aujourd'hui (journée avec tournée) + fin de visite (téléphone).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
