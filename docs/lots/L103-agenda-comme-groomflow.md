# L103 — Agenda repris de GroomFlow : créneaux cliquables, Jour / 7 jours / Mois, totaux

Risque : moyen (interface ; lecture de l'agenda ; la création passe par l'action existante). Demande de Clément (27/11) : « l'ajout d'un RDV au simple clic
sur l'horaire dans le calendrier, le calendrier qui est mieux sur GroomFlow ; qu'il reprenne le code et qu'il adapte ».
Code source : `~/groom-flow` (fork de DetailFlow, même cœur), **lecture seule, ne jamais le modifier**. Reprendre le code des lots GroomFlow cités (`~/groom-flow/docs/lots/` + `git log --grep`), l'adapter à DetailFlow : vocabulaire **véhicule / gabarit / detailing** (jamais animal, toilettage, pelage), marque par `lib/brand.ts`, charte et composants de DetailFlow, aucune table ni fichier du cœur renommé. Ce qui est propre au toilettage ne vient pas. Tenants : `requireCompanyMember()`, filtres `companyId`, tests tenant B ≠ A. Captures de référence (GroomFlow, 27/11) : `~/lots-a-venir/L103-medias/`.

## À reprendre (GroomFlow L121, L133, L166, L225, L227)
- Vues **Jour** (frise horaire, chaque créneau libre affiché « + 09:00 », **un toucher ouvre Nouveau RDV prérempli avec la date et l'heure**), **7 jours**
  (liste par jour avec total du jour, couleur de statut, « Aucune réservation »), **Mois** (pastille du nombre de rendez-vous par jour, toucher → vue Jour).
- En-tête : « N rendez-vous prévus · N créneaux libres », boutons ‹ Aujourd'hui ›, bandeau de jours de la semaine, bouton « Mes disponibilités » (L227 :
  message prêt à copier avec ses prochaines disponibilités).
- Ordinateur : semaine en colonnes (L133), clic sur un créneau vide → Nouveau RDV prérempli.
- Créneaux calculés avec les règles de réservation existantes de DetailFlow (horaires, congés, délai, heures de début fixes de L75, blocages de la synchro
  calendrier L82) : aucun créneau proposé qui serait refusé ensuite.
Aperçu : les 3 vues sur téléphone + semaine ordinateur.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
