import { NextResponse } from "next/server"
import { processDueNotifications } from "@/lib/notifications/outbox"
import { rejectUnauthorizedCron } from "@/lib/cron/auth"
import { runFlowAutomations, runFlowGapPasses } from "@/lib/flow/automation/run"
import { runAdvancedAutomations } from "@/lib/automations/run"
import { realAutomationDeps } from "@/lib/automations/store"
import { processFlowCalls } from "@/lib/flow/calls-store"
import { runCoachPass } from "@/lib/coach/send"
import { processCustomDomains } from "@/lib/custom-domains/service"
import { runFlowDailyPass } from "@/lib/flow/daily/service"
import { processDueCampaigns } from "@/lib/campaigns/store"
import { runMorningPush } from "@/lib/flow/morning-push"
import { runProspectFollowups } from "@/lib/prospection/followups"

// Toujours dynamique : ne jamais mettre en cache l'exécution du cron.
export const dynamic = "force-dynamic"
// Passes Flow (appels, relances, point du jour) après les notifications.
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
  const now = new Date()
  const startedAt = Date.now()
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

  // L121 — relance unique après devis (prospection pro), même garde
  // NOTIFICATIONS_ENABLED. Isolée : son échec ne bloque rien d'autre.
  let prospects: unknown = { ran: false }
  try {
    prospects = await runProspectFollowups(now)
  } catch (e) {
    console.error("[cron/notifications] prospects_error", { kind: e instanceof Error ? e.name : "unknown" })
    prospects = { ran: false, reason: "error" }
  }

  // L91 — automatisations avancées (entretien, devis, clients inactifs, remerciement) : même cron,
  // même garde NOTIFICATIONS_ENABLED, droit `automations` relu. Isolée comme les autres passes.
  let advancedAutomations: unknown = { ran: false }
  try {
    advancedAutomations = await runAdvancedAutomations(now, realAutomationDeps())
  } catch (e) {
    console.error("[cron/notifications] automations_error", { kind: e instanceof Error ? e.name : "unknown" })
    advancedAutomations = { ran: false, reason: "error" }
  }

  // Notifications clients AVANT le point du jour (plus lent) : un dépassement de
  // durée de la passe Flow ne retarde jamais les rappels ni les demandes d'avis.
  let result: Awaited<ReturnType<typeof processDueNotifications>> | null = null
  try {
    result = await processDueNotifications(now)
  } catch (e) {
    console.error("[cron/notifications] unexpected_error", { kind: e instanceof Error ? e.name : "unknown" })
  }

  // L92 — domaines personnalisés (vérification, délai de 30 jours, détachement).
  // APRÈS les notifications : un Vercel ou un DNS lent ne retarde jamais les e-mails/SMS.
  // Interrupteur CUSTOM_DOMAINS_ENABLED coupé => aucune requête. Isolée, budget de temps.
  let customDomains: unknown = { ran: false }
  try {
    customDomains = await processCustomDomains()
  } catch (e) {
    console.error("[cron/notifications] custom_domains_error", { kind: e instanceof Error ? e.name : "unknown" })
    customDomains = { ran: false, reason: "error" }
  }
  // L129 — point du jour de Flow (une rédaction par jour et par entreprise, SMS du matin),
  // même garde NOTIFICATIONS_ENABLED, budget de temps borné. Isolée : une erreur ne touche pas les notifications.
  let daily: unknown = { ran: false }
  try {
    daily = await runFlowDailyPass(now)
  } catch (e) {
    console.error("[cron/notifications] flow_error", { kind: e instanceof Error ? e.name : "unknown" })
    daily = { ran: false, reason: "error" }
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

  // L152 — jours creux, juste avant les campagnes : la passe s'arrête à 45 s (route limitée à 60 s). Isolée.
  let gaps: unknown = { ran: false }
  try {
    gaps = await runFlowGapPasses(now, startedAt + 45_000)
  } catch (e) {
    console.error("[cron/notifications] flow_error", { kind: e instanceof Error ? e.name : "unknown" })
    gaps = { ran: false, reason: "error" }
  }

  // L156 — notification du matin « propositions de Flow » (9 h - 12 h, une par jour au plus), après les jours
  // creux pour compter leurs propositions. Même garde NOTIFICATIONS_ENABLED, budget borné, isolée.
  let morning: unknown = { ran: false }
  try {
    // Budget propre : des passes longues avant elle ne doivent pas la priver de son créneau.
    morning = await runMorningPush(now, Date.now() + 15_000)
  } catch (e) {
    console.error("[cron/notifications] flow_error", { kind: e instanceof Error ? e.name : "unknown" })
    morning = { ran: false, reason: "error" }
  }

  // L90 — passe des campagnes EN DERNIER : longue, elle ne doit pas faire couper le point
  // du jour. Fail-closed : CAMPAIGNS_ENABLED ≠ "true" ou migration absente => ran:false.
  // Isolée : son échec n'annule pas le résultat des notifications.
  let campaigns: Awaited<ReturnType<typeof processDueCampaigns>> | { ran: false; reason: "error" } = { ran: false, reason: "error" }
  try {
    campaigns = await processDueCampaigns(now, routeStartMs)
  } catch (e) {
    console.error("[cron/notifications] campaigns_error", { kind: e instanceof Error ? e.name : "unknown" })
    campaigns = { ran: false, reason: "error" }
  }

  if (!result) return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 })
  return NextResponse.json({ ok: true, ...result, campaigns, flow, automations, advancedAutomations, prospects, customDomains, daily, coach, gaps, morning })
}
