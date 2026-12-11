# L151 — Flow plus clair et moins répétitif : ce qu'il a fait, une proposition qui change, des réglages lisibles

Fait par Johnny (ouvrier 3, compte de Cindy), juste après la mise en ligne de L146. Risque : moyen (affichage et règles de proposition de Flow ;
aucun paiement, aucun prix ; migration additive seulement si un champ manque pour mémoriser les propositions écartées).
Dépend de : L146 (accueil « une chose à la fois ») et L147 (missions) en ligne.
Demande de Clément (05/12, 12 h 23, captures de l'accueil et des réglages) : « Il faut vraiment améliorer Flow. On ne comprend pas vraiment ce que
c'est, ce n'est vraiment pas intuitif, c'est redondant, il fait tout le temps la même chose. »
Aperçu validé à reprendre : `lots/L151-medias/apercu.html` (copier dans `.lot-state/L151.apercu.html`, approuvé automatiquement).
Modèle : sonnet (plus aucun opus).

## Constats sur les captures
- L'accueil propose tous les jours la même chose (« Demandez un avis à vos 3 derniers clients »), même quand les demandes d'avis sont réglées sur
  « Flow s'en occupe ».
- Rien ne montre ce que Flow a déjà fait : on ne comprend pas à quoi il sert.
- Réglages : une grande carte par automatisation avec trois gros boutons, très long et répétitif ; la prospection affiche « Flow s'en occupe »
  sélectionné ET un message rouge « pas encore disponible : rien ne part » (contradictoire).

## Décisions (déjà tranchées)
### 1. Accueil (sur la base de L146)
- Sous « Bonjour … » : un encadré « Cette semaine, Flow a travaillé pour vous » avec les VRAIES actions des 7 derniers jours (demandes d'avis
  envoyées, clients relancés, rendez-vous décalés pour la pluie, publications, e-mails de prospection) ; données de L137/L147. Rien fait :
  l'encadré n'apparaît pas. Aucun chiffre estimé.
- Une seule proposition mise en avant (L146), avec une ligne « pourquoi aujourd'hui » (ex. « Nouveau aujourd'hui », « Son dernier passage date du 2 août »).
### 2. Règles anti-répétition (le cœur du lot, côté serveur, testées)
- Une proposition écartée (« Pas maintenant ») ou ignorée revient au plus tôt dans 3 jours, puis 7 jours, puis 14 jours ; jamais deux jours de suite.
- Même type de proposition (avis, relance, prix, prospection, Instagram…) au plus une fois par semaine en tête, sauf événement nouveau
  (nouvelle prestation terminée, nouveau client absent, pluie annoncée).
- Une automatisation réglée sur « Automatique » n'est JAMAIS proposée : Flow la fait et elle apparaît dans « Cette semaine, Flow a… ».
  Réglée sur « Arrêté » : jamais proposée non plus.
- Une proposition faite disparaît jusqu'à ce que la situation change (ex. avis : seulement pour les clients qui n'en ont pas encore reçu).
- Quand il ne reste rien de nouveau : « Rien de nouveau aujourd'hui » + la mission la plus utile de L147, jamais une redite.
### 3. Réglages « Ce que Flow fait pour moi » (comme l'aperçu, écrans 2 et 3)
- Une phrase d'explication en haut, la pause en interrupteur, puis une ligne par automatisation : nom, petite phrase avec le réglage actuel,
  pastille d'état « Automatique » (vert) / « Me demande » (bleu) / « Arrêté » (gris) / « Bientôt » (orange).
- Un toucher ouvre une feuille du bas : explication, trois choix en boutons radio avec une phrase chacun, le réglage utile en un champ,
  « Voir le message qui part », bouton « Enregistrer ».
- Prospection par e-mail tant que l'adresse d'envoi n'est pas configurée (`outreachDomain()` vide) : pastille « Bientôt », choix désactivés,
  phrase « Disponible dès que l'adresse d'envoi est prête. » ; plus jamais de message rouge contradictoire.
- Libellés : « Automatique », « Me demande avant », « Arrêté » partout (accueil, réglages, page Flow).
### Règles communes
- `companyId` uniquement depuis `requireCompanyMember()` ; tests tenant A / tenant B sur l'encadré « Cette semaine » et les propositions.
- Charte : listes à filets, un seul bouton bleu plein par écran, cibles ≥ 44 px, texte ≥ 14 px, contraste ≥ 4,5:1.
- Aucun emoji, aucune mention d'IA, vouvoiement ; textes métier dans `lib/flow/packs/…` (réutilisable GroomFlow).

## Tests
- Anti-répétition : écartée → pas le lendemain, revient à J+3 puis J+7 ; même type pas deux fois dans la semaine ; « Automatique » et
  « Arrêté » jamais proposés ; avis seulement aux clients sans demande.
- Encadré « Cette semaine » : vraies actions seulement, absent si rien, tenant B ne voit rien du tenant A.
- Réglages : prospection « Bientôt » sans domaine d'envoi ; enregistrement du choix ; « Voir le message ».

## Ajout du 05/12, 17 h 40 — page Flow (/admin/flow) simplifiée (Clément : « trop de texte, l'œil se perd »)
Aperçu à reprendre : `lots/L151-medias/apercu-page-flow.html` (+ `.png`). L'accueil L146 plaît (icônes en couleur bleu, violet, bleu clair,
violet foncé) : la page Flow prend le même langage visuel.
- Haut : titre « Flow » + une phrase ; « Cette semaine » en 3 tuiles chiffrées avec icône (vraies données, absentes si zéro partout) ;
  « À faire maintenant » = UNE seule action (un bouton bleu + « Pas maintenant ») ; « Plan de la semaine · n sur 3 » en liste à cocher avec barre de progression.
- Bas : « Missions en cours » (une ligne : icône, nom, prochaine étape, pastille « 2 / 6 ») ; « Idées de Flow » (une ligne par idée avec icône
  en couleur et chevron, sans phrase « ce que vous y gagnez » ni « Me le reproposer demain » sous chacune) ; « Réglages » (une ligne vers L151 §3).
- Un toucher sur une mission ou une ligne du plan : feuille du bas avec les étapes (faite / en cours / à venir), UN bouton, puis les choix
  « Il a répondu / Rendez-vous pris / Client gagné » une seule fois chacun (corrige le libellé « Réponse » affiché deux fois).
- Supprimer les doublons : le bilan « Ce que Flow vous a rapporté », le lien « Prochaine action de votre plan » et le texte « Cette semaine :
  aucun e-mail… » disparaissent (leur information est dans les tuiles et le plan).
- Couleurs des icônes : celles de L146 (bleu, violet, bleu clair, violet foncé, rose pour Instagram, ambre pour les prix), via `lib/brand.ts`.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Pour les clients
Flow est plus clair : il vous dit ce qu'il a fait pour vous, ne répète plus la même proposition, et ses réglages se lisent d'un coup d'œil.
