# L182 — Planificateur de publications de la plateforme (remplace Metricool pour @detailfl0w et GroomFlow)

Risque : critique (jetons Meta, publication publique, super-admin). Base : main. Modèle : sonnet.
Demande de Clément (12/12, 9 h 52) : « tu peux pas construire un outil qui soit pareil que Metricool, et qui gère GroomFlow
et DetailFlow ? » Contexte : Metricool a refusé 4 stories le 11/12 (« You have reached your Metricool account limit »).
Aperçu : `.lot-state/L182.apercu.html` (écran Super-admin › Réseaux : calendrier de la semaine + liste « à venir / publié /
en échec », formulaire « Programmer »), approuvé automatiquement.

## Ce qui existe déjà (à réutiliser, ne rien réécrire)
- `lib/flow/social/` : connexion Instagram par Meta (oauth.ts), client Graph (meta-client.ts : conteneur → statut →
  media_publish, carrousel), file et publication (publisher.ts, store.ts), chiffrement des jetons (crypto.ts),
  rafraîchissement des jetons, cron `/api/cron/flow-social` toutes les 30 min. En production : 2 publications réussies.
- Tables `social_accounts`, `flow_social_posts` (par entreprise).

## À faire
1. **Comptes de la plateforme** : dans Super-admin › Réseaux, connecter jusqu'à 2 comptes Instagram de la plateforme
   (DetailFlow @detailfl0w, GroomFlow) avec le même parcours Meta que les detailers. Ils appartiennent à l'entreprise
   « plateforme » (pas à un tenant client) ; seuls les super-admins y accèdent (contrôle serveur, test d'accès refusé
   pour un admin d'entreprise).
2. **Types de publication** en plus de l'image et du carrousel : **story** (image ou vidéo, `media_type=STORIES`) et
   **reel** (vidéo, `media_type=REELS`, attente du statut FINISHED avant publication, délai et reprise prévus).
3. **Programmation libre** : date et heure précises (fuseau Europe/Zurich par défaut), légende, médias envoyés depuis
   le super-admin (Vercel Blob, URL publique exigée par Meta), ordre des images du carrousel, identification d'un compte.
   Plusieurs publications le même jour possibles.
4. **Suivi** : statut par publication (à venir, publié + lien, en échec + motif en une phrase + bouton « Réessayer »),
   e-mail au super-admin en cas d'échec. Idempotence : une publication n'est jamais publiée deux fois (clé stockée,
   vérification du statut avant de republier).
5. **Accès pour les agents** : route serveur protégée par un secret (variable d'env `PLATFORM_SOCIAL_API_SECRET`,
   documentée dans `.env.example`) pour programmer une publication depuis Apollon (mêmes champs que le formulaire),
   afin que Claude remplace les appels Metricool. Aucun secret dans le code.
6. Tests : types story/reel (succès, conteneur en erreur, délai dépassé), idempotence, accès refusé hors super-admin,
   secret invalide refusé, fuseau horaire (heure d'été/hiver).

## Hors périmètre
Statistiques (on garde la lecture Metricool tant qu'elle marche), autres réseaux que Instagram, nouvelle app Meta.

## Décisions
- Pas de nouvel abonnement : l'outil utilise la connexion Meta déjà en place pour les detailers.
- Interface en français, vouvoiement, aucune mention d'IA.
- Prises par délégation (plan approuvé) : tables dédiées sans `companyId` au lieu d'une entreprise « plateforme » ;
  un compte par emplacement (`detailflow`, `groomflow`) ; toute heure acceptée, départ au passage suivant
  (:00 / :30) ; JPEG 8 Mo, MP4/MOV 100 Mo, carrousel 2 à 10 images ; une identification au plus ; vidéo non
  prête : même conteneur, 6 essais, puis « délai dépassé » ; « Annuler » et « Déconnecter » ajoutés.
- Prises par délégation après relecture, à valider par Clément : ajouts à l'écran absents de l'aperçu (bouton
  « Reconnecter », sans lequel renouveler la connexion obligerait à déconnecter, ce qui annule les publications à
  venir ; nom du compte dans les pastilles du calendrier ; extrait de la légende dans la liste) ; un reel apparaît
  aussi sur la grille du profil (`share_to_feed`).
- Prises par délégation à la revue UI/UX, à valider par Clément (absentes de l'aperçu) : sur téléphone, lien
  « Programmer une publication » en haut de l'écran ; liste vide avec un message propre à chaque onglet.

## Pour les clients
Rien à annoncer.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
