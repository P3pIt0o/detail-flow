# L108 — Lien de réservation et widget : une page de vente fermée (tunnel), distincte du site internet

Risque : critique (parcours de réservation public, multi-tenant, paiements/acomptes existants réutilisés). Demande de Clément (27/11). Références visuelles
(un concurrent, **s'inspirer de la structure, jamais copier sa marque, ses textes ni ses visuels**) : `~/lots-a-venir/L108-medias/reference-tunnel-*.jpg`.

## Deux produits différents, tous deux personnalisables
1. **Le site internet** : page professionnelle `/p/<slug>` ou site sur mesure (Cleanyzer, Spirit…), avec menu, pages, CGV, mentions, blog… — inchangé ici.
2. **Le lien de réservation / widget à intégrer** (même contenu, l'un en page plein écran, l'autre dans une iframe) : **une seule page statique de vente
   avec le module de réservation**. Le client tombe dans un tunnel : **aucun menu, aucun lien vers le site du detailer, aucune page annexe**. Il ne peut
   que choisir une prestation et réserver.

## Page du lien (une colonne, mobile d'abord)
- En-tête : bannière (image), logo, nom de l'entreprise ; texte libre court (ex. suppléments, précisions) ; ville + « On se déplace » / « En atelier » ;
  téléphone cliquable ; icônes de ses réseaux (facultatives, ouvertes dans un nouvel onglet : ce sont les seules sorties autorisées, désactivables).
- « Prestations et tarifs » : liste propre (nom, prix « dès » ou prix, description sur 2 lignes, durée, étiquette « Populaire » facultative, bouton
  « Réserver ») ; regroupement par catégorie si le detailer en a.
- Page d'une prestation : « ← Toutes les prestations », logo + nom, titre, prix, durée, lieu (« À votre adresse » / « À l'atelier »), « Voir le détail »
  repliable, puis le parcours en **3 étapes avec barre de progression** : 1. Véhicule (modèle, « + Ajouter un autre véhicule », gabarit si le prix en
  dépend) · 2. Coordonnées · 3. Date et heure ; **barre fixe en bas : Total + « Continuer »**. Acompte / paiement en ligne existants à la fin si activés.
- Pied : uniquement une mention discrète de DetailFlow (via `lib/brand.ts`). Les informations légales obligatoires pour un particulier qui paie en ligne
  (conditions de vente du detailer, droit de rétractation, données personnelles) restent accessibles **dans le tunnel**, sous forme d'un lien discret à
  l'étape de paiement qui s'ouvre en fenêtre par-dessus (sans quitter le tunnel) — vérifier l'obligation exacte sur service-public.fr et la citer.

## Personnalisable dans l'admin (un écran « Mon lien de réservation », distinct de « Mon site »)
Bannière, logo, couleur principale, texte d'en-tête, affichage du téléphone et des réseaux, ordre des prestations, étiquette « Populaire », prestations
masquées du lien, texte de confirmation. Aperçu en direct, boutons « Copier le lien », « Partager », code du widget à copier, QR code.
Valeurs par défaut reprises de la fiche de l'entreprise (rien à remplir pour démarrer). Sites sur mesure : le lien reste disponible si l'entreprise le
veut, mais pas mis en avant (profil L102).

## Technique
Réutiliser le moteur de réservation existant (`lib/booking/`, créneaux, acomptes) sans le dupliquer ; une route dédiée au lien (ex. `/r/<slug>`) et le
widget pointent sur le même composant ; l'ancienne page de réservation reste fonctionnelle (redirection si elle faisait déjà office de lien partagé).
`resolvePublicRequestTenant()` côté public, aucun ID client accepté sans re-vérification, tests tenant B ≠ A. Performance : rendu serveur, page légère.

## Réussite
Tests : aucune ancre vers le site dans le tunnel (test sur le HTML rendu), parcours 3 étapes complet, widget = même rendu, personnalisation appliquée,
lien légal présent à l'étape de paiement. Aperçu `.lot-state/L108.apercu.html` : accueil du lien + prestation étape 1 (téléphone) + écran d'admin.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décision de Clément (06/12 05:26) — tranchée par Apollon par délégation
**Décision :** garde les textes légaux actuels, mais sans promesse précise. Le texte de rétractation renvoie aux CGV du detailer et cite le renvoi à service-public.fr. Sans CGV, la fenêtre légale n'affiche aucune phrase d'acceptation. La fusion reste marquée « relecture légale par Clément » dans le rapport, sans bloquer le développement.

**Les deux corrections sont à faire avant fusion :**
1. **Double réservation.** Dans `retour/page.tsx`, ne propose jamais la reprise d'un brouillon dont le paiement est « en attente » ou « payé ». Efface le brouillon dès que la référence de paiement existe, puis relis le paiement une fois après quelques secondes.
2. **Règle d'affichage.** Dans `digital-card.server.ts`, ajoute un test pour au moins un autre profil que Cleanyzer. Ce test doit vérifier que le profil standard garde ses boutons de partage et que `hideShareActions` seul ne suffit pas à rediriger la carte vers `/r`.
