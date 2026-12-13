# L179 — Formation DetailFlow : animations, finitions et étape « premier client » qui s'adapte

Base : L175 (lot empilé : améliore les écrans créés par L175)
Risque : faible (interface).
Demande de Clément (12/12/2026, 0 h) : « des animations pas que pour le premier client, pour que ce soit vraiment beau » ; « que Flow s'adapte à
ses envies : s'il ne veut pas aller en personne, la voie du mailing, avec des campagnes et des objets différents testés » ; « le detailer doit se
sentir en confiance, que ce soit son écosystème ». Plan : `docs/lots/L175-medias/PLAN-FORMATION-N1.md`, partie 6.

## Système d'animations (un seul fichier de règles, réutilisé partout)
- Durées 150 à 400 ms, une courbe d'accélération commune, rien qui bloque la lecture ; tout désactivé si `prefers-reduced-motion`.
- Progression qui se remplit à l'ouverture ; case cochée avec un trait qui se dessine ; chiffres des calculateurs qui défilent jusqu'au
  résultat ; lignes du « dossier d'entreprise » qui passent de pointillés à cochées ; transition douce entre deux étapes (View Transitions si
  disponible, sinon fondu) ; apparition en cascade légère des listes.
- **Signature visuelle** : un reflet « carrosserie polie » qui passe une fois sur un titre ou un badge aux moments forts.
- **Célébrations sobres** (pas de confettis criards) : fin d'une étape clé, **premier client** (cercle qui se trace, coche, reflet, quelques
  particules, récapitulatif de la prestation, une ligne de Flow), fin de parcours (badge « Parcours Démarrer terminé », récapitulatif du dossier
  d'entreprise, parcours suivant ouvert).
- Illustrations SVG maison, une par parcours, aux couleurs de la marque (aucune image générée par IA, aucune photo de banque).

## Étape 7 « Trouver ton premier client » qui s'adapte
- Première question : « Comment tu préfères aller chercher tes clients ? » En personne / Par e-mail / Au téléphone (pros seulement). Réponse
  enregistrée sur le compte ; Flow la reprend.
- **Par e-mail** : « Ta première campagne » : liste de 20 entreprises autour de toi (onglet Prospects de DetailFlow si le detailer a un compte),
  3 objets honnêtes testés chacun sur un tiers de la liste, rythme J0 / J+3 / J+7 ; encart « À éviter : URGENT ou une fausse collaboration en
  objet » ; ouvertures affichées seulement quand elles sont mesurées (jamais de chiffre inventé). Après les envois, Flow garde l'objet qui
  marche le mieux pour la suite.
- En personne : tournée de 5 adresses, phrase d'ouverture, fiche à laisser. Au téléphone : script pro en 4 phrases et réponse aux objections.
- Bouton « J'ai mon premier client » → célébration, puis la ligne « Premier client » du dossier passe à « Réservé ».

## Flow, discret
Une ligne au plus par écran, avec sa pastille, seulement quand elle apporte une information utile au detailer (« J'ai ajouté tes trajets au
calcul, tu peux les retirer »). Jamais de vente de l'abonnement, rien ne part sans l'accord du detailer.

## Tests exigés
Choix de la façon de démarcher enregistré et isolé par utilisateur ; célébration déclenchée une seule fois ; aucune animation avec
`prefers-reduced-motion` ; aucun objet d'e-mail contenant « URGENT » dans les modèles ; contraste ≥ 4,5:1 sur les écrans modifiés.

## Décisions prises par délégation
1. « Étape 7 » = étape `premiers-clients`. La liste « J'ai eu mon premier client / Pas encore » devient le bloc adaptatif, avec un bouton
   « J'ai mon premier client » annulable (la célébration ne se rejoue pas).
2. Réponses sur le compte, sans migration : façon de démarcher et campagne (20 noms d'entreprises au plus, nombre de réponses par objet).
   Aucune adresse e-mail enregistrée.
3. DetailFlow n'envoie rien : le detailer envoie depuis sa messagerie. Ouvertures non mesurées, donc jamais affichées ; le meilleur objet est
   celui qui a le plus de réponses (égalité ou zéro : aucun).
4. La liste de 20 est écrite par le detailer. Membre d'une entreprise : lien vers « Trouver des prospects ».
5. Objets répartis par tiers, rythme J0 / J+3 / J+7, e-mail avec identification et « répondez stop », rappel et script pour les pros seulement.
6. Récapitulatif de la prestation : le detailer choisit (facultatif) une de ses formules gardées.
7. Étapes clés célébrées : taux horaire, formules, page de réservation, puis fin de parcours et premier client. Une seule fois par compte.
8. La ligne « Premier client » du dossier passe à « Réservé » dès que la réponse est « oui ».
9. Transition entre étapes : fondu CSS (View Transitions non activé, option expérimentale qui toucherait toute l'application).
10. La façon de démarcher est affichée « pour mémoire » sur la page de reprise, sans écriture dans les réglages.
11. Bleu du thème clair foncé pour le texte (contraste).

## Pour les clients
- Formation DetailFlow : une étape « premier client » qui suit votre façon de démarcher, et une formation plus agréable à suivre.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
