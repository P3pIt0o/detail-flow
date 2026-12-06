# L134 — Flow : publications Instagram de niveau pro (bibliothèque de modèles)

Risque : moyen (contenu et choix de modèles ; aucune migration, aucun paiement).
Dépend de : L127 (déjà fusionné). Demande de Clément (29/11, 21 h 52) : « pour que les publications proposées soient vraiment au top
et très pro, il faut s'inspirer de modèles, avoir déjà une base ».

## Décisions (déjà tranchées)
- Bibliothèque fournie : `docs/lots/L134-medias/bibliotheque-publications.json` → copier dans le pack métier
  `lib/flow/packs/detailing/bibliotheque-publications.json` (GroomFlow aura la sienne : rien de métier dans `lib/flow/social/`).
  Contenu : règles photo, 5 formats visuels, accroches et légendes par type de prestation, fins, hashtags, correspondance prestations.
- **Choix automatique** à la création d'une publication (L127) : la prestation du rendez-vous → catégorie (correspondance par mots),
  puis accroche + légende + fin + hashtags (6 au maximum, dont la ville si connue). Variables remplies avec les vraies données
  (véhicule, ville, durée réelle de la prestation) ; une variable inconnue fait disparaître la phrase concernée, jamais « {ville} » à l'écran.
- **Rotation** : jamais la même accroche ni la même légende deux fois de suite pour une entreprise (mémoriser les 5 dernières utilisées).
- **Formats visuels** : « côte à côte » (une image 4:5 générée à partir des deux photos, étiquettes AVANT / APRÈS discrètes) et
  « glisser » (carrousel 2 images, la première avec « Glisse pour voir l'après ») au minimum ; le choix par défaut dépend de la
  catégorie (zone précise → côte à côte, transformation complète → glisser). Rendu côté serveur, couleurs de la marque du detailer si
  elles existent, sinon sobres. Le detailer voit l'aperçu et peut changer de format en un tap.
- **Rappel avant publication** (une ligne) : « Vérifiez que la plaque et les visages ne sont pas visibles, et que votre client est d'accord. »
- Si L129 (IA) est disponible : l'IA peut reformuler la légende en gardant le ton et la structure des modèles (les modèles servent
  d'exemples) ; sans IA, les modèles seuls sont utilisés. Jamais de chiffre inventé ni d'avis client inventé.
- Le detailer peut toujours modifier le texte avant de publier (comme dans L127).

## Style par défaut : « atelier premium » (ajout 29/11, 22 h 15)
- La bibliothèque v2 ajoute `styles`, `titres`, `legendes_atelier_premium` et `anti_modeles` (codes observés sur des comptes de
  detailers pros, réécrits). Style par défaut = « atelier premium » : une phrase-titre, 2-3 phrases qui racontent le travail réel,
  le lieu, 4 à 6 hashtags (modèle du véhicule + technique + ville). **Aucun emoji, jamais** (décision ferme de Clément, 29/11 22 h 05) : le code retire tout emoji d'une légende avant publication, y compris dans un texte reformulé par l'IA ; test dédié.
- Option « publier avec le client » (collaboration Instagram) proposée quand le client a un compte : rappel de demander son accord.
- Respecter `anti_modeles` : pas d'affiche de prix chargée, offres au plus 1 publication sur 5.
- Aucun appel à l'IA nécessaire : la légende est assemblée à partir des modèles (coût nul). L'IA de L129 n'est qu'une option de reformulation.

## Tests
- Catégorie trouvée pour chaque prestation de la correspondance ; prestation inconnue → « exterieur » par défaut.
- Variables manquantes : aucune accolade à l'écran ; hashtags ≤ 6 ; rotation (pas deux fois la même accroche de suite).
- Image « côte à côte » générée au bon format ; isolation entre entreprises (rotation et choix propres à chaque tenant).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
