# L127 — Flow publie les avant/après du detailer sur Instagram (sans outil payant)

Risque : moyen (connexion d'un compte Instagram par le detailer, jetons d'accès stockés chiffrés ; aucun paiement).
Fait en parallèle de L125 (ne l'attend pas) : réglages propres dans `social_accounts` ; L125 les affichera ensuite dans ses autorisations. Décision de Clément (29/11) : tout compris dans les 39 €, aucun abonnement tiers à payer (ni par lui ni par le detailer) :
on passe directement par l'accès officiel et gratuit de Meta (Instagram API with Instagram Login, publication de contenu).

## Décisions (déjà tranchées)
- Une seule application Meta « DetailFlow » (la même que pour les réponses aux DM) ; le detailer clique « Connecter mon Instagram » dans
  /admin/flow (créer la page si L125 n'est pas encore fusionné) et autorise ; compte Instagram professionnel requis (Flow explique en une phrase comment passer en pro si besoin).
- Variables d'env : `META_APP_ID`, `META_APP_SECRET` (documentées dans `.env.example`, aucune valeur en dur). Sans elles, le bouton affiche
  « La publication Instagram arrive bientôt ».
- Jetons d'accès chiffrés en base, renouvelés avant expiration ; déconnexion possible à tout moment.
- Légende : modèles par prestation avec ville et mots-clés métier (pas d'IA externe dans ce lot), modifiable avant publication.
- Mode par défaut : Flow prépare et le detailer valide d'un geste ; option « Publier sans me demander » enregistrée dans `social_accounts.autoPublish`.


## Décision (29/11, 12 h 30) — sous-titre de l'entrée Flow
- Option A retenue : pas de sous-titre sous « Flow » dans « Plus », la règle L77 reste telle quelle (seul « Mes prestations » a un sous-titre).
  L'aperçu fait foi pour tout le reste ; ce seul écart est voulu et accepté.

## À faire
1. Connexion Instagram (OAuth Meta), table additive `social_accounts` (companyId, provider, igUserId, username, tokenChiffré, expiresAt).
2. « Nouvelle publication » : photos avant/après (Vercel Blob existant) → aperçu carré/portrait → légende proposée → Publier maintenant ou
   au meilleur moment (créneau du soir par défaut).
3. Publication via l'API de contenu Meta (conteneur image ou carrousel, puis publication), file de tâches avec reprise sur erreur,
   statut visible (programmé, publié, échec + quoi faire).
4. Bouton « Publier sur Instagram » à la fin d'une visite quand il y a des photos.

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
API Meta simulée : connexion, jeton chiffré, renouvellement, publication image et carrousel, erreur Meta → message clair et nouvel essai ;
sans variables d'env → bouton désactivé ; companyId uniquement depuis requireCompanyMember() ; tenant B ne publie pas sur le compte de A.
