# L187 — L'actu du detailing dans le Ticket + blog de DetailFlow programmé (2 articles par semaine)

Risque : moyen (nouvelle route d'API protégée par secret, nouvelle table additive, blog public sur le domaine principal).
Demande de Clément (13/12/2026, 11 h) : « On fait ça » (actu du detailing chaque semaine dans le Ticket) + « des articles de blog aussi, programmés, deux
articles par semaine ». Aperçu : `docs/lots/apercus/L187-actu-et-blog.html` (copie dans apollon `lots/apercus/`).

## 1. L'actu du detailing dans le Ticket du mardi
- Nouveau bloc **« L'ACTU DU DETAILING »** dans `lib/newsletter/template.ts` (style ticket v2, comme les blocs L169), placé **après « ASTUCE TERRAIN »** et
  avant les codes partenaires et les nouveautés ; numérotation suivie (01, 02…). Contenu : titre, résumé (2-3 phrases, écrit par nous), nom de la source,
  lien « Lire l'article → » ; optionnel : un encadré « NOUVEL OUTIL » (nom + une phrase + lien). Même chose dans la version texte.
- Aucune actu prête pour la semaine → le bloc n'existe pas (jamais de bloc vide). Comptes ET prospects.
- Bloc **« SUR LE BLOG »** : le dernier article publié du blog DetailFlow de la semaine (titre + lien), s'il y en a un.
- Stockage : table additive `platform_weekly_news` (semaine ISO, titre, résumé, source, url, outil_nom, outil_texte, outil_url, statut
  `prete|retiree|envoyee`, createdAt). Une seule actu « prête » par semaine.

## 2. Blog de DetailFlow sur detailflow.fr/blog
- Réutiliser le blog existant (L78 : `lib/blog`, `blogPosts`, éditeur, rendu Markdown restreint). La plateforme publie sous l'entreprise désignée par
  `PLATFORM_BLOG_COMPANY_ID` (variable d'env, documentée dans `.env.example`) ; sur le domaine principal, `/blog` et `/blog/[slug]` affichent ses articles
  (aujourd'hui 404). Les blogs des sites des detailers ne changent pas (même résolution qu'avant pour leurs domaines).
- **Programmation** : nouveau statut `scheduled` (colonne additive `scheduledFor timestamp`). Un article programmé devient publié à son heure : le
  lister publiquement seulement si `status = 'published'` OU (`status = 'scheduled'` ET `scheduledFor <= now()`), et un cron existant (ou nouveau, 1 fois
  par heure) bascule le statut et pose `publishedAt`. Rythme visé : **mardi et vendredi à 7 h (Paris)** ; le choix des dates est fait par l'outil qui envoie
  les articles, pas codé en dur.
- Fin d'article sur le domaine principal : bouton « Essayer DetailFlow » (vers l'inscription existante) au lieu de « Réserver ». SEO : titre, description,
  `Article` JSON-LD, sitemap (ajouter les articles publiés de la plateforme), lien « Blog » dans le pied de page du site public.

## 3. Route d'API pour l'outil de contenu (PC de Clément)
- `POST /api/platform/content` protégée par `PLATFORM_CONTENT_API_SECRET` (en-tête `Authorization: Bearer`, comparaison à temps constant ; absent =
  route désactivée, 404). Corps JSON validé (zod) : `{ type: "weekly_news", week, title, summary, sourceName, sourceUrl, tool? }` ou
  `{ type: "blog_post", title, slug?, summary, body (Markdown restreint), category, scheduledFor, coverUrl?, coverAlt? }`. Idempotence : même semaine pour
  l'actu (remplace si encore « prête ») ; même slug pour un article (met à jour s'il n'est pas publié). Écrit UNIQUEMENT sous `PLATFORM_BLOG_COMPANY_ID`.
- `GET /api/platform/content?type=blog_post` (même secret) : liste titres + slugs + dates, pour éviter les doublons de sujet.

## 4. Super-admin › Nouveautés
- Carte « L'actu de la semaine » : actu prête (titre, source, lien), boutons « Changer » (formulaire : titre, résumé, source, lien) et « Retirer cette
  semaine ».
- Carte « Blog DetailFlow » : articles programmés et publiés (date, titre, statut), « Voir / modifier » (éditeur L78) et « Dépublier ».

## Règles
- Tenants : la route et la carte n'écrivent que sous `PLATFORM_BLOG_COMPANY_ID` ; test « un article envoyé par l'API n'apparaît jamais sur le blog d'un
  detailer » et « le blog d'un detailer n'affiche jamais un article de la plateforme ».
- Droit d'auteur : jamais de texte d'un article tiers recopié ; résumé à nous + lien. Le rendu échappe tout (pas de HTML brut).
- Migration `scripts/l187-actu-blog-plateforme-migration.sql` (additive, `IF NOT EXISTS`).
- Aucun prix, quota ni texte de vente nouveau. Vouvoiement. Aucun emoji.
- Tests : rendu du ticket avec / sans actu (numérotation), route API (secret absent, mauvais secret, corps invalide, idempotence), publication programmée
  (avant / après l'heure), isolation plateforme / detailers.

## Pour les clients
Rien à annoncer (contenu de la plateforme ; le bloc apparaît de lui-même dans le Ticket).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
