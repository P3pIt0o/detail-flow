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

## Décisions prises par délégation (L91, plan approuvé)
- Droit : clé existante `automations` réutilisée (BUSINESS, ENTERPRISE, PRO en offre unique) ; pas de nouvelle clé `advanced_automations` ; `PLAN_MATRIX` inchangée. Contrôle serveur à l'enregistrement, à chaque passe et avant chaque envoi.
- L90 non fusionné sur cette branche : on réutilise les briques d'envoi de Flow (SMS, e-mail, désinscription `flow_opt_outs`, 9 h-19 h, 20 messages par passe).
- Réglages : tables `automation_rules` et `automation_sends` (migration `scripts/l91-automatisations-migration.sql`). Devis : relance après 3 jours (2, 3, 5, 7, 14), une seule, rattrapage 30 jours. Inactif : 6 mois (3, 6, 9, 12). Entretien : délai par prestation, même table que Flow. Remerciement : au plus 48 h après la visite.
- Textes préremplis, 500 caractères, variables `{prenom}` `{entreprise}` `{prestation}` `{lien}`, lien de désinscription toujours ajouté.
- Pas de doublon avec Flow : un interrupteur L91 actif (entretien ou inactif) remplace la proposition Flow du même type ; 30 jours entre deux messages automatiques (hors remerciement).
- Canal : SMS si mobile, droit SMS et SMS offerts restants ; sinon e-mail. SMS débité après envoi réussi. Échec jamais rejoué.
- Offres : « Automatisations avancées » inclus dans Performance (ancienne grille) et dans l'offre unique ; sorti de « Prochainement ». Aucun prix ni quota modifié.
