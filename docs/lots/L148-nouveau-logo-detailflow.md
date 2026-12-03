# L148 — Nouveau logo DetailFlow partout : icône de l'application, onglet, recherche Google, partages

Risque : faible (images et métadonnées, aucune donnée, aucune migration). Johnny DetailFlow (ouvrier 3, compte de Cindy). Modèle : sonnet.
Aperçu `.lot-state/L148.apercu.html` approuvé automatiquement (il montre l'icône aux différentes tailles et l'aperçu d'un partage).
Demande de Clément (02/12, 16 h 09) : « Il faut changer le logo de l'application par celui-là, pareil sur les recherches internet et partout où il y a le logo. »

## Le nouveau logo
Fichier fourni : `~/apollon-src/lots/assets/detailflow-logo.jpg` (carré, environ 587 × 572, fond noir dégradé, « DetailFlow » en blanc, point final bleu).
Copie-le dans le dépôt (`public/brand/detailflow-logo-source.jpg`) et génère toutes les tailles à partir de lui, recadré en carré parfait, sans le déformer.
Il remplace l'ancienne icône « DF » (lettres blanches sur fond noir) partout où c'est la marque DetailFlow qui s'affiche.

## À remplacer (fais d'abord l'inventaire : cherche « logo », « icon », « favicon », « DF », « apple-touch », « manifest », « og:image », « openGraph »)
1. **Icône de l'application installée** (manifest / PWA) : 192 × 192, 512 × 512, et une version « maskable » 512 × 512 avec une marge de sécurité d'environ 10 % sur le même fond noir, pour que le texte ne soit pas rogné par Android.
2. **Onglet du navigateur et recherche Google** : favicon 48 × 48 (et 16, 32), `favicon.ico`, icône Apple 180 × 180. Google affiche le favicon dans les résultats : il doit être carré, au moins 48 × 48, et accessible sans connexion.
3. **Logo de l'organisation pour Google** : si une donnée structurée `Organization` existe, son champ `logo` pointe vers une image carrée d'au moins 112 × 112 du nouveau logo (en crée une dans la page d'accueil publique si elle n'existe pas, avec le nom et l'adresse du site).
4. **Partages (Open Graph, Twitter)** : l'image par défaut des pages publiques de la marque utilise le nouveau logo (1200 × 630, logo centré sur le même fond noir).
5. **Interface et e-mails de la plateforme** : en-tête, page de connexion, landing, e-mails envoyés par DetailFlow en son nom. Toute la marque passe par `lib/brand.ts` : ajoute-y le chemin du logo si ce n'est pas déjà fait, plutôt que des chemins en dur.

## À ne pas toucher
- Les logos des detailers (tenants) : leurs pages de réservation, factures et e-mails gardent LEUR logo. Ne remplace que la marque DetailFlow.
- Aucun renommage de fichier ou de table du cœur.

## Pour que les téléphones et Google voient le changement
- Donne de nouveaux noms aux fichiers d'icônes (ou un paramètre de version) pour casser le cache ; mets à jour toutes les références.
- Note dans le rapport : sur un téléphone où l'application est déjà installée, l'icône peut mettre quelques jours à changer (ou demander de réinstaller) ; Google met à jour le favicon à son prochain passage, on peut demander une nouvelle exploration dans la Search Console.
- À 16 ou 32 pixels, le mot « DetailFlow » sera petit : garde l'image demandée par Clément et signale-le simplement dans le rapport.

## Tests
Les fichiers d'icônes déclarés dans le manifest existent et ont les bonnes dimensions ; le favicon est servi sur les pages publiques sans connexion ;
`og:image` des pages publiques pointe vers le nouveau logo ; une page de réservation de tenant garde le logo du tenant.

## Délégation de Clément (26/11)
Si une décision manque, prends l'option la plus logique et la plus prudente, écris-la dans ton rapport sous « Décisions prises par délégation », et continue.
