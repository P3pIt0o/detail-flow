# L100 — Module « Campagnes pub » (le « Marketing avancé » de Performance et Équipe)

Risque : critique (données, service tiers Meta, droits par plan). Validé par Clément (27/11) : « Marketing avancé » = module pub.
Contenu métier de référence : document « Programme Pub Detailer » (principe zone + offre + preuve + coût d'une réservation, 4 semaines, réglages Meta,
créations, erreurs) — repris dans `docs/lots/L100-programme-pub.md` (à écrire dans le lot à partir du résumé ci-dessous, sans chiffre inventé).

## Phase 1 (ce lot) : préparer, lancer pas à pas, mesurer — sans connexion à Meta
- Feature gated `ad_campaigns`, ouvert à l'offre unique payante (L112, décision du 27/11) et pendant l'essai ; contrôle serveur.
- **Préparer une campagne** en 4 écrans : l'offre d'appel (une prestation du catalogue, prix « dès » existant) → la zone (communes ou rayon, reprise du lieu
  d'intervention) → les visuels (choisir 3 photos de sa galerie ; génération automatique des formats 4:5 et 9:16 avec prestation, prix « dès » et zone,
  aux couleurs de sa page) → le texte (3 modèles prérédigés à adapter, sur le modèle « ce que tu fais, où, et l'action »).
- **Lien suivi** propre à chaque campagne vers sa page de réservation (paramètres de suivi), et attribution des réservations reçues par ce lien.
- **Lancer** : guide pas à pas pour le Gestionnaire de publicités Meta avec les réglages recommandés du programme (objectif Trafic ou Messages, zone, budget
  quotidien fixe saisi par le pro, emplacements), boutons « copier » pour chaque champ et téléchargement des visuels.
- **Mesurer** : le pro saisit le budget dépensé chaque semaine (un champ) ; DetailFlow affiche clics sur le lien, réservations venues de la campagne, **coût
  d'une réservation**, et le conseil de la semaine selon les règles du programme (beaucoup de clics sans réservation → la page ; peu de clics → le visuel ;
  coût sous la marge deux semaines → augmenter par paliers ; au-dessus → couper et changer une seule chose).
- Migration additive (`scripts/l100-campagnes-pub-migration.sql`), exécutée par Clément. Tenants : tout filtré par `companyId`, tests tenant B ≠ A.
- Offres : « Marketing avancé » passe des « Prochainement » aux points inclus de Performance sous le nom « Campagnes pub » (aucun autre texte de vente).

## Phase 2 (hors lot, à signaler) : connexion directe à Meta (création et statistiques automatiques) — demande l'application Meta et sa validation par Meta,
démarches que seul Clément peut faire.
Aperçu : les 4 écrans de préparation + l'écran de mesure (téléphone).

## Décisions (30/11, 12 h 55) — réponses à la revue métier, à appliquer telles quelles
- Aucun chiffre de clics affiché au pro (le « 30 clics » n'est pas validé) : les conseils de la semaine reprennent les phrases du programme
  (« Beaucoup de clics, aucune réservation… », « Peu de clics… ») sans nombre à l'écran ; le seuil interne reste un paramètre unique dans le code, commenté.
- Accès : droit `ad_campaigns`, offre unique payante (L112) et période d'essai, contrôle côté serveur (comme écrit plus haut). Sans le droit : entrée de
  menu masquée et page qui renvoie le message standard d'indisponibilité.
- Carte Performance : « Marketing avancé » quitte « Prochainement » et devient « Campagnes pub » dans les points inclus (déjà décidé le 27/11, voir plus haut).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

## Décision de Clément (06/12 02:51) — tranchée par Apollon par délégation
J'ai fini de lire la fiche, la maquette et les relectures ; voici la décision.

**Décision :** garder le code actuel de l'écran de mesure, sans revenir à l'ancienne maquette (cela mélangerait à nouveau budget et conseil de semaines différentes), et je valide par délégation ses écarts : semaine terminée jugée et nommée « Semaine N : », « Conseil disponible le … », champ de la semaine terminée sans budget, « Corriger le budget », « Supprimer la campagne », coût « — » ; ajouter ces états à l'aperçu sans contourner la garde (si elle refuse `.lot-state/`, les décrire dans le rapport) et inscrire l'écart sous « Décisions prises par délégation », à relire par Clément avant fusion. Relancer ensuite la vérification complète quand aucun autre lot ne charge la machine, sans toucher aux tests ni à leurs délais, et ne considérer le lot vert que si les 19 fichiers se chargent et que le test de durée L82 passe (sinon, signaler le blocage avec l'erreur exacte).
