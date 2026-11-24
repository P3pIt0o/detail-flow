# L74 — Cartes cadeaux (achat en ligne par les clients des pros)

Risque : CRITIQUE (paiement Stripe, nouvelle table, argent des clients des pros). Promis à un client pour la semaine du 30/11/2026.
Migration additive uniquement, jamais exécutée en production par le lot (Clément l'applique). Isolation stricte entre pros.

## Objectif
Un pro (toutes formules, y compris gratuite) vend des cartes cadeaux depuis sa page de réservation ; ses clients les offrent ;
le bénéficiaire les utilise pour payer une prestation.

## Décisions (recommandations acceptées par Clément — ne pas les redemander)
1. Le pro active les cartes cadeaux dans Paramètres et choisit des montants fixes (par défaut 50, 100, 150 €) et/ou « montant libre » (20 à 500 €).
2. Achat sur la page publique du pro (bouton « Offrir une carte cadeau ») : montant, nom de l'acheteur, nom et e-mail du bénéficiaire
   (ou « je l'imprime moi-même »), message optionnel. Paiement par le flux Stripe déjà utilisé pour les acomptes/paiements du pro
   (même compte Stripe du pro, même commission DetailFlow que les paiements en ligne existants — ne pas créer de nouveau tarif).
3. Après paiement (webhook) : code unique non devinable (ex. CADEAU-XXXX-XXXX), carte au format PDF/page imprimable aux couleurs du pro,
   envoyée par e-mail au bénéficiaire et à l'acheteur. Validité 12 mois, affichée sur la carte.
4. Utilisation : champ « Carte cadeau » à l'étape paiement de la réservation ; le solde couvre tout ou partie, le reste se paie normalement.
   Solde conservé si non utilisé en entier. Une carte n'est utilisable que chez le pro qui l'a vendue.
5. Admin du pro : liste des cartes (code, montant, solde, acheteur, bénéficiaire, date, expiration, statut) + ajout manuel d'une carte
   vendue en main propre (sans paiement en ligne) + désactivation.
6. Remboursement / litiges : géré par le pro depuis son Stripe ; DetailFlow marque la carte « désactivée » si le paiement est remboursé.

## Hors périmètre
Cartes de fidélité (autre lot), cartes multi-pros, cartes physiques, TVA spécifique (le reçu reprend la mention existante des paiements).

## Vérification
- Tests : création après paiement réussi uniquement (idempotent sur le webhook), code unique, solde décrémenté une seule fois,
  impossible d'utiliser la carte d'un autre pro, expiration respectée, carte désactivée refusée.
- Captures : page publique, e-mail/carte, étape paiement, admin. Aucune mention d'IA visible par les clients.
- Contre-expertise indépendante obligatoire (paiement).
