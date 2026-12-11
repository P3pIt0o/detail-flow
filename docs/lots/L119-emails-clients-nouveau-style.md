# L119 — E-mails envoyés aux clients des detailers : nouveau style, aux couleurs de DetailFlow

Risque : moyen (gabarits d'e-mails ; aucun montant, aucune règle de paiement, aucune migration).
Décision de Clément (28/11) : « Ah ça c'est bien ! Beaucoup mieux ! Faisons le même style pour DetailFlow, dans la DA de DetailFlow bien sûr. »
Référence validée : `docs/lots/L119-medias/maquette-groomflow-facture.png` (et le .html) — maquette faite pour GroomFlow ; reprendre la MISE EN PAGE,
avec la charte DetailFlow (bleu DetailFlow, typographie et logo du site ; couleurs lues dans la marque/charte du dépôt, aucune couleur inventée).

## Le style (à appliquer à tous les e-mails envoyés aux clients finaux)
- Fond clair, carte blanche aux coins arrondis ; en-tête avec le logo (ou l'initiale) et le nom du detailer + son activité.
- Ton chaleureux et court : « Bonjour <prénom>, merci pour votre confiance » ; phrase liée au véhicule (« Votre Golf est prête » / « est nickel »).
- Bloc véhicule (modèle, gabarit) et prestation ; bloc montant en grand avec pastille d'état (« ✓ Réglée », « Acompte payé », « À régler avant le… »).
- Un bouton principal (télécharger la facture / voir le rendez-vous) et un bouton secondaire « Reprendre rendez-vous ».
- Bas de carte : « Une question ? Répondez à cet e-mail » + téléphone du detailer ; sous la carte, mentions légales en petit et
  « Envoyé avec DetailFlow » (via `lib/brand.ts` si présent). Aucune mention d'IA.
- Aucun conseil d'entretien inventé : pas de bloc « conseil » sauf s'il existe déjà une source de contenu validée dans le dépôt.
- Compatible clients mail : tableaux et styles en ligne, largeur 600 px, lisible en mode sombre (Gmail/Apple Mail), version texte conservée.

## E-mails concernés
Confirmation de réservation, rappel, modification, annulation, facture (avec PDF joint), acompte/paiement, demandes spéciales, et l'e-mail des
nouveautés de L109 s'il est déjà fusionné (sinon noter dans le rapport qu'il devra reprendre ce gabarit).
Un seul gabarit commun (fonction partagée) plutôt qu'un style par e-mail.

## Tests et aperçu
Aperçu `.lot-state/L119.apercu.html` : facture, confirmation, rappel (téléphone). Tests : chaque e-mail produit le gabarit commun, les montants
viennent des données existantes (centimes, aucun calcul nouveau), replyTo du detailer présent, version texte présente, aucun texte « GroomFlow ».

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
