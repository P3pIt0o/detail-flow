# L150 — Spirit ACS : corrections demandées par Corentin (03/12/2026)

Risque attendu : faible (site sur mesure Spirit ACS uniquement : `components/custom-sites/spirit-acs/`). Aucun autre tenant touché.
Tous les prix ci-dessous viennent du courriel de Corentin (gérant de Spirit ACS) : les reprendre tels quels, n'en inventer aucun.

## Corrections
C1. **Entretien régulier** (page « Nettoyage automobile » et partout où il apparaît) : mensuel / bimestriel, jamais « trimestriel ».
    Citadine 90 € / 110 € ; Berline / Sportive 100 € / 120 € ; SUV 110 € / 130 € ; Monospace 120 € / 140 € ; 7 places / Pick-up 130 € / 150 €.
    Vérifier que `configurator/flow-data.ts` (ENTRETIEN) et `seo-content.ts` affichent exactement cette grille, y compris la ligne 7 places / Pick-up.
C2. **Formule intérieur « comme neuf » + extérieur « indispensable »** : ajouter la grille sur la page « Nettoyage automobile » :
    Citadine 160 € ; Berline ou sportive 180 € ; SUV 200 € ; Monospace 220 € ; 7 places ou pick-up 240 €.
C3. **Horaires** sur le site (pied de page, page contact) ET dans les données structurées (openingHours / LocalBusiness) :
    Lundi au vendredi 9 h – 18 h, sur rendez-vous ; samedi 10 h – 17 h, sur rendez-vous ; dimanche fermé.
C4. **Prix des protections** sur la page « Protection céramique » :
    Cire 1 an : 120 € ; Céramique CarPro 2 ans : 200 € ; Céramique Gyeon 36 mois : 300 € ; Céramique bicouche Gtechniq 5 ans : 350 €.
    (Remplace les montants actuels s'ils diffèrent, par exemple CarPro.) Mettre aussi à jour le configurateur si ces options y figurent.
C5. **Facebook** : ajouter le lien https://www.facebook.com/share/19A8aeRPXs/ à côté d'Instagram et TikTok (pied de page, `spirit-footer.tsx`),
    même style, `rel="noopener"`, libellé accessible « Facebook de Spirit ACS ». Ajouter aussi l'URL dans `sameAs` des données structurées.
C6. **Adresses avec `?tenant=spirit-acs`** : sur le domaine spiritacs.com, toute page appelée avec `?tenant=` doit avoir une URL canonique SANS ce
    paramètre (balise canonical) et le sitemap ne doit lister que des URL sans paramètre. Si une redirection 301 vers l'URL propre est simple et
    sûre sur le domaine personnalisé, la faire. `/blog` sans paramètre doit répondre 200 (vérifier par un test).

## Critères
- Tests : chaque grille de prix ci-dessus vérifiée par un test (montants exacts), lien Facebook présent, horaires présents, canonical sans `?tenant`.
- Aperçu `.lot-state/L150.apercu.html` des pages Nettoyage automobile, Protection céramique et du pied de page.
- Aucun texte ne mentionne d'outil ni d'intelligence artificielle.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
