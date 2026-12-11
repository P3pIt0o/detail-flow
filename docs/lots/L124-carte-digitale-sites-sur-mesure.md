# L124 — Carte digitale : aussi pour les sites sur mesure, et un seul QR code (suite de L118, fusionné le 28/11 à 16 h 56)

Risque : faible (affichage admin et page publique /carte ; aucune donnée de paiement, aucune migration).
L118 a été fusionné avant ses dernières corrections. Décision de Clément (28/11, 16 h 45) : « il la faut aussi pour les sites personnalisés ».

## À faire
1. **Sites sur mesure (Cleanyzer, Spirit ACS…)** : la carte digitale est disponible comme pour tout le monde.
   - Retirer `digital-card` des onglets masqués dans `lib/admin/custom-site-admin-profile.ts` (commit L118 « carte digitale masquée pour Cleanyzer »).
   - Annuler le retrait dans la recherche des paramètres pour Spirit ACS (commit L118 « la recherche Spirit ACS ne propose pas la carte digitale »),
     et retirer `standardOnly: true` de l'entrée « Carte digitale » de `lib/admin/settings-search.ts` si c'est ce qui la masque.
   - La règle L102 continue de masquer seulement « Partagez votre lien » et « Intégrer la réservation ».
2. **Page publique `/carte`** : active pour les sites sur mesure aussi ; le lien et les QR codes affichés dans l'onglet utilisent le domaine du site
   sur mesure quand il en a un (ex. cleanyzer.fr/carte).
3. **Onglet « Carte digitale »** : retirer le bloc « Votre lien de réservation » affiché au-dessus (un seul lien, un seul QR code à imprimer).
4. Mettre à jour les tests de L118 qui vérifiaient le masquage (ils doivent maintenant vérifier la présence).

## Tests
Onglet et recherche présents pour un site sur mesure ; /carte servi sur le domaine sur mesure ; un seul QR code dans l'onglet ; règle L102 (Partagez
votre lien, Intégrer la réservation) toujours respectée ; tenant B ne voit pas la carte de A.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
