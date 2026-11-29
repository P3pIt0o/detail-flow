import { NextResponse } from "next/server"
import { processDueNotifications } from "@/lib/notifications/outbox"
import { rejectUnauthorizedCron } from "@/lib/cron/auth"
import { runFlowAutomations } from "@/lib/flow/automation/run"
import { processFlowCalls } from "@/lib/flow/calls-store"
import { runCoachPass } from "@/lib/coach/send"

// Toujours dynamique : ne jamais mettre en cache l'exécution du cron.
export const dynamic = "force-dynamic"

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

  const now = new Date()
  // L128 : passe Flow isolée — son échec ne bloque jamais les notifications (et inversement).
  let flow: unknown = { ran: false }
  try {
    flow = await processFlowCalls(now)
  } catch (e) {
    console.error("[cron/notifications] flow_error", { kind: e instanceof Error ? e.name : "unknown" })
    flow = { ran: false, error: "flow_error" }
  }

  // L130 — passe Flow (météo, relances, offres de saison), même garde
  // NOTIFICATIONS_ENABLED. Isolée : une erreur Flow ne touche pas les notifications.
  let automations: unknown = { ran: false }
  try {
    automations = await runFlowAutomations(now)
  } catch (e) {
    console.error("[cron/notifications] flow_error", { kind: e instanceof Error ? e.name : "unknown" })
    automations = { ran: false, reason: "error" }
  }

  let result: Awaited<ReturnType<typeof processDueNotifications>> | null = null
  try {
    result = await processDueNotifications(now)
  } catch (e) {
    console.error("[cron/notifications] unexpected_error", { kind: e instanceof Error ? e.name : "unknown" })
  }

  // L110 — conseil du jour (notification ou e-mail choisis par la personne).
  // Passe APRÈS les notifications dues (les rappels ne sont jamais retardés),
  // plafonnée par passage ; même garde NOTIFICATIONS_ENABLED ; isolée : son
  // échec ne touche rien d'autre.
  let coach: unknown = { ran: false }
  try {
    coach = await runCoachPass(now)
  } catch (e) {
    console.error("[cron/notifications] coach_error", { kind: e instanceof Error ? e.name : "unknown" })
    coach = { ran: false, reason: "error" }
  }

  if (!result) return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 })
  return NextResponse.json({ ok: true, ...result, flow, automations, coach })
}
