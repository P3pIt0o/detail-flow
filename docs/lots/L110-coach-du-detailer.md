# L110 — Le coach du detailer : une suggestion utile chaque jour, adaptée à son activité

Risque : critique (données de l'entreprise lues pour personnaliser, notifications, e-mails). Demande de Clément (27/11) : « que l'application soit vraiment
une niche de savoir-faire : comme une IA qui aide le detailer chaque jour avec des suggestions, et il peut arrêter s'il veut ».

## Ce que voit le detailer
- Chaque jour, **une** suggestion courte (titre + 3 à 5 lignes + une action en un toucher) sur l'écran « Aujourd'hui » (L96), et en notification
  (notification de l'application installée, sinon e-mail du matin, au choix). Boutons « Utile », « Pas pour moi », « Plus tard ».
- Thèmes : **trouver des clients** (démarchage local, partenariats garages/concessions/entreprises, avis Google, réseaux), **publicité** (quand et comment
  lancer une campagne, lien vers le module pub L100 et le Programme Pub), **facturation et argent** (fixer ses prix, acompte, relancer un impayé, mentions
  de facture — lien vers L107), **technique** (méthodes pas à pas pour les débutants : intérieur, lavage sans rayures, décontamination, polissage,
  céramique, cuir, textiles, odeurs), **produits** (quel type de produit pour quelle tâche, précautions, dilutions à vérifier sur l'étiquette du fabricant).
- **Personnalisé** sans rien demander de plus : niveau (débutant / confirmé, question posée une fois à l'inscription, modifiable), lieu (domicile / atelier),
  et la situation réelle lue dans ses données : agenda vide les prochains jours → idées pour trouver des clients ou lancer une pub ; factures impayées →
  relance ; peu d'avis → demander des avis ; saison (pollen, sel de déneigement, avant l'été) → offre adaptée.
- **Il peut tout arrêter** (un interrupteur dans « Messages » des réglages), ou seulement certains thèmes, ou changer l'heure. Respect immédiat.

## Le savoir-faire (bibliothèque de conseils)
- Bibliothèque versionnée dans le dépôt (`content/conseils/*.md`, un fichier par conseil : thème, niveau, conditions d'affichage, texte, action) :
  **au moins 120 conseils** pour démarrer, écrits en français simple, vouvoiement, sans marque de produit imposée, sans chiffre inventé (un exemple de prix
  est marqué « exemple »), sans promesse de résultat ; règles de sécurité pour les produits (gants, aération, test sur zone cachée, fiche de données de
  sécurité du fabricant). Aucune mention d'IA.
- Sources de savoir-faire fournies par Clément (conseils échangés dans son groupe de detailers) : **résumées et reformulées, jamais copiées mot pour mot,
  sans nom ni numéro de personne** ; déposées dans `~/lots-a-venir/L110-medias/` quand elles arrivent.
- Choix du conseil du jour par règles simples et testées (pas de répétition avant d'avoir épuisé le thème, priorité aux situations urgentes). Une version
  plus tard avec un assistant qui répond aux questions pourra s'appuyer sur la même bibliothèque.

## Technique
Feature disponible pour toutes les formules (c'est l'argument « niche de savoir-faire ») ; e-mails via Resend avec désinscription en un clic ;
notification de l'application si l'installation le permet ; aucune donnée d'une entreprise utilisée pour une autre (tests tenant B ≠ A) ; migration
additive (préférences, historique des conseils vus), exécutée par Clément.
Aperçu : la suggestion sur « Aujourd'hui », la notification, l'écran de réglage (téléphone).

## Décision de Clément (06/12, confirmée par écrit à 23 h 05)
- Objet et pied des e-mails, menu à 3 choix : garder les libellés du code quand ils sont plus explicites que l'aperçu (écart accepté).
- Corriger les autres points MAJEUR de la revue métier, puis relancer les relectures (la garde 2.1.10 autorise 3 relances).

## Décisions prises par délégation (revue métier du 07/12)
- La carte « Aujourd'hui » ne demande que le niveau (comme l'aperçu) ; l'envoi du matin se choisit dans « Mon coach ».
- Un thème coupé retire aussitôt le conseil du jour déjà affiché ; le suivant arrive le lendemain.
- Jamais deux conseils urgents (impayés, agenda vide, peu d'avis) deux jours de suite ; les autres jours, la rotation continue.

## Décisions prises par délégation (2e revue métier du 07/12)
- Plusieurs situations urgentes durables (impayés, agenda vide, peu d'avis) : elles alternent, la moins récemment servie d'abord.
- Aucun conseil n'ouvre les réductions automatiques : démarchage et publicité mènent à l'écran du lien de réservation (« Voir mon lien », au lieu de la copie directe montrée dans l'aperçu : écart accepté), les propositions de formule aux prestations, le devis aux demandes.
- Premier affichage de la carte : « Conseil du jour » et la question seuls, comme l'aperçu.

## Décisions prises par délégation (3e revue métier du 07/12)
- Formule sans « Mes produits » : les conseils concernés ouvrent les prestations (« Voir mes prestations »), sur la carte et dans l'e-mail.
- Jamais deux conseils urgents d'affilée, même si le pro ne vient qu'un jour sur deux (idem pour les conseils de saison).
- Un conseil urgent déjà vu revient au plus tôt 30 jours après ; entre-temps, la rotation des thèmes continue.

## Décisions prises par délégation (4e revue métier du 07/12)
- Conseil dont l'onglet de réglages est masqué (réservation seule, site sur mesure) : il ouvre les prestations (« Voir mes prestations »), sur la carte et dans l'e-mail.
- Même règle pour une page entière masquée par un site sur mesure (ex. « Voir mon lien » chez Cleanyzer).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
