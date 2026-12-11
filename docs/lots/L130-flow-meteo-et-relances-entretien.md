# L130 — Flow : météo et relances d'entretien automatiques

Risque : moyen (appel à un service météo gratuit côté serveur, messages aux clients du detailer selon ses autorisations Flow ; aucun paiement).
Décision de Clément (29/11, 6 h 32) : à faire en même temps que le reste de Flow, pour mercredi. Fait en parallèle de L125 (ne l'attend pas) :
réglages propres dans une table additive `flow_automation_settings` (companyId, météo activée, relances activées) ; L125 les affichera ensuite.

## Décisions (déjà tranchées)
- **Météo** : prévisions par la ville de l'entreprise (API Open-Meteo, gratuite, sans clé ; URL en variable `FLOW_WEATHER_API_URL` avec cette
  valeur par défaut). Si pluie forte ou gel prévus sur un rendez-vous à domicile ou en extérieur dans les 48 h, Flow le signale au detailer
  dans le point du jour avec « Proposer un autre créneau au client ? » (Oui → message au client avec le lien pour décaler). Jamais de
  décalage sans l'accord du detailer.
- **Après l'hiver / après des épisodes de sel ou de pollen** (règle par saison dans le pack métier) : Flow propose une offre à envoyer aux
  anciens clients (prestation choisie dans le catalogue du detailer, son prix ; pas de remise inventée, la remise éventuelle est saisie par
  le detailer).
- **Relances d'entretien** : chaque prestation peut avoir un délai de relance (pack métier par défaut : céramique 6 mois, nettoyage complet
  3 mois ; modifiable par prestation, désactivable). Le jour venu, Flow prépare le message au client avec le lien de réservation ; envoi seul
  si le detailer l'a autorisé, sinon proposé dans le point du jour. Un client ne reçoit pas deux relances en moins de 30 jours.
- Messages au client : SMS (dans les SMS offerts) ou e-mail selon ce que le client a donné ; lien de désinscription.

## Très intuitif (exigence de Clément, 29/11)
Une question par écran, valeurs déjà remplies, 3 touches maximum, gros boutons en bas, phrases courtes sans jargon, rien à paramétrer pour commencer.

## Réutilisable dans GroomFlow (décision de Clément, 29/11)
Code dans `lib/flow/` sans mot du métier ; tout ce qui est propre au métier (saisons, délais de relance, produits pré-remplis) dans le pack
métier `lib/flow/packs/detailing/*` ; tables `flow_*` additives ; marque via le module de marque.

## Tests
Service météo simulé : alerte pluie/gel → proposition au detailer, rien d'envoyé sans accord ; offre de saison avec le prix du catalogue ;
relance au bon délai, pas deux relances en 30 jours, désinscription respectée ; tenant B ne voit ni n'envoie rien pour A.

## Décisions de Clément (29/11, 14 h 23)
- SMS de Flow : seulement les SMS offerts, aucune réserve pour les rappels, pas de plafond mensuel en plus ; quand il n'y en a plus, Flow passe par e-mail.
- Aperçu : Clément valide les textes modifiés après les relectures (titre météo « … demain pour le rendez-vous de 10:00 », « Pour annuler et choisir un autre créneau », « à partir de », « Remise à appliquer vous-même à l'encaissement »). Pas de nouvel aperçu à faire valider.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
