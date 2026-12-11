-- L160 — envoi de l'avant / après au client (au choix du detailer).
-- Additive et idempotente. À appliquer à la main, Preview d'abord, après l105-visit-reports-migration.sql.
-- visit_reports.send_to_client : choix visite par visite. NULL = aucun choix = rien n'est envoyé.
-- settings.visit_photos_send_default : état initial de l'interrupteur dans « Fin de visite » (désactivé).
-- Sans cette migration : interrupteur et réglage masqués, aucune photo envoyée.

ALTER TABLE "visit_reports" ADD COLUMN IF NOT EXISTS "send_to_client" boolean;
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "visit_photos_send_default" boolean NOT NULL DEFAULT false;
