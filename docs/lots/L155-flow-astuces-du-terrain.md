# L155 — Les astuces du terrain dans Flow : astuce de la semaine, astuce au bon moment, page Bonnes pratiques

Fait par Apollon, en tête de sa file (priorité de Clément : Flow d'abord). Risque : moyen (affichage, une table additive par entreprise, aucun envoi, rien sur l'argent).
Dépend de : L129 (point du jour, débrief de fin de visite, banques de conseils). Si la carte « Débrief en 20 secondes » n'est pas encore en ligne,
l'astuce au bon moment s'affiche sur l'écran Fin de visite existant, sous le choix du souci.
Aperçu validé par Clément (06/12, 7 h 32 : « c'est excellent ») : `lots/L155-medias/apercu-astuces-flow.png` (source HTML à côté). Le suivre fidèlement.
Demande de Clément : « vraiment ultra intuitif, pas compliqué à comprendre, pas intrusif » ; « le detailer rentre dans un onglet, voit directement
quel problème il rencontre et quelle astuce il peut utiliser ; il peut rechercher nettoyage moquette et il a tout un procédé ». C'est la force de
DetailFlow : les retours réels de nombreux detailers.
Modèle : sonnet (plus aucun opus). Version neutre, réutilisable telle quelle dans GroomFlow (le moteur ne contient aucun mot propre au detailing ;
les textes viennent du pack métier).

## Données (déjà prêtes, anonymisées)
- `lots/L142-medias/referentiel-produits-outils.json` (21 types de nettoyage : outils, produits cités, conseils ; mis à jour le 06/12)
- `lots/L129-medias/conseils-techniques.json` (conseils liés à une situation, champ `declencheur`)
- `lots/L129-medias/referentiel-prestations.json` (étapes, repères de temps, erreurs, suppléments par prestation)
Copier dans le pack métier `lib/flow/packs/detailing/` (réutiliser les copies existantes si L129/L142 les ont déjà posées, ne pas dupliquer).

## 1. L'astuce de la semaine (écran Aujourd'hui)
- Une seule carte, sous les rendez-vous du jour, au plus une par semaine (lundi par défaut, ou au premier passage de la semaine).
- Choisie selon l'activité réelle de la semaine précédente : prestations faites, soucis signalés au débrief, saison. Sans donnée : une astuce
  générale du référentiel parmi les plus utiles aux débutants.
- Titre court (problème + réponse), 2 à 3 lignes de méthode, boutons « Utile » et « Pas pour moi », croix pour fermer.
- « Utile » : rangée dans « Mes astuces gardées ». « Pas pour moi » : ce thème n'est plus proposé. Jamais deux fois la même astuce.

## 2. L'astuce au bon moment (fin de visite)
- Quand le detailer signale un souci (poils, sable, taches, odeurs…) : une seule ligne sous son choix, « Ce que font beaucoup de detailers : … »,
  et l'action utile en un geste quand elle existe (« Ajouter un supplément « sable » » si le supplément n'existe pas encore, sinon rien).
- Une astuce par souci, jamais répétée au même detailer ; rien si le thème a été écarté.

## 3. Page « Bonnes pratiques » (menu Plus)
- Recherche plein texte tolérante (« moquette », « nettoyage moquette », « poils », « jantes ») sur titres, problèmes et étapes.
- Liste par type de nettoyage ; chaque fiche = le problème, le procédé complet étape par étape, les outils, les produits cités par les detailers
  (formulation « cités par des detailers », jamais une recommandation sponsorisée), les erreurs à éviter, le supplément à facturer s'il y en a.
- « Mes astuces gardées » en bas de liste avec leur nombre.

## 4. Règles (non négociables)
- Aucun SMS, aucune notification, aucun e-mail : le detailer les voit quand il ouvre DetailFlow.
- Interrupteur « Astuces du terrain » dans les réglages de Flow (activé par défaut) qui coupe la carte de la semaine et les astuces au bon moment ;
  la page Bonnes pratiques reste consultable.
- Aucune dilution ni chiffre inventé : renvoi à l'étiquette du fabricant ; un chiffre du terrain = « des detailers citent… ».
- Jamais de nom de membre ni du groupe d'origine ; aucune mention d'IA ; Flow ne dit jamais comment il est fabriqué ; aucun emoji ; vouvoiement.
- État par entreprise (astuces vues, gardées, thèmes écartés) dans une table additive filtrée par `companyId` (migration additive et idempotente),
  `companyId` uniquement depuis `requireCompanyMember()`.

## Tests
- Choix de l'astuce de la semaine : selon les soucis de la semaine ; une par semaine ; jamais une astuce déjà vue ; jamais un thème écarté.
- Astuce au bon moment : une ligne par souci, pas de doublon, rien si l'interrupteur est coupé ou le thème écarté.
- Recherche : « moquette », « nettoyage moquette » et une faute de frappe simple trouvent la fiche moquettes.
- « Utile » range l'astuce, « Pas pour moi » écarte le thème, interrupteur respecté.
- Tenants : le tenant B ne voit ni ne modifie les astuces gardées ou écartées du tenant A.
- Pack neutre : le moteur fonctionne avec un pack de test sans aucun mot de detailing.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Pour les clients
Chaque semaine, une astuce de terrain dans Flow, et le bon conseil au bon moment après une visite.
