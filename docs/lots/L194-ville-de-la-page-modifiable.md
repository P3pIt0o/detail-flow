# L194 — Ville affichée sur la page de réservation modifiable dans Paramètres

Risque : faible (interface admin + une colonne existante ; aucune migration, aucun prix).
Origine : Thimawash (15/12/2026). La page /r/<slug> et /book/<slug> affichent `companies.city` (en-tête, « Infos pratiques »,
titre SEO), mais aucun écran de Paramètres ne permet de la modifier : le detailer change l'adresse de l'atelier
(`settings.workshop_city`) et sa page garde l'ancienne ville. Corrigé à la main en base pour Thimawash (Pottes → « Celles & Tournai »).

## À faire
- Dans Paramètres, section où se trouvent l'adresse et la zone : champ « Ville ou zone affichée sur votre page »
  (valeur par défaut = `companies.city` ; aide : « Ex. : Celles & Tournai »). Enregistre `companies.city` pour l'entreprise de la
  session uniquement (`requireCompanyMember`), 80 caractères max, texte nettoyé.
- Quand l'adresse de l'atelier change et que `companies.city` est vide, proposer la ville de l'atelier en pré-remplissage.
- Aperçu en direct sous le champ : « Votre page affichera : Jusqu'à 70 km autour de <valeur> ».
- Tests : enregistrement pour A uniquement (B inchangé) ; valeur vide refusée avec message clair ; longueur max.

## Ajout 15/12 16 h 35 : mention de TVA selon le pays
Défaut actuel : `settings.vatExemptNote` = « TVA non applicable, art. 293 B du CGI » (mention FRANÇAISE) pour toutes les entreprises,
même belges. Corrigé à la main pour Thimawash (BE) : « Régime particulier de franchise des petites entreprises » (mention belge).
- Entreprise BE en franchise : défaut et exemple d'aide = « Régime particulier de franchise des petites entreprises ».
- Entreprise FR : inchangé. Entreprise CH : aucun défaut automatique (ne rien inventer) ; laisser le champ vide avec l'aide.
- Ne modifier que la valeur par défaut affichée/proposée (code), jamais les valeurs déjà enregistrées en base. Tests par pays.

## Pour les clients
Rien à annoncer.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.
