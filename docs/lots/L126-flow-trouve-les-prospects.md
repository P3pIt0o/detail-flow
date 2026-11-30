# L126 — Flow trouve les prospects pros autour du detailer et prépare les messages

Risque : moyen (appel à l'API Google déjà configurée `GOOGLE_MAPS_API_KEY`, écritures dans le CRM du tenant ; aucun envoi automatique).
Dépend de : L125. Décision de Clément (29/11) : prospection automatique mise en avant, incluse dans l'essai gratuit.

## Décisions (déjà tranchées)
- LinkedIn : Flow écrit le message, le detailer l'envoie lui-même (bouton « Copier le message » + « Ouvrir LinkedIn »). Jamais d'envoi
  automatique sur LinkedIn (interdit par LinkedIn, risque de blocage du compte du detailer).
- E-mail : dans ce lot, bouton « Écrire l'e-mail » (ouvre la messagerie du detailer avec le message prérempli, `mailto:`). L'envoi par Flow
  viendra avec l'adresse dédiée à la prospection (lot suivant).
- Garde-fou de coût Google : au plus 20 résultats par recherche et 3 recherches par jour et par entreprise, réglables par variables d'env
  `FLOW_PLACES_MAX_RESULTS` et `FLOW_PLACES_MAX_PER_DAY` (documentées dans `.env.example`). Ce n'est pas une règle commerciale.

## À faire
1. **« Trouver des prospects »** (page /admin/flow) : catégories garages indépendants, revendeurs de voitures d'occasion, loueurs, concessions,
   entreprises avec véhicules de service ; centre = adresse ou zone d'intervention du detailer, rayon pré-rempli (20 km, modifiable).
   Recherche Google Places côté serveur, résultats ajoutés au CRM (kind = pro, source = FLOW, statut Nouveau), sans doublon (même place_id ou
   même téléphone dans l'entreprise). Afficher nom, ville, distance, téléphone, site.
2. **Messages prêts à l'emploi** par canal (visite, téléphone, e-mail, LinkedIn), personnalisés avec le nom du prospect, la ville, le nom et
   les prestations du detailer ; ton professionnel, vouvoiement ; repris de la fiche STRATÉGIE (essai proposé plutôt qu'un contrat).
3. **Suivi** : sur chaque prospect, « Contacté » enregistre la date ; Flow propose une relance 3 jours après dans le bloc Aujourd'hui (L125) ;
   statut Rendez-vous pris / Client / Perdu comme le CRM existant.
4. Messages d'erreur clairs (quota du jour atteint, clé Google absente : « La recherche de prospects n'est pas encore activée »).

5. **Angle de prospection par prospect** (décision de Clément, 29/11 : « Flow analyse tout ce que propose le detailer et propose des angles ») :
   pour chaque prospect, Flow croise le type d'entreprise avec les prestations et les prix **réels** du detailer (catalogue DetailFlow) et
   affiche « Pourquoi lui » + « Quoi lui proposer » + le message adapté. Règles de départ (dans `lib/flow/angles.ts`, testées) :
   - garage / revendeur d'occasion → préparation des véhicules avant vente ou restitution (prestation intérieur + extérieur du detailer) ;
   - loueur → remise en état entre deux locations, passage régulier ;
   - concession → préparation avant livraison au client ;
   - entreprise avec véhicules de service → entretien mensuel sur place (si le detailer se déplace) ;
   - si le detailer propose la céramique / le polissage → angle « valorisation » pour les véhicules haut de gamme.
   La « formule » proposée est construite à partir des prestations et prix du detailer (ex. « 4 préparations par mois : 4 × votre prix
   Nettoyage complet »), jamais avec un prix inventé ; si une prestation utile manque au catalogue, Flow le signale (« Ajoutez une prestation
   Préparation avant vente pour démarcher les garages »).
   Les angles sont classés : le plus adapté au detailer en premier (prestations qu'il a, zone, à domicile ou en atelier).

## Très intuitif (exigence de Clément, 29/11)
Pensé pour un detailer ou une toiletteuse sur le terrain, au téléphone, les mains occupées : une question par écran, valeurs déjà
remplies, 3 touches maximum pour toute action courante, gros boutons en bas d'écran, phrases courtes sans jargon, retour immédiat à chaque
geste, rien à paramétrer pour commencer (Flow démarre avec des réglages sensés). Chaque écran est validé sur l'aperçu avant le code.

## Réutilisable dans GroomFlow (décision de Clément, 29/11)
Flow doit pouvoir être repris tel quel dans GroomFlow (fork de DetailFlow, même cœur) :
- tout le code de Flow dans `lib/flow/` et `components/flow/`, sans mot du métier dans la logique (pas de « voiture », « detailing », « jantes »…) ;
- tout ce qui est propre au métier (textes, angles de prospection, conseils, questions fréquentes, référentiel, catégories Google) dans un
  **pack métier** : `lib/flow/packs/detailing/*` ; le reste du code ne lit que l'interface du pack (`getFlowPack()`), choisi par une constante ;
- nom, couleurs et voix de la marque via le module de marque existant (jamais « DetailFlow » en dur dans Flow) ;
- migrations additives et noms de tables neutres (`flow_*`), pour un cherry-pick sans conflit ; GroomFlow n'aura qu'à ajouter
  `lib/flow/packs/toilettage/*`.

## Tests
Résultats Google simulés (aucun appel réseau en test) : ajout au CRM, dédoublonnage, limite par recherche et par jour, rayon ; messages générés
pour chaque canal sans champ vide ; relance proposée à J+3 ; companyId uniquement depuis requireCompanyMember() ; tenant B ne voit ni ne modifie
les prospects de A ; aucune requête Google sans clé ; angle et formule pour chaque type d'entreprise, calculés uniquement avec les prestations
et prix du detailer, signalement d'une prestation manquante.

## Décisions (30/11, 12 h 55) — réponses à la revue métier, à appliquer telles quelles
- Nombre de passages : total mensuel affiché SEULEMENT pour le garage, avec l'exemple de la fiche (4 préparations par mois). Revendeurs, loueurs,
  concessions et flottes : prix à l'unité seulement, aucun total ni nombre de passages proposé (aucun chiffre inventé). Clément peut changer plus tard.
- Les trois textes reprennent MOT POUR MOT l'aperçu validé : message de visite « Je prépare les véhicules avant restitution ou avant vente… » (avec le
  prénom du pro) ; bloc Aujourd'hui « Vous les avez contactés il y a N jours. » (N calculé, jamais faux : nombre réel de jours) ; bandeau « N y étaient déjà ».
