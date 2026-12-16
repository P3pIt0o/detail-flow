# L176 — Formation DetailFlow : Kit commercial, Méthodes US et Manuel technique (contenus)

Base : L175 (lot empilé : remplit les rubriques créées par L175)
Risque : faible (contenus).
Demande de Clément (11/12/2026) : « énormément de ressources, inspiré de techniques des États-Unis ».

## Kit commercial (`content/formation/kit/`)
Scripts et messages prêts à copier, chacun avec « quand l'utiliser » et un bouton Copier : appel à un garage ou un concessionnaire, visite chez un
revendeur d'occasion, réponse à « c'est cher », relance de devis J+2 et J+7, demande d'avis Google après prestation, message de réservation manquée,
modèle de devis flotte, présentation de l'abonnement d'entretien. Tutoiement entre detailers, mais les messages destinés aux clients du detailer sont au
vouvoiement.

## Méthodes US (`content/formation/methodes-us/`)
Fiches adaptées au marché français et suisse, chacune avec : le principe, pourquoi ça marche, comment l'appliquer ici, et **les sources consultées**
(recherche web à faire par l'agent : guides et formations de detailing américains reconnus, en citant les pages) : formules « bon / mieux / meilleur »,
abonnement d'entretien mensuel, vente de la céramique pendant l'inspection, comptes flottes et concessions, le cycle des avis, prix par taille de
véhicule et état, options en supplément (poils, sable), relance des clients inactifs. Aucun chiffre américain présenté comme valable en France sans le dire.

## Manuel technique (`content/formation/manuel/`)
Une page par prestation (intérieur, extérieur, polissage, céramique, cuir, odeurs, phares) : matériel, étapes dans l'ordre, erreurs fréquentes, temps
indicatif marqué « exemple ». Source : le pack Flow (`conseils-techniques.json`, `referentiel-prestations.json`, `referentiel-produits-outils.json`),
reformulé ; aucune marque recommandée sauf partenaires de la boutique, cités comme tels.

## Règles
Aucun emoji, aucune mention d'IA, aucun texte copié d'une autre formation. Chaque fiche relue avec la règle « un artisan le dirait-il ? ».
Tests : chaque fichier de contenu est valide (titre, résumé, sections), chaque lien de source répond en https.

## Pour les clients
Rien à annoncer.

## Annonce reportée
Ce lot ajoute les textes, mais aucune page ne les affiche encore. À annoncer (ici et dans `lib/newsletter/news.ts`) avec le lot qui les rendra visibles :
« Formation DetailFlow : scripts de vente prêts à copier, méthodes américaines adaptées et manuel technique par prestation. »

## Décisions du 11/12/2026, 11 h 30
Rédiger aussi en entier les parcours **3. Développer** et **4. Structurer** définis dans L175 (même format d'étape : texte court, outil, cases à cocher,
bloc « Le faire dans DetailFlow » seulement pour une fonction existante). DA DetailFlow, objectif confiance : accompagner, ne pas vendre.

## Décisions du 11/12/2026, 17 h 10 (Clément) — prioritaires sur tout ce qui précède
- **Source n° 1 : les vraies conversations de detailers**, `docs/lots/L176-medias/vista-anonymise.txt` (près de 10 000 messages, anonymisés) et, à lire en premier, `docs/lots/L176-medias/vista-nouveaux-echanges.txt` (échanges récents et sujets cités par Vista). Commence par en
  tirer `docs/lots/L176-medias/problemes-terrain.md` : les 30 problèmes qui reviennent le plus (prix, clients pros, organisation, technique, matériel,
  administratif, trouver des clients…), avec combien de fois ils reviennent et les solutions que les membres ont réellement données. **Chaque fiche et
  chaque étape répond à un de ces problèmes**, et cite en tête « Le problème » tel que les detailers le vivent (reformulé, jamais mot pour mot, aucun
  nom ni détail qui identifie quelqu'un).
- **Sources n° 2, pour que ce soit juste et pragmatique** : chercher sur le web des sources sérieuses et vérifiables (URSSAF, service-public.fr, CCI,
  fabricants de produits, formations et guides de detailing reconnus aux États-Unis et en France) et les citer en bas de chaque fiche. Tout chiffre a
  sa source ou est marqué « exemple ». Rien d'inventé.
- **Chaque module et chaque étape doit faire évoluer le detailer.** Format obligatoire de chaque étape :
  1. *Ce que tu sauras faire à la fin* (un résultat concret et vérifiable, ex. « ton prix de céramique est calculé et affiché sur ta page ») ;
  2. *Le problème* (venu des conversations) ;
  3. *La méthode* en 3 à 6 actions concrètes, dans l'ordre, faisables en une soirée ;
  4. *L'outil* (calculateur, modèle, script ou checklist prêt à l'emploi) ;
  5. *La preuve que c'est fait* (cases à cocher mesurables) ;
  6. *Le faire dans DetailFlow* seulement si la fonction existe.
  Une étape qui n'apporte pas un résultat concret est supprimée. Pas de remplissage, pas de généralités.
- Le lot est redémarré pour repartir sur ces règles (l'ancien plan est archivé).

## Rappel du 11/12, 17 h 25 (Clément) — les référentiels métier existent déjà dans DetailFlow
- `lib/flow/packs/detailing/referentiel-produits-outils.json` : **13 types de nettoyage** (ordre de travail intérieur, plastiques, tissus et moquettes,
  cuir, vitres, prélavage, lavage, jantes et pneus, polissage, protection et céramique, odeurs, poils d'animaux, matériel pour débuter) avec les
  produits et outils cités par les detailers (12 075 messages analysés, anonymisés, sans marque sponsorisée, dilutions toujours renvoyées à l'étiquette).
- `lib/flow/packs/detailing/referentiel-prestations.json` : **10 prestations** (intérieur, intérieur complet, poils et sable, extérieur, vitres, cuir,
  phares, polissage et céramique, canapés et tapis, utilitaires) avec leur matériel.
Le **Manuel technique** et le module « Matériel pour démarrer » partent de ces deux fichiers (une page par type de nettoyage : ordre de travail, outils,
produits par usage, erreurs fréquentes), complétés par les conversations Vista récentes. Ne rien réinventer de ce qui y est déjà.

## Décisions du 12/12/2026, 0 h 20 (Clément) — formation n° 1 : contenus fondés sur Vista et sources vérifiées
Lire d'abord `docs/lots/L175-medias/PLAN-FORMATION-N1.md` (parties 2, 4 et 5) : besoins réels classés (4 analyses complètes de Vista), cadre légal 2026
vérifié avec liens, catalogue des kits. Ce lot écrit les **contenus texte** (`content/formation/…`) ; L178 en fait les PDF au nom du detailer.
- Priorité des contenus = ordre des besoins de la partie 2. Chaque fiche répond à un problème réellement vécu (jamais cité mot pour mot).
- **Kit commercial** : ajouter la liste de 30 cibles pros avec une accroche chacune, la séquence e-mail J0 / J+3 / J+7, le rappel d'un contact
  Meta en moins de 5 min, les réponses à « on a déjà quelqu'un » et « c'est trop cher ». **Objets d'e-mail : jamais « URGENT », jamais de fausse
  collaboration ni de « Re: » trompeur** (le pro se sent piégé, classe en indésirable, les filtres pénalisent ensuite tous les envois). On fait
  tester 3 objets honnêtes et précis, et on garde le plus ouvert. Chaque e-mail de prospection : qui écrit + moyen de se désinscrire (CNIL).
  Téléphone vers les particuliers : interdit sans consentement depuis le 11/08/2026 (Bloctel supprimé) : le kit ne propose d'appeler que des pros.
- **Avis Google** : jamais de contrepartie ni d'échange d'avis (interdit) ; QR, carte, SMS après la prestation.
- **Ce qui marche ailleurs** (ex-Méthodes US) : formules en paliers, prix par taille et état, plans d'entretien, démarchage des concessions
  (tenir son prix, proposer une offre d'essai plutôt qu'une remise), inspection photo à l'arrivée. Aucune promesse de revenu.
- **Repères de prix** : uniquement des fourchettes déclarées par des detailers, marquées « repères déclarés, non vérifiés, à adapter » ;
  jamais un prix conseillé par DetailFlow.
- **Manuel technique** : fiches de la partie 5 (intérieur pas à pas, moquettes et sable, poils, tableau des taches, odeurs et ozone avec la
  sécurité, ciel de toit, jantes et produits interdits par surface, lavage 2 seaux, vitres, phares, préparation polissage/céramique,
  dilutions, microfibres, contrôle final, hiver) + santé et sécurité (EPI, FDS, dos, genoux).
- Tout point légal porte le lien officiel et « Vérifié le 11/12/2026 » ; les points marqués ⚠ dans le plan sont écrits avec prudence
  (« à confirmer auprès de la CMA / de votre commune »).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
