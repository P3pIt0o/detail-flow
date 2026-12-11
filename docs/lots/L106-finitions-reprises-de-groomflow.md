# L106 — Petites améliorations reprises de GroomFlow

Risque : faible à moyen. Code source : `~/groom-flow` (fork de DetailFlow, même cœur), **lecture seule, ne jamais le modifier**. Reprendre le code des lots GroomFlow cités (`~/groom-flow/docs/lots/` + `git log --grep`), l'adapter à DetailFlow : vocabulaire **véhicule / gabarit / detailing** (jamais animal, toilettage, pelage), marque par `lib/brand.ts`, charte et composants de DetailFlow, aucune table ni fichier du cœur renommé. Ce qui est propre au toilettage ne vient pas. Tenants : `requireCompanyMember()`, filtres `companyId`, tests tenant B ≠ A. Captures de référence (GroomFlow, 27/11) : `~/lots-a-venir/L103-medias/`.

## À reprendre (chaque point seulement s'il n'existe pas déjà dans DetailFlow)
- « À relancer » : clients à recontacter selon la fréquence habituelle de leur véhicule, bouton « Prendre rendez-vous » (GroomFlow L107, L164, L213).
- Page « Plus » rangée par rubriques avec une phrase d'aide sous chaque entrée, « Une question ? Nous écrire » (L208), « Copier mon lien » en bas (masqué
  pour les sites sur mesure, cf. L102).
- Confirmations avant suppression ou annulation (L185, L215), pages d'erreur et chargements en français (L176), bandeau « Pas de réseau » (L206),
  raccourcis de l'icône de l'application (L186), textes de 14 px minimum dans l'admin (L189), retrouver un client plus vite (L210).
- Premier lancement : questionnaire d'orientation et « Démarrer en 5 minutes » (L157, L169, L221) adaptés au detailing, en cohérence avec L96.
- Cartes cadeaux : si L74 n'est pas encore fusionné, comparer avec GroomFlow L203 et garder le meilleur des deux.
Aperçu : page Plus + une confirmation (téléphone).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
