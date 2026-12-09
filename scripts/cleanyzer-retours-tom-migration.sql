-- ============================================================================
--  L159 — Retours de Tom (Cleanyzer) : corrections de DONNÉES (aucun changement de schéma)
-- ============================================================================
--  Limitée au tenant dont le slug est « cleanyzer » ; idempotente (rejouable sans effet) ;
--  aucune suppression de colonne ni de ligne, aucun renommage de colonne, aucun changement de type.
--
--   1) Intérieur Excellence × SUV : 165 € (le script d'import disait 160 €).
--   2) Ordre des types de véhicule : Citadine, Berline, SUV.
--   3) Option « Vomi » renommée « Accident de soirée » (slug et prix inchangés).
--   4) Option « Duo » : libellé « Duo (vapeur + ozone) », placée juste après Ozone et Vapeur.
--
--  À APPLIQUER À LA MAIN : Preview d'abord ; en production, créer avant une branche de
--  sauvegarde Neon. Ne jamais exécuter automatiquement.
-- ============================================================================

BEGIN;

-- 0) Garde : le tenant doit avoir exactement un type « Citadine », « Berline » et « SUV » (nom exact, sans joker).
--    Sinon la migration s'arrête et rien n'est modifié (transaction annulée).
DO $$
DECLARE
  cid integer;
  n text;
BEGIN
  SELECT id INTO cid FROM companies WHERE slug = 'cleanyzer';
  IF cid IS NULL THEN RETURN; END IF;
  FOREACH n IN ARRAY ARRAY['citadine', 'berline', 'suv'] LOOP
    IF (SELECT count(*) FROM vehicle_types WHERE "companyId" = cid AND lower(trim(name)) = n) <> 1 THEN
      RAISE EXCEPTION 'L159 : type de véhicule « % » absent ou en double chez Cleanyzer — migration annulée', n;
    END IF;
  END LOOP;
END $$;

-- 1) Prix SUV de l'Intérieur Excellence
UPDATE service_prices sp
   SET "priceCents" = 16500
  FROM services s, vehicle_types v, companies c
 WHERE c.slug = 'cleanyzer'
   AND s."companyId" = c.id
   AND v."companyId" = c.id
   AND sp."serviceId" = s.id
   AND sp."vehicleTypeId" = v.id
   AND s.slug = 'interieur-excellence'
   AND lower(trim(v.name)) = 'suv'
   AND sp."priceCents" <> 16500;

-- 2) Ordre des véhicules : Citadine, Berline, SUV
UPDATE vehicle_types v
   SET "sortOrder" = CASE
         WHEN lower(trim(v.name)) = 'citadine' THEN 1
         WHEN lower(trim(v.name)) = 'berline' THEN 2
         WHEN lower(trim(v.name)) = 'suv' THEN 3
       END
  FROM companies c
 WHERE c.slug = 'cleanyzer'
   AND v."companyId" = c.id
   AND lower(trim(v.name)) IN ('citadine', 'berline', 'suv')
   AND v."sortOrder" IS DISTINCT FROM CASE
         WHEN lower(trim(v.name)) = 'citadine' THEN 1
         WHEN lower(trim(v.name)) = 'berline' THEN 2
         WHEN lower(trim(v.name)) = 'suv' THEN 3
       END;

-- 3) « Vomi » → « Accident de soirée »
UPDATE options o
   SET name = 'Accident de soirée'
  FROM companies c
 WHERE c.slug = 'cleanyzer'
   AND o."companyId" = c.id
   AND o.slug = 'vomi'
   AND o.name <> 'Accident de soirée';

-- 4) « Duo » : libellé, puis place juste après Ozone et Vapeur (les options suivantes sont décalées d'un cran)
UPDATE options o
   SET name = 'Duo (vapeur + ozone)'
  FROM companies c
 WHERE c.slug = 'cleanyzer'
   AND o."companyId" = c.id
   AND o.slug = 'duo-ozone-vapeur'
   AND o.name <> 'Duo (vapeur + ozone)';

DO $$
DECLARE
  cid integer;
  m integer;
  duo_pos integer;
BEGIN
  SELECT id INTO cid FROM companies WHERE slug = 'cleanyzer';
  IF cid IS NULL THEN
    RAISE NOTICE 'L159 : aucune entreprise au slug cleanyzer — rien modifié (vérifier le slug)';
    RETURN;
  END IF;
  SELECT max("sortOrder") INTO m FROM options WHERE "companyId" = cid AND slug IN ('ozone', 'vapeur');
  SELECT "sortOrder" INTO duo_pos FROM options WHERE "companyId" = cid AND slug = 'duo-ozone-vapeur';
  IF m IS NULL OR duo_pos IS NULL OR duo_pos = m + 1 THEN RETURN; END IF;
  UPDATE options SET "sortOrder" = "sortOrder" + 1
   WHERE "companyId" = cid AND "sortOrder" > m AND slug <> 'duo-ozone-vapeur';
  UPDATE options SET "sortOrder" = m + 1 WHERE "companyId" = cid AND slug = 'duo-ozone-vapeur';
END $$;

COMMIT;

-- CONTRÔLES À LANCER À LA MAIN AVANT/APRÈS (lecture seule) :
--   SELECT slug, name, "priceCents", "sortOrder" FROM options
--    WHERE "companyId" = (SELECT id FROM companies WHERE slug = 'cleanyzer') ORDER BY "sortOrder";
--   -> l'option phares doit avoir « phare » ou « optique » dans son slug ou son nom (sinon la remise -10 % ne s'applique pas).
--   SELECT id, name FROM vehicle_types WHERE "companyId" = (SELECT id FROM companies WHERE slug = 'cleanyzer');
--   -> exactement un type nommé « Citadine », « Berline » et « SUV » (la garde de départ l'impose).
