# L141 — « Flow vérifie mes prix » et les bilans proactifs de Flow (le detailer se sent soutenu)

Risque : critique (modification des prix d'un tenant, données agrégées entre entreprises). Dépend de : L137. Johnny (ouvrier 3, compte de Cindy).
Modèle : sonnet. Aperçu `.lot-state/L141.apercu.html` approuvé automatiquement (feu vert de Clément), puis code.
Demande de Clément (01/12, 17 h 22) : « Que Flow propose, par exemple, de vérifier le prix des prestations, de voir s'ils peuvent améliorer les prix.
Qu'il propose toujours des améliorations, que le detailer se sente soutenu, qu'il prenne confiance. […] Dès qu'il clique sur "Vérifier mes prix",
une petite fenêtre : Flow a vu que telle prestation, il faut la mettre plus élevée, ou celle-ci n'est pas assez longue par rapport au temps passé.
Que tout soit lié. Il faut le rendre possible si ça ne l'est pas. »

## 1. « Vérifier mes prix » (bouton dans Flow, proposé aussi dans le point du jour une fois par mois)
Une fenêtre (feuille du bas sur mobile) qui liste au plus 3 constats, du plus rentable au moins rentable, chacun avec la raison en une phrase et un
bouton d'action. Uniquement à partir des vraies données du detailer :
1. **Durée sous-estimée** : durée prévue de la prestation vs durée réelle (débriefs L129 « durée sous-estimée », heure de fin réelle quand elle
   existe). Ex. « Votre Intérieur complet est prévu 2 h, vous y passez 2 h 45 en moyenne sur vos 6 dernières : passer à 2 h 45 ? » → [Mettre à jour la durée].
2. **Taux horaire faible** : prix ÷ durée réelle par prestation, comparé à la moyenne de ses autres prestations. Ex. « Votre Lavage complet vous
   rapporte 38 € de l'heure, vos autres prestations 55 € : +15 € le remettrait au niveau. » → [Voir l'effet] [Appliquer].
3. **Prestation très demandée** : agenda plein sur cette prestation plusieurs semaines de suite → hausse prudente proposée (+5 à +10 %).
4. **Comparaison anonyme** avec les detailers DetailFlow de la même région pour le même type de prestation, SEULEMENT si au moins 5 entreprises
   (règle de L129), médiane et écart affichés, jamais un nom, jamais un prix individuel.
5. **Option manquante** : beaucoup de débriefs « véhicule très sale / poils » sans option facturée → proposer l'option (ex. +30 €).
- **[Voir l'effet]** : simulation simple « avec ce prix, sur vos 30 derniers jours, vous auriez gagné X € de plus » (calcul sur ses données).
- **[Appliquer]** : confirmation explicite, modification du prix ou de la durée dans sa grille (tous gabarits ou un seul), historique conservé et
  bouton « Annuler ce changement ». Jamais de modification sans son accord, même si « Flow s'en occupe » est activé.
- Pas assez de données (moins de 3 prestations concernées) : Flow le dit franchement et propose de noter ses durées réelles après chaque visite.
- Aucun chiffre inventé ; tous les montants en centimes ; arrondis à l'euro à l'affichage.

## 2. Les bilans proactifs (Flow propose toujours quelque chose)
Même mécanique (bouton + fenêtre de 1 à 3 constats + action en un geste), un bilan proposé à la fois, au bon moment :
- **Mes prix** (ci-dessus) — 1 fois par mois.
- **Ma page de réservation** : photos manquantes, prestation sans description, pas de prix « dès », pas d'acompte → [Corriger].
- **Mes avis** : clients satisfaits sans demande d'avis depuis 30 jours → [Préparer les demandes].
- **Mon agenda** : jours creux récurrents → [Créer une offre jours calmes].
- **Mes clients à relancer** : clients sans visite depuis plus de 3 mois → [Préparer les relances].
Chaque bilan finit par une phrase d'encouragement factuelle, jamais mièvre (ex. « Votre taux de retour est bon : 4 clients sur 10 reviennent. »).
Le detailer peut couper chaque bilan dans « Ce que Flow fait pour moi » (L137).

## 3. Tout est lié
Les bilans lisent la même mémoire que Flow (cerveau L129, débriefs, plan de la semaine L137) : un constat accepté ou refusé est retenu, Flow ne
repropose pas la même chose avant 30 jours, et le plan de la semaine peut contenir une action issue d'un bilan.

## Tests
- Durée sous-estimée (6 visites), taux horaire faible, prestation très demandée, comparaison anonyme seulement à partir de 5 entreprises.
- [Appliquer] exige la confirmation, garde l'historique, [Annuler] revient à l'ancien prix ; tenant B ne lit ni ne modifie rien du tenant A ;
  la médiane régionale ne révèle aucun prix individuel.
- Pas assez de données → message franc, aucun constat inventé.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
