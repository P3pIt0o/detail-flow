# L121 — Trouver des clients pros : prospection guidée et relances automatiques, avec des conseils de terrain

Risque : critique (nouvelles données par entreprise, appel à une API publique externe, envois automatiques, droits de l'offre payante).
Après L90 (réutilise ses envois). Demande de Clément (28/11) : « il faut vraiment une automatisation de prospection avec des conseils au top ;
on avait prévu des lots d'automatisation pour la formule pro ».
Conseils : `docs/lots/L121-medias/conseils-prospection.json`, à recopier dans le code (ex. `lib/prospection/conseils.ts`) car le dossier
médias n'est jamais envoyé sur GitHub. Ce sont des retours de terrain de detailers (anonymisés) : les afficher comme
des conseils pratiques, jamais comme des garanties. Les chiffres sont des exemples cités.

## Pourquoi
Le frein n° 1 des detailers débutants, c'est trouver des clients réguliers, surtout des pros (garages, revendeurs, loueurs, flottes).
Ils démarchent au hasard, sans suivi, et oublient de relancer.

## Ce que ça fait (réservé à l'offre payante : `canUseFeature`, nouvelle fonctionnalité `pro_prospecting` dans PLAN_MATRIX, contrôle serveur)
1. **« Trouver des pros près de chez moi »** : liste d'entreprises autour de l'adresse du detailer (rayon au choix), par type de cible (garages,
   revendeurs, loueurs, contrôle technique, vitrage, entreprises avec flotte, VTC/taxis). Source : l'**API publique Recherche d'entreprises**
   (data.gouv.fr, gratuite ; codes d'activité NAF correspondants, à vérifier et lister dans le plan), cache côté serveur, limite d'appels.
   Aucune adresse e-mail collectée automatiquement. Bouton « Ajouter à ma liste » ; ajout manuel possible.
2. **Ma liste de prospects** (dans Clients, onglet « Prospects pros » ; aucune nouvelle entrée de menu principal) : étapes simples
   « À contacter → Contacté → Intéressé → Devis envoyé → Client » ; note, prochaine action, date.
3. **Relances automatiques** : rappel au detailer (« Repasser chez Garage X jeudi ») dans « Aujourd'hui » ; si un devis est envoyé et reste sans
   réponse, relance par e-mail au bout de N jours (texte prérempli, modifiable ; envois de L90, désinscription respectée, aucune relance en masse).
4. **Kit de démarchage** (contenu, pas de code compliqué) :
   - script de visite et d'appel ;
   - message de suivi après la visite ;
   - présentation PDF de l'offre pro du detailer, générée à ses couleurs avec ses prestations et ses prix ;
   - **modèle d'accord écrit** : prestations, fréquence, prix, paiement tous les 15 jours, majoration en cas de retard, préavis de rupture.
     Il porte la mention « modèle à adapter, ne remplace pas un conseil juridique ».
5. **Calculateur « prix pour une flotte »** : nombre de véhicules et fréquence → forfait mensuel. On peut le comparer au coût d'un salarié qui ferait
   le travail ; ce coût est saisi par le detailer, aucun montant n'est inventé.
6. **Conseils au bon moment** : un conseil du fichier, adapté à l'étape. Exemples : à « À contacter », aller sur place et discuter ; à « Devis envoyé »,
   relancer et rappeler sa réactivité. Les conseils « particuliers » s'affichent dans Performance, par exemple la carte « Votre avis compte ».
7. **Facture groupée pour un client pro** (si simple à faire dans ce lot, sinon une fiche séparée) : une facture mensuelle détaillée avec toutes les
   voitures du mois. Plusieurs detailers le demandent pour des flottes de plus de 30 véhicules.

## Règles
- Prospection B2B : respecter les règles de la CNIL pour la prospection par e-mail entre professionnels (offre liée à l'activité du destinataire,
  identification de l'expéditeur, désinscription). Les citer dans le plan.
- Tenant : tout est filtré par `companyId` venant de `requireCompanyMember()`. Le tenant B ne voit pas les prospects du tenant A.
- Migration additive et idempotente (`scripts/l121-prospection-migration.sql`), exécutée par Clément.
- Textes en français simple, sans « lead », « pipeline » ni « CRM » à l'écran : dire « prospects », « étapes », « suivi ».
- Aucun prix, quota ou texte de vente nouveau, en dehors de la ligne « Prospection pro » à ajouter aux points inclus de l'offre payante
  (dans `lib/pricing/plans.ts`, au même format que les autres).

## Aperçu (téléphone) et tests
Aperçu : recherche de pros, liste de prospects, kit de démarchage.
Tests : API simulée (cache, erreurs, limite d'appels), étapes, relance unique (idempotence), désinscription, droit de l'offre contrôlé côté serveur,
tenant B ≠ A.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
