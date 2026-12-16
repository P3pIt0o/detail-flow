# L190 — Captures de l'audit UX mobile et corrections restantes

Statut : **à valider** (proposée par L188, audit statique, sans captures).

Risque : faible (interface seulement, données de démonstration en local).

## À faire
1. Captures des 10 parcours à 390 × 844 et 1440 (voir la liste dans `docs/ux/audit-13-12.md`).
2. Vérifier à l'écran : chevauchements (surtout les boutons agrandis à 44 px), contrastes, attentes de plus de 300 ms.
3. Corriger les points « Reste à faire » de l'audit, en priorité :
   - réservation publique : boutons sous 44 px, « Continuer » grisé sans explication ;
   - demandes : lien « Ouvrir » et état vide sans lien ;
   - paiement : petits liens et « Paiement indisponible » sans action ;
   - prestations : un prix laissé vide est enregistré à 0 € sans message ;
   - fenêtres : croix de fermeture sous 44 px (à agrandir en réservant la place dans le titre).

## Hors périmètre
Prix, droits de formule, logique métier. Le chiffre d'affaires de la semaine (parcours 8) demande une décision
et une fiche à part.

## Pour les clients
Rien à annoncer.

## À décider par Clément
- Faut-il lancer ce lot, et avec quels parcours en premier ?
