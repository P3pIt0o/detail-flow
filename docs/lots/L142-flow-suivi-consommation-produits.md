# L142 — Flow : suivi de consommation des produits (extension de L131, version neutre réutilisable GroomFlow)

Risque : moyen (nouvelles colonnes additives, calculs, aucun paiement). Ne dépend d'aucun lot (L131 « tournée et produits » est déjà dans main).
Modèle : sonnet. Fusion automatique après contrôles (décision de Clément). Aperçu `.lot-state/L142.apercu.html` approuvé automatiquement.
Demande de Clément (01/12, 20 h 17), mot pour mot : « Nouveau lot Flow : suivi de consommation des produits (version neutre, réutilisable dans
GroomFlow). Tranche seul les détails, fusionne avec contrôles. » — points 1 à 6 ci-dessous.
**Ce n'est pas un nouveau module** : on étend l'onglet Produits et la fiche produit de L131 (colonnes additives), on ne duplique rien.

## 1. Fiche produit — carte « Suivi des produits »
Nom, contenance, prix d'achat, dilution utilisée par le detailer, dilution conseillée par le fabricant, dose conseillée par prestation
(pulvérisations ou ml). Flow pré-remplit la dose / dilution conseillée seulement quand le produit est dans la banque produits ET que le champ
`dilution_fabricant` y est renseigné ; sinon le champ reste à compléter (« voir l'étiquette »), jamais une valeur inventée.

## 2. Calcul
Achats enregistrés (date, quantité, prix) + prestations réalisées (rendez-vous terminés liés au produit via la prestation) = consommation réelle
par prestation, comparée à la dose conseillée. Fenêtre glissante de 3 semaines ; pas de calcul tant qu'il y a moins de 2 achats ou moins de 5 prestations.

## 3. Alerte économie
Si la consommation dépasse la dose conseillée de plus de 25 % sur 3 semaines : Flow le signale avec l'écart (%) et l'économie estimée en euros
par mois (calculée sur le rythme réel et le prix d'achat réel), plus UN conseil concret (dilution, nombre de pulvérisations, pulvérisateur moussant).
Ton de collègue, jamais de reproche (ex. « Votre nettoyant part un peu vite : environ 30 % au-dessus de la dose conseillée. En revenant à
2 pulvérisations par siège, vous économiseriez à peu près 9 € par mois. »). Une alerte par produit et par mois au maximum.

## 4. Rupture de stock
Prévenir avant la rupture d'après le rythme réel (« il vous reste environ 8 prestations, soit une dizaine de jours »), une seule fois par cycle d'achat.

## 5. Recommandations produits
Uniquement depuis la banque produits `lib/flow/packs/detailing/banque-produits.json` et le référentiel par type de nettoyage `referentiel-produits-outils.json` (copies de `docs/lots/L142-medias/`,
tirée du groupe d'entraide, anonymisée). Formulation : « Plusieurs detailers du terrain utilisent… ». Jamais un membre, jamais une marque
présentée comme sponsorisée, aucun chiffre inventé. Pack GroomFlow : banque vide par défaut (la carte fonctionne sans recommandations).

## 6. Règles
Aucun emoji ; Flow ne dit jamais comment il est fabriqué ; désactivable (ligne « Suivi des produits » dans les réglages de Flow, et dans
« Ce que Flow fait pour moi » quand L137 est en ligne). Textes métier dans le pack ; `companyId` uniquement depuis `requireCompanyMember()` ;
migration additive `scripts/flow-produits-conso-migration.sql` (IF NOT EXISTS).

## Tests
Seuil 25 % exact (24 % non, 26 % oui) ; une alerte par produit et par mois ; économie calculée sur les vrais prix ; pas de calcul avec trop peu de
données ; rupture annoncée une fois ; pas de dose pré-remplie sans `dilution_fabricant` ; recommandation seulement depuis la banque ;
désactivation ; tenant B ne voit rien du tenant A.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
