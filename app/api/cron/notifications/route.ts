import { NextResponse } from "next/server"
import { processDueNotifications } from "@/lib/notifications/outbox"
import { rejectUnauthorizedCron } from "@/lib/cron/auth"
import { processDueCampaigns } from "@/lib/campaigns/store"

// Toujours dynamique : ne jamais mettre en cache l'exécution du cron.
export const dynamic = "force-dynamic"
// L90 — la passe des campagnes a un budget de 180 s, borné à 280 s depuis le début de
// la route (campaignPassDeadline) : la fonction vit au-delà pour ne jamais couper un envoi.
export const maxDuration = 300

/**
 * Passe des notifications LOT D, toutes les 30 minutes (vercel.json) :
 *  - rappel AU PROFESSIONNEL 1 h / 2 h / 24 h avant le RDV ;
 *  - demande d'avis AU CLIENT après completed_at.
 * Le rappel historique AU CLIENT (J+1) reste dans /api/cron/reminders.
 *
 * Garde : rejectUnauthorizedCron (CRON_SECRET absent => 503, jeton absent ou
 * faux => 401). Ensuite processDueNotifications est fail-closed :
 *  - NOTIFICATIONS_ENABLED ≠ "true" => 200 { ran:false, reason:"disabled" }, aucun accès DB ;
 *  - migration LOT D absente => 200 { ran:false, reason:"migration_pending" }.
 * Exception inattendue => réponse générique, log sans PII ni secret.
 */
export async function GET(request: Request) {
  const denied = rejectUnauthorizedCron(request)
  if (denied) return denied

  const routeStartMs = Date.now()
  try {
    const now = new Date()
    const result = await processDueNotifications(now)
    // L90 — passe des campagnes (fail-closed : CAMPAIGNS_ENABLED ≠ "true" ou migration
    // absente => ran:false). Isolée : son échec n'annule pas le résultat des notifications.
    let campaigns: Awaited<ReturnType<typeof processDueCampaigns>> | { ran: false; reason: "error" }
    try {
      campaigns = await processDueCampaigns(now, routeStartMs)
    } catch (e) {
      console.error("[cron/notifications] campaigns_error", { kind: e instanceof Error ? e.name : "unknown" })
      campaigns = { ran: false, reason: "error" }
    }
    return NextResponse.json({ ok: true, ...result, campaigns })
  } catch (e) {
    console.error("[cron/notifications] unexpected_error", { kind: e instanceof Error ? e.name : "unknown" })
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 })
  }
}
