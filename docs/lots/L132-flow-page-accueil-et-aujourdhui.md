# L132 — Flow : page d'accueil qui parle en premier + finitions de l'écran Aujourd'hui

Risque : moyen (interface seulement, aucune migration, aucun paiement).
Dépend de : L125.
Demande de Clément (29/11, 16 h 52) : « L'écran ne me plaît pas, c'est sûr. » **Aperçu validé par Clément le 29/11 à 16 h 59** : `docs/lots/L132-medias/apercu-valide.html` (contenu d'exemple : noms et chiffres fictifs). Reprendre cet aperçu tel quel comme `.lot-state/L132.apercu.html`.

## Décisions (déjà tranchées)
### Écran Aujourd'hui (4 corrections)
1. Salutation avec le **prénom** : « Bonjour Clément » (premier mot du nom de l'utilisateur ; super-admin : prénom du propriétaire). Jamais le nom de famille.
2. Chiffres du bas lisibles : grand chiffre = **ce mois-ci** (« 0 € facturé ce mois-ci »), en petit dessous « 394 € le mois dernier à la même date ». Même logique pour encaissé et rendez-vous. Aucune plage de dates brute (« 1–29 oct. : »).
3. Le lien « Réglages Flow » n'apparaît **que sous un bloc Flow affiché** ; seul au milieu de l'écran, il disparaît.
4. Le lien brut `www.detailflow.fr/reservation?tenant=…` est retiré de la carte ; « Copier mon lien », « QR code » et « WhatsApp » suffisent.

### Page Flow (/admin/flow) : Flow parle en premier
- En-tête : « Bonjour Clément » puis une phrase de Flow : « Voici ce que je vous propose aujourd'hui. » (ou, s'il n'y a rien : « Tout est à jour. Je vous préviens dès qu'il y a quelque chose. »).
- **3 actions du jour au maximum**, tirées de ce qui existe déjà : plan de L125, bloc météo/relances de L130, point après prestation de L128, Instagram de L127. Chaque action = une phrase claire + un seul bouton principal (« Envoyer », « Voir », « Publier ») + « Plus tard ». Ordre : ce qui rapporte de l'argent ou évite un problème d'abord.
- « Ce que j'ai fait pour vous » : les 5 dernières choses faites par Flow (journal L128/L130), une ligne chacune, avec l'heure.
- **Réglages en bas, repliés** sous « Réglages de Flow » : point après les prestations (L128), météo et relances (L130), Instagram (L127). Rien de neuf dans les réglages, juste rangés.
- Texte corrigé : « Rien à faire le point pour l'instant » → « Aucune prestation à passer en revue pour l'instant. »
- Charte `docs/design/charte-visuelle.md` : listes à filets plutôt que des cartes partout, hiérarchie typographique, couleurs de `lib/brand.ts`, cibles ≥ 44 px, bouton principal en bas sur mobile.
- Propriétaire / admin seulement pour les actions (comme aujourd'hui) ; `companyId` uniquement depuis `requireCompanyMember()` ; test « le tenant B ne voit pas les actions du tenant A ».
- Réutilisable GroomFlow : tous les textes métier dans le pack (`lib/flow/packs/…`).

## Tests
- Prénom (nom complet, un seul mot, vide), chiffres du mois et du mois précédent à la même date (fin de mois, février), lien Réglages Flow absent sans bloc Flow, page Flow avec 0 / 1 / 3+ actions (jamais plus de 3), isolation entre tenants.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
