# L157 — Page publique de réservation plus claire + liste des entreprises du super-admin lisible sur téléphone

Fait par Apollon (après L156). Risque : moyen (affichage de la page publique de réservation et de la console super-admin ; aucune règle de
réservation, de prix ou de paiement modifiée ; aucune migration attendue).
Demande de Clément (06/12, 20 h 24) : « Fais-moi des visuels d'amélioration. Il faut vraiment que ce soit intuitif. » Corrections demandées
ensuite : vouvoiement, pas de ronds (ils ressemblaient à des cases à cocher), pas de bouton « Réserver un créneau » en bas. Validé à 23 h 20.
Aperçu validé : `lots/L157-medias/ameliorations-public-admin.png` (source HTML à côté). Le suivre fidèlement.
Modèle : sonnet. Textes en vouvoiement, sans emoji, aucune mention d'IA.

## 1. Page publique de réservation (lien /r/<slug> et /book/<slug>)
- Photo de couverture du detailer en haut (si renseignée ; sinon dégradé bleu DetailFlow), logo en rond carré ; sans logo : initiale sur fond
  bleu (plus jamais de grand carré blanc).
- Nom, puis pastilles : ville, « À domicile » / « En atelier » selon les réglages existants.
- Bouton « Appeler » avec le numéro mis en forme lisiblement (ex. +32 492 10 68 26), lien tel: cliquable.
- Titre « Choisissez votre prestation ». Carte par prestation : nom, « dès X € », durée en pastille, 3 éléments inclus au plus en liste avec des
  COCHES (pas de ronds), puis « + N autres inclus » qui déplie le reste ; gros bouton bleu « Réserver » par carte (bien contrasté).
  Les « ✓ » tapés dans les descriptions par le detailer sont transformés en éléments de liste propres (découpage sur ✓, « + » et retours ligne).
- Badge « Conseillé » optionnel, choisi par le detailer sur une prestation (réglage existant s'il y en a un ; sinon ne pas l'afficher).
- Section « Nos réalisations » avec les photos avant/après si le detailer en a ; masquée sinon.
- Pied : « Réservation propulsée par DetailFlow ». Pas de bouton fixe en bas.

## 2. Super-admin : « Toutes les entreprises »
- Tout tient dans la largeur d'un téléphone (aujourd'hui des boutons dépassent à droite).
- En haut : 3 chiffres réels (entreprises, nouvelles sur 7 jours, sans réservation), une recherche, des filtres (Toutes, Nouvelles, Sans
  réservation, Payantes, Lifetime).
- Carte compacte par entreprise : initiales, nom, slug, pastilles (Nouveau aujourd'hui, Compte activé, offre), 3 infos (créée le, réservations,
  site public), UN seul lien de réservation (supprimer le doublon /reservation?tenant=… quand le lien court existe), un bouton principal
  « Ouvrir son admin » et « Copier le lien » ; le reste dans le menu « ⋯ » (copier les accès, ouvrir sa page, licence et droits, réinitialiser le
  mot de passe, désactiver — avec confirmation).
- Alerte douce quand une entreprise n'a encore aucune réservation 2 jours après sa création, ou pas de prestation : « Prestations pas encore
  renseignées. Lui proposer de le faire à sa place ? » + bouton « Envoyer un message » (ouvre l'e-mail/le téléphone du compte ; aucun envoi automatique).

## Règles et tests
- Page publique : aucune donnée d'un autre tenant ; prix et durées lus comme aujourd'hui (aucun calcul nouveau).
- Super-admin : accès réservé au super-admin existant ; actions sensibles inchangées côté serveur.
- Tests : découpage des inclus (✓ / + / lignes), « + N autres », numéro mis en forme, un seul lien de réservation affiché, filtres du super-admin.
- Aperçu `.lot-state/L157.apercu.html` repris de l'aperçu validé.

## Décision de Clément (06/12, 23 h 45) : page publique PRIORITAIRE, nouvelle version de référence
« La page des detailers comme Thimawash est prioritaire, c'est l'image principale de DetailFlow. » Il a montré la page d'un concurrent
(bandeau, logo, liens réseaux, suppléments, prestations avec durée et bouton Réserver) et demandé mieux. Référence visuelle désormais :
`lots/L157-medias/page-publique-v2.png` (source HTML à côté ; la photo est un exemple, le nom, les prix et les avis sont fictifs).
Elle remplace la partie « page publique » de ameliorations-public-admin.png (la partie super-admin de cet aperçu reste valable).

Haut de page :
- Photo de couverture du detailer en pleine largeur avec dégradé vers le fond ; logo (ou initiale) qui chevauche la photo, nom à côté.
- Pastilles : ville et « se déplace » / « En atelier » ; pastille verte « Prochain créneau : demain 9 h » calculée avec le moteur de
  disponibilités existant (lib/booking, sans le modifier) ; masquée si aucun créneau dans les 14 jours ou si le calcul est trop coûteux.
- Courte présentation du detailer si elle est renseignée.
- 4 boutons d'action : Appeler (principal), Itinéraire (seulement avec une adresse d'atelier), Instagram, Écrire (e-mail ou
  WhatsApp) ; chaque bouton n'apparaît que si l'information existe.
- Filtres par catégorie (Tout, Intérieur…) seulement si les prestations ont des catégories ; sinon pas de filtres.
- Carte par prestation : vignette photo si la prestation en a une, nom, « DÈS » + prix, pastilles durée et « Conseillé », 3 inclus avec
  coches + « + N autres inclus », bouton Réserver large ; sur la prestation conseillée, le bouton affiche le prochain créneau.
  Les autres cartes ont un bouton plus discret.

Bas de page (chaque bloc masqué si l'information n'existe pas, rien d'inventé) :
- « Options à ajouter » : suppléments et leurs prix s'ils existent dans les données (sinon masqué ; ne pas créer de modèle de données ici).
- Mentions importantes (ex. « non compris ») dans un encadré discret, sans emoji.
- « Nos réalisations » : photos avant/après avec curseur à glisser, plusieurs paires en défilement.
- « Ce qu'en disent les clients » : uniquement des avis réels déjà présents dans DetailFlow (note moyenne, nombre, dernier avis) ;
  masqué sinon. Jamais d'avis fictif.
- « Infos pratiques » : zone d'intervention, horaires, moyens de paiement, d'après les réglages existants.
- Pied discret « Réservation propulsée par DetailFlow ». Toujours pas de bouton fixe en bas.
Performance : images optimisées (next/image), page rapide sur téléphone ; vérification visuelle téléphone obligatoire dans l'aperçu.

## Décision de Clément (06/12, 23 h 47) : résumé des avis « comme Amazon »
Dans « Ce qu'en disent les clients » (aperçu page-publique-v2.png, écran bas de page) : note moyenne et nombre d'avis, puis un court
résumé de 2 à 3 phrases de ce que disent tous les avis, des pastilles des points qui reviennent avec le nombre d'avis qui les citent
(points négatifs récurrents compris, en jaune, pour rester crédible), la mention « Résumé automatique des N avis clients, mis à jour à
chaque nouvel avis », puis le dernier avis et « Voir les N avis ».
- Source : uniquement la table `reviews` existante (avis visibles du tenant). Jamais d'avis ni de point inventé : le résumé ne reprend
  que ce qui est écrit dans les avis.
- Génération : client IA existant de Flow (lib/flow/ai/client.ts, modèle par défaut, garde de lib/flow/ai/guard.ts). Uniquement à
  partir de 5 avis visibles ; régénéré seulement quand un avis est ajouté, modifié ou masqué (jamais à chaque visite) ; résultat
  stocké (table ou colonne additive, migration idempotente non exécutée par l'agent). Sans clé configurée ou en cas d'erreur : le bloc
  résumé est masqué et la page affiche simplement la note et les avis.
- Le detailer peut masquer le résumé depuis ses réglages (il ne peut pas le réécrire).
- Ne pas écrire « IA » sur la page : la mention est « Résumé automatique ».
- Tests : moins de 5 avis → pas de résumé ; pas de nouvel appel si les avis n'ont pas changé ; le tenant B ne voit jamais le résumé
  ni les avis du tenant A ; un avis masqué n'entre pas dans le résumé.

## Décision de Clément (07/12 03:14) — tranchée par Apollon par délégation
Décision : le plan est modifiable par délégation de Clément (fiche, § « Délégation de Clément »). L'agent doit donc ajouter au plan une section « Décisions prises par délégation » qui reprend chaque point des deux relectures sous la forme « corriger comme proposé par le relecteur », ou à défaut l'option la plus simple et la plus prudente, sans aucune valeur chiffrée nouvelle. Il corrige ensuite tous les points majeurs sans en reporter aucun, et il garde le périmètre de la fiche et de l'aperçu validé (pas de nouveau réglage, pas de migration, aucun calcul de prix). Si la garde refuse l'écriture dans `.lot-state/`, le développeur applique cette mise à jour du plan à la main (skill `ecriture-plan-garde`) et l'agent ne la contourne pas. Je n'ai pas pu lire les points des relectures : la garde a bloqué la commande, et je n'ai pas essayé autrement.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décision de Clément (09/12 07:53) — tranchée par Apollon par délégation
Décision : abandonner la détection de mots et afficher la description de la prestation telle que le detailer l'a saisie. On ne la découpe en liste à coches que quand chaque ligne commence par une coche ✓ ou une puce saisie par le detailer, sans interpréter « option », « supplément » ni « exclu ». Dans tous les autres cas, c'est du texte simple, sans coche ni mention « inclus ». Cela coupe la série de corrections sans fin et ne risque pas d'afficher « inclus » à tort un supplément payant.

Les points mineurs ne bloquent pas le lot. Il faut seulement les signaler à Clément dans le rapport. Cela couvre les images `unoptimized` et le lien « Copier le lien », qui mène encore à `/book/<slug>`. Cela couvre aussi les prestations de démonstration restées publiques, ainsi que le créneau calculé avec la durée la plus courte et la requête d'avis sans limite. Le développeur doit refaire le plan avec cette décision et le faire réapprouver.

## Décisions de Clément (09/12 05 h 12)
(Reprises du plan approuvé ; le message d'origine n'était pas disponible dans la session de nuit.)
1. Résumé des avis rétabli : note moyenne et nombre d'avis, résumé de 2 à 3 phrases, pastilles des points récurrents avec le nombre d'avis qui les citent (négatifs en jaune), mention « Résumé automatique des N avis clients, mis à jour le … ». Au plus UNE régénération par jour et par entreprise ; jamais d'appel à chaque création/modification d'avis ; régénération différée avec verrou anti-doublon. Publié seulement si la case « Afficher le résumé des avis » est cochée (`Paramètres > Avis`). Stockage : `scripts/l157-review-summary-v2-migration.sql`.
2. Lien de la page publique : `/r/<slug>` affiché et copié partout dans le super-admin. `/book/<slug>` reste inchangé (redirection dans un lot suivant).

## Pour les clients
Votre page de réservation affiche en deux lignes ce que vos clients disent de vous. Rassurant avant de réserver.
