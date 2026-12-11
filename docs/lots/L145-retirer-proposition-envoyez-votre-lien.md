# L145 — Flow : retirer la proposition « Envoyez votre lien au lieu de répondre au téléphone »

Risque : faible (affichage d'une proposition de Flow, aucune donnée, aucune migration). Ne dépend d'aucun lot.
Johnny DetailFlow (ouvrier 3, compte de Cindy). Modèle : sonnet. Aperçu `.lot-state/L145.apercu.html` approuvé automatiquement ; fusion automatique après contrôles.
Demande de Clément (02/12, 8 h 42 puis 13 h 26) : « Ça il faut enlever, ça ne sert à rien. »

## Objectif
La proposition de Flow « Envoyez votre lien au lieu de répondre au téléphone » (texte : « Vos clients réservent seuls, vous gardez les mains libres. »
« Moins d'appels, plus de temps pour travailler. », boutons « Voir » et « Me le reproposer demain ») ne doit plus jamais être proposée,
à aucun detailer, ni sur « Aujourd'hui », ni dans « Voir tout », ni dans la page Flow, ni dans le point du jour.

## Décisions
D1. On retire la proposition de la liste des propositions de Flow (pack métier ou cœur, là où elle est définie) ; on ne la masque pas seulement à l'affichage.
D2. Une proposition déjà enregistrée pour un compte (reportée à demain, déjà vue) n'est plus affichée.
D3. Le bouton « Copier mon lien » en haut de l'écran reste.
D4. Les autres propositions ne changent pas. Aucune migration, aucun emoji, aucune mention d'IA.

## Critères
C1. Test : la liste des propositions ne contient plus cette proposition ; un compte qui l'avait reportée ne la revoit pas.
C2. Les autres propositions s'affichent toujours ; non-régression des tests Flow existants.

## Migrations
Aucune.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
