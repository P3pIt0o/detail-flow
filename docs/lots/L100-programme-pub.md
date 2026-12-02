# Programme Pub Detailer — résumé de référence du module « Campagnes pub » (L100)

Écrit à partir du résumé de la fiche L100. Aucun chiffre (budget, marge, durée de campagne) n'est inventé : le pro saisit lui-même son budget et sa marge.

## Principe
Zone + offre + preuve + coût d'une réservation. Une campagne = une prestation d'appel (prix « dès » existant), une zone, 3 photos de sa galerie, un texte
« ce que je fais, où, et l'action ».

## Mesure et conseil de la semaine (aucun chiffre de clics affiché, décision du 30/11)
- Budget non saisi → le demander.
- Peu de clics, aucune réservation → changer le visuel.
- Beaucoup de clics, aucune réservation → revoir la page de réservation.
- Coût d'une réservation au-dessus de la marge → couper la campagne et changer une seule chose.
- Coût sous la marge deux semaines de suite → augmenter le budget par paliers.
- Sinon → continuer une semaine de plus.
Le seuil « peu / beaucoup » est un paramètre interne unique (`CAMPAIGN_CLICK_THRESHOLD`, `lib/campaigns/model.ts`), jamais montré au pro.

## Lancement dans le Gestionnaire de publicités Meta
Objectif Trafic ou Messages, zone, budget quotidien fixe saisi par le pro, emplacements ; chaque champ a un bouton « copier » et les visuels (4:5 et 9:16)
sont téléchargeables.

## Erreurs à éviter
Changer plusieurs choses à la fois, couper trop tôt une campagne sans lire le coût d'une réservation, envoyer le trafic vers une page qui ne réserve pas.
