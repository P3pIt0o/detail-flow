# L91 — Automatisations avancées (Performance et Équipe)

Risque : critique. Après L90 (réutilise ses envois). Fonction annoncée « Prochainement » dans Performance.

## À faire
- Feature gated `advanced_automations` (BUSINESS, ENTERPRISE), contrôle serveur.
- Automatisations prêtes à l'emploi, chacune activable d'un interrupteur avec texte prérempli modifiable : rappel d'entretien X mois après une prestation
  (X choisi par le pro, valeur par défaut proposée par prestation), relance d'un devis non accepté après N jours, relance d'un client inactif, message de
  remerciement après la visite. Aucune n'est activée par défaut.
- Exécution par le cron existant (pas de nouveau cron toutes les minutes : respecter L81, la base doit pouvoir dormir), idempotente (jamais deux fois le
  même message), crédits SMS décomptés, désinscription respectée.
- Journal par client (« relance d'entretien envoyée le … »). Tests : idempotence, fuseau du tenant, crédits épuisés, tenant B ≠ A.
- Texte des offres : « Automatisations avancées » passe dans les points inclus de Performance (et Équipe hérite).
Aperçu : écran des automatisations (téléphone).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
