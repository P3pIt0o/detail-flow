# L136 — Flow expliqué aux débutants et qui donne envie d'essayer

Risque : moyen (interface et textes, aucune migration, aucun paiement, aucun prix).
Dépend de : L129 (point du jour) fusionné dans main.
Demande de Clément (30/11, 22 h 31 et 22 h 33) : « Il faudrait le rendre plus intuitif, on ne comprend pas tout si c'est une personne novice. » — « Il faut vraiment expliquer à quoi sert Flow, que ce soit vendeur, que les gens aient envie d'essayer, c'est ça notre point fort. » — « Lance L136 » (22 h 37).
Aperçu à produire d'abord (`.lot-state/L136.apercu.html`) : approuvé automatiquement (feu vert de Clément), il le regarde ensuite.
Les noms de clients visibles sur ses captures sont des données fictives : ne pas s'en servir.

## Décisions (déjà tranchées, par délégation)
### 1. Première ouverture de Flow (une seule fois par entreprise, puis plus jamais)
- 3 écrans plein écran, un bénéfice par écran, une phrase courte + une illustration simple (icône au trait, couleurs de `lib/brand.ts`, aucun emoji) :
  1. « Je trouve des clients professionnels autour de vous. » — sous-titre : « Garages, concessions, loueurs : je vous dis qui contacter et je prépare le message. »
  2. « Je relance vos clients au bon moment. » — sous-titre : « Quand l'entretien approche ou que la météo est favorable, vos clients reçoivent un message de votre part. »
  3. « Je prépare vos publications Instagram. » — sous-titre : « Vos photos de prestations deviennent des publications prêtes à partir. »
- Bouton unique en bas : « Suivant », puis « Essayer Flow » sur le dernier écran (ouvre le questionnaire existant de L125). Lien discret « Passer ».
- Vu = enregistré (préférence existante du profil Flow si possible, sinon `localStorage` en repli) ; jamais montré à un super-admin en assistance.

### 2. Page Flow : chaque proposition dit ce qu'on y gagne
- Sous chaque action du jour, une phrase « ce que vous y gagnez » en langage simple (ex. « Un garage peut vous confier des voitures tous les mois. »).
- « Plus tard » devient « Me le reproposer demain ».
- Libellés de boutons courts, sur une ligne : « Voir », « Préparer », « Chercher ».
- Doublon supprimé : quand l'action du jour « Contactez N garages » est affichée, la carte « Trouver des prospects » ne l'est pas (et inversement) ; une seule entrée vers la recherche.
- Liste de clients abrégée : au plus 2 prénoms puis « et N autres » ; si les noms sont vides ou illisibles : « vos N derniers clients ».
- Salutation : prénom (règle de L132). Si le nom du compte ne contient qu'un seul mot, on l'utilise tel quel ; ajouter un test avec « Durant ».
- En-tête de la page, une ligne permanente sous « Bonjour » : « Flow travaille pour vous : clients pros, relances, Instagram. »

### 3. Réglages compréhensibles, déjà remplis
- Sous chaque réglage (Alertes météo, Relances d'entretien, Envoyer sans me demander, Point après prestation, Instagram), une phrase qui dit QUI reçoit QUOI et PAR QUEL MOYEN, ex. « 6 mois après une céramique, votre client reçoit un SMS pour la faire contrôler. »
- Bouton « Voir le message » qui affiche le texte exact qui partira (texte réel du pack, prénom d'exemple « Marc »).
- « Relancer après » : délai proposé par défaut selon le type de prestation, au lieu de « Jamais » partout. Détection par mots du nom de la prestation, valeurs dans le pack métier :
  céramique / protection → 6 mois ; polissage / rénovation / correction → 6 mois ; nettoyage intérieur → 3 mois ; lavage / extérieur / premium → 1 mois ; autre → « Jamais » (inchangé).
  Ces délais ne s'appliquent qu'aux prestations jamais réglées par le pro ; un choix déjà fait n'est jamais écrasé. « Envoyer sans me demander » reste sur « Non » par défaut.
- Noms de prestations longs : retour à la ligne, plus de texte coupé.

### 4. Formules sans Flow
- À la place de « Flow n'est pas disponible avec votre formule. » : la même présentation en 3 bénéfices, puis bouton « Voir les formules » vers la page d'abonnement existante.
- Aucun prix, aucune durée d'essai, aucune remise écrits dans ce lot (décision commerciale : si un essai doit être proposé, ce sera un autre lot avec la décision de Clément).

### Règles communes
- Charte `docs/design/charte-visuelle.md` : listes à filets, pas de cartes partout, cibles ≥ 44 px, texte ≥ 14 px, contraste ≥ 4,5:1, bouton principal en bas sur mobile.
- Aucun jargon ni anglicisme à l'écran ; vouvoiement ; aucun emoji ; aucune mention d'IA.
- Tous les textes métier dans le pack (`lib/flow/packs/…`), réutilisable GroomFlow ; règle de L125 « aucun mot métier hors packs » respectée.
- `companyId` uniquement depuis `requireCompanyMember()` ; propriétaire / admin pour les actions et réglages.
- Modèle : sonnet (plus aucun opus).

## Tests
- Première ouverture : affichée une fois, jamais en assistance super-admin, « Passer » enregistre aussi.
- Délais par défaut : chaque famille de prestation, prestation déjà réglée non écrasée, « autre » = Jamais.
- Doublon garages / prospects : jamais les deux en même temps.
- Liste de clients : 0, 1, 2, 5 clients, noms vides.
- Salutation : nom complet, un seul mot (« Durant »), vide.
- Formule sans Flow : présentation + « Voir les formules », aucun prix affiché.
- Tenant B ne voit ni ne modifie les réglages du tenant A.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
