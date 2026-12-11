# L143 — Le guide du detailer (ressource consultable dans Flow, version neutre réutilisable GroomFlow)

Risque : faible (contenu et affichage, aucune donnée de tenant modifiée). Ne dépend d'aucun lot. Johnny (ouvrier 3, compte de Cindy), après L141.
Modèle : sonnet. Aperçu `.lot-state/L143.apercu.html` approuvé automatiquement, puis code ; fusion automatique après contrôles.
Demande de Clément (01/12, 20 h 44) : « Il faut faire comme un guide qui aide les detailers s'ils en ont besoin. Une ressource consultable.
Et pour rajouter de la crédibilité, il faut que Flow dise qu'il a lu plus de 30 000 articles / conversations. »

## Contenu
- Source : `docs/lots/L142-medias/referentiel-produits-outils.json` (13 types de nettoyage : outils, produits cités, conseils) +
  `lib/flow/packs/detailing/conseils-techniques.json` (déjà en ligne). Copié dans le pack métier `lib/flow/packs/detailing/guide.json` ;
  pack GroomFlow vide par défaut (la page affiche alors « Le guide arrive bientôt »).
- Une fiche par type de nettoyage : étapes dans l'ordre, outils, produits que « plusieurs detailers du terrain utilisent », conseils, et
  « Combien le facturer ? » quand un conseil tarifaire existe (poils, sable, vapeur en option). Jamais de dilution inventée : « suivez l'étiquette ».

## Écrans
- Accès : page Flow, ligne « Le guide du detailer » (pas de nouvelle entrée de menu principal) + lien « Voir le guide » sous chaque conseil ou
  alerte de Flow qui correspond à un type (ex. alerte poils → fiche Poils d'animaux ; alerte conso L142 → fiche du type concerné).
- Liste des types en listes à filets, recherche par mot (« moquette », « odeur », « jantes »), une fiche = un écran, lisible au téléphone.
- **Ligne de crédibilité** en haut du guide, chiffre lu dans le fichier (`messages_analyses`), jamais écrit en dur :
  « Ce guide s'appuie sur plus de 12 000 échanges réels entre detailers professionnels. » (mise à jour automatique si la banque grandit).
  **Pas « 30 000 » ni « Flow a été entraîné »** : le chiffre réel est 12 075 messages analysés (export du 08 au 28/11/2026), et Flow ne dit jamais
  comment il est fabriqué. Si Clément fournit d'autres sources plus tard, le chiffre monte tout seul.
- Aucun emoji, aucune mention d'IA ; vouvoiement ; textes métier dans le pack.

## Tests
- Toutes les fiches du référentiel s'affichent ; recherche ; lien depuis un conseil vers la bonne fiche ; ligne de crédibilité = valeur du fichier ;
  pack vide → message « bientôt » ; aucune dilution chiffrée affichée sans source.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
