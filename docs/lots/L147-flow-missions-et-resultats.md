# L147 — Flow va jusqu'au bout : des missions avec une suite, et « ce que Flow vous a rapporté »

Risque : moyen (affichage et suivi, s'appuie sur les tables de L137 ; migration additive seulement si une colonne manque). Dépend de L137 (en ligne) et L146.
Johnny DetailFlow (ouvrier 3, compte de Cindy). Modèle : sonnet. Aperçu `.lot-state/L147.apercu.html` approuvé automatiquement ; fusion contrôlée (envois à des tiers).
Demande de Clément (02/12, 14 h 45) : « Une fois qu'on a vu qu'il y avait 18 garages autour de nous et qu'on les a tous contactés, on fait quoi ?
On reste sur notre faim. Il faut vraiment que ce soit indispensable. »

## 1. Une mission n'est jamais une impasse
Chaque proposition de Flow devient une mission en étapes, et Flow affiche toujours l'étape suivante. Exemple « garages » :
1. Trouver les garages, concessions et loueurs autour de vous (existant).
2. Contacter (existant, prospection L137).
3. Relancer ceux qui n'ont pas répondu, une seule fois, après 5 jours ouvrés (règle L137 : au plus un premier envoi et une relance).
4. Suivre les réponses : le detailer marque « intéressé », « pas intéressé », « à rappeler » en une touche (ou Flow le détecte quand la réponse arrive).
5. Pour les intéressés : Flow prépare une proposition pro (formule et tarif pris dans la grille du detailer, jamais inventés) et un rendez-vous.
6. Partenaire gagné : il devient un client pro avec son historique ; Flow propose ensuite le cercle suivant (autre type d'entreprise ou zone plus large).
Quand tout un cercle est traité, Flow le dit et propose la suite au lieu de reproposer la même chose. Même logique pour les autres missions
(clients à relancer, avis, offre jours calmes) : chaque mission a un résultat visible et une suite.

## 2. « Ce que Flow vous a rapporté » (haut de la page Flow et point du jour)
Uniquement à partir des vraies données du detailer, sur les 30 derniers jours :
- rendez-vous pris par des clients relancés par Flow (et leur montant) ;
- rendez-vous sauvés de la pluie (décalés au lieu d'être annulés) ;
- partenaires pros gagnés et leurs rendez-vous ;
- gain des changements de prix acceptés (L141).
Rien à montrer : la phrase dit franchement « Pas encore de résultat ce mois-ci » et propose la mission la plus utile. Aucun chiffre estimé présenté comme réel.

## 3. Pourquoi rien ne part : le dire
Si un mode est laissé en « je valide » ou si un prospect n'a pas d'adresse e-mail, Flow l'affiche clairement dans la mission
(« 12 garages n'ont pas d'adresse e-mail publique : appeler ou passer ? ») avec l'action en une touche.

## Règles
Aucun emoji, aucune mention d'IA, vouvoiement ; aucun prix, taux ou chiffre inventé ; respect des désinscriptions (flow_outreach_opt_outs) ;
`companyId` uniquement depuis `requireCompanyMember()` ; tenant B ne voit rien du tenant A.

## Tests
Mission garages : étapes dans l'ordre, une seule relance, cercle suivant proposé quand tout est traité ; « rapporté » = somme des vrais rendez-vous ;
sans données → phrase franche ; prospect sans e-mail signalé ; isolation des tenants.

## Délégation de Clément (26/11)
Si une décision métier manque, prends l'option la plus logique et la plus prudente, écris-la dans ton rapport sous « Décisions prises par délégation », et continue.
Jamais de prix, montant, taux, commission, remise ou durée d'essai inventés.
