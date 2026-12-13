# L178 — Formation DetailFlow : les kits PDF au nom du detailer (documents prêts à servir)

Base : L175 (lot empilé : remplit la rubrique « Tes outils » et la Bibliothèque créées par L175)
Risque : moyen (génération de documents, données du compte, aucun paiement).
Demande de Clément (12/12/2026, 0 h) : « des kits complets basés sur les conversations Vista, des PDF utiles dont ils puissent se servir, des
ressources métier ». Source : `docs/lots/L175-medias/PLAN-FORMATION-N1.md`, partie 5 (catalogue des 25 kits) et partie 4 (cadre légal vérifié).

## Ce que livre le lot
- Un **générateur de PDF** (réutiliser la bibliothèque PDF déjà dans le projet pour les factures, aucune nouvelle dépendance) qui produit
  chaque kit à la charte DetailFlow (fond clair pour l'impression, A4, typographie de la marque, en-tête avec le logo du detailer s'il en a un).
- **Pré-remplissage au nom du detailer** : nom de l'entreprise, prénom, SIREN, adresse, téléphone, e-mail, logo, assurance, médiateur, prix et
  formules, depuis ses réponses de formation (L175) et, s'il a une entreprise DetailFlow, depuis son profil — lecture seule, côté serveur, jamais
  les données d'un autre utilisateur (tests « B ne génère pas un PDF avec les données de A »). Champ inconnu → ligne vide à remplir à la main.
- **Version vierge** téléchargeable sans compte pour chaque kit (page publique /formation, contenu complet après inscription comme L175).
- Rubrique « Tes outils » : chaque kit avec son aperçu (première page), « Télécharger à mon nom » et « Version vierge ».
- Ordre de livraison (priorité Vista) : 9 État des lieux · 8 CGV + politique d'annulation · 4 Checklist assurance · 3 Facture conforme ·
  2 Créer sa micro · 1 Arbre micro/TVA/société · 7 Grille de prix · 17 Contrat pro + bon d'intervention + relance d'impayé · 12 30 cibles pros ·
  13 Séquence e-mail · 10 Plan 30 jours · 11 Fiche Google + carte avis QR · 5 Matériel en 3 paliers · 19 Abonnement d'entretien · le reste
  du catalogue ensuite (le lot est fini quand les 14 premiers sont en ligne ; les suivants peuvent faire l'objet d'un lot suivant).

## Règles
- Documents juridiques (CGV, contrats, état des lieux, facture) : mention « Modèle à adapter. Ne remplace pas un conseil juridique. Vérifié le
  JJ/MM/AAAA » et liens officiels de `PLAN-FORMATION-N1.md` partie 4 ; CGV avec rétractation, médiateur obligatoire, règle des 7 jours hors
  établissement ; état des lieux avec photos, signature, objets trouvés (la jurisprudence fait peser la preuve sur le professionnel).
- Aucun prix imposé : « [TON PRIX] » ou les prix du detailer lui-même. Aucun chiffre de revenu promis. Aucun emoji, aucune mention d'IA.
- Messages destinés aux clients du detailer au vouvoiement ; textes pour le detailer au tutoiement.
- Le contenu texte des kits commerciaux et techniques vient de L176 (`content/formation/…`) : ne pas le réécrire, le mettre en page.

## Tests exigés
Chaque PDF se génère (vierge et pré-rempli), mentions obligatoires présentes sur la facture et les CGV, un document juridique sans lien officiel
fait échouer le test, isolation entre utilisateurs, champs manquants rendus vides sans erreur, accès au contenu complet après inscription.

## Pour les clients
- Formation DetailFlow : des documents prêts à servir (état des lieux, conditions de vente, contrat pro, facture, checklists), à votre nom.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décisions prises par délégation
- PDF avec la bibliothèque et la police déjà dans le projet ; un seul format de contenu (markdown) et une seule mise en page.
- Textes L176 copiés à l'identique pour les seuls fichiers utilisés ; les autres kits sont rédigés à partir du plan de formation.
- Documents juridiques (9, 8, 4, 3, 2, 1, 17, 19) : mention « Modèle à adapter », vérifié le 11/12/2026, et un lien officiel.
- Aucun prix inventé. Données d'entreprise lues seulement pour un OWNER ou ADMIN membre ; champ inconnu = ligne vide.
- Documents remis au client : titre du document sans marque Formation ; les consignes au detailer et le résumé sont sur une page « Pour toi (à ne pas remettre au client) » à part.
- Vendeur : nom et « EI » seulement pour une entreprise individuelle (nom du propriétaire) ; forme inconnue = ligne à remplir.
- Lien de connexion : la route HTTP directe est fermée ; une inscription avec une adresse déjà connue reçoit un e-mail pour définir son mot de passe.
- Prix : les prestations visibles priment sur les réponses de formation ; tarifs différents par véhicule = « à partir de » le plus bas.
- Prénom seul connu : il s'imprime aux emplacements du nom, suivi d'une ligne à remplir. Un SIRET est ramené au SIREN.
- Conditions de vente : la force majeure empêche aussi la perte de l'acompte du client, à l'article 4, à l'article 5 et sur la page d'annulation.
- Pages remises au client : aucun champ entre crochets (sauf « [TON PRIX] »), une ligne ou une case vide à remplir ; les explications sont sur la page « Pour toi », qui signale aussi l'engagement d'indemnité.
- Lien de connexion limité par la règle Vercel Firewall `formation-link` (à créer à la main avant déploiement).
- « Aperçu (première page) » : vignette construite depuis le contenu du kit, pas une image du PDF.
- Abonnement : même identité du prestataire que les CGV (nom, « EI », SIREN) et une ligne pour le client.
- Conditions de vente : signature après l'article 9 ; la page d'annulation garde sa propre signature.
- Contrat pro : le tableau mensuel est un « Relevé des interventions » sans TVA ni total à payer ; la facture se fait avec le kit « Facture ».
- Conditions de vente : si le prestataire annule, il rembourse l'acompte et verse au client une indemnité d'un montant équivalent, sauf force majeure (réciprocité de la perte de l'acompte). La force majeure n'excuse que l'indemnité : le remboursement reste toujours dû. Aucun montant ajouté. **À valider par Clément avant fusion** : article cité de mémoire (R212-2 du Code de la consommation), non vérifié sur une source officielle.
