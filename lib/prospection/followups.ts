import "server-only"

/**
 * L121 — relance e-mail unique après un devis sans réponse, envoyée par le
 * cron existant /api/cron/notifications (garde NOTIFICATIONS_ENABLED).
 *
 * Pour chaque relance due :
 * 1. prise atomique (→ « sending ») : une seule passe l'envoie ;
 * 2. revérifications au moment d'envoyer : étape « Devis envoyé » et relance
 *    activée (dans la prise), droit `pro_prospecting` toujours actif, adresse
 *    non désinscrite, aucune relance à cette adresse depuis 30 jours ;
 * 3. envoi entre 9 h et 19 h (heure de l'entreprise), sinon la relance attend ;
 * 4. résultat incertain (erreur, coupure) : « failed », JAMAIS renvoyée.
 * Chaque entreprise est isolée ; logs : identifiants et codes seulement.
 */
import { sendEmail } from "@/lib/email/send"
import { canUseFeature } from "@/lib/licensing/enforce"
import { notificationsRuntimeEnabled } from "@/lib/notifications/runtime"
import { withinSendHours } from "@/lib/flow/automation/rules"
import { buildFollowupEmail } from "./rules"
import { buildProspectUnsubscribeUrl, normalizeProspectEmail } from "./unsubscribe"
import {
  claimFollowup,
  finishFollowup,
  getFollowupSender,
  hasRecentProspectFollowup,
  isProspectOptedOut,
  listDueFollowups,
  prospectionSchemaReady,
  releaseStaleProspectSending,
} from "./store"

export type ProspectRunResult = { ran: boolean; reason?: string; sent?: number; skipped?: number }

/** Relances traitées au plus par passage du cron. */
const BATCH = 50

export async function runProspectFollowups(now: Date): Promise<ProspectRunResult> {
  if (!notificationsRuntimeEnabled()) return { ran: false, reason: "disabled" }
  if (!(await prospectionSchemaReady())) return { ran: false, reason: "migration_pending" }
  await releaseStaleProspectSending().catch(() => console.error("[prospection] release_stale_error"))
  let sent = 0
  let skipped = 0
  for (const due of await listDueFollowups(now, BATCH)) {
    if (!withinSendHours(now, due.timezone)) continue
    try {
      const r = await deliverFollowup(due.companyId, due.id, now)
      if (r === "sent") sent++
      else skipped++
    } catch (e) {
      void e
      console.error("[prospection] followup_error", { companyId: due.companyId, id: due.id })
      await finishFollowup(due.companyId, due.id, "failed", "send_failed").catch(() => {})
    }
  }
  return { ran: true, sent, skipped }
}

export async function deliverFollowup(companyId: number, id: number, now: Date): Promise<"sent" | "failed" | "cancelled" | "not_claimed"> {
  const row = await claimFollowup(companyId, id, now)
  if (!row) return "not_claimed"
  const email = normalizeProspectEmail(row.email)
  if (!(await canUseFeature(companyId, "pro_prospecting"))) {
    await finishFollowup(companyId, id, "cancelled", "no_right")
    return "cancelled"
  }
  if (!email || (await isProspectOptedOut(companyId, email))) {
    await finishFollowup(companyId, id, "cancelled", "opted_out")
    return "cancelled"
  }
  if (await hasRecentProspectFollowup(companyId, email, now, id)) {
    await finishFollowup(companyId, id, "cancelled", "recent_followup")
    return "cancelled"
  }
  const sender = await getFollowupSender(companyId)
  if (!sender?.replyTo) {
    await finishFollowup(companyId, id, "failed", "no_sender")
    return "failed"
  }
  const unsubscribeUrl = buildProspectUnsubscribeUrl(companyId, email)
  if (!unsubscribeUrl || !row.followupMessage?.trim()) {
    await finishFollowup(companyId, id, "failed", "unsubscribe_unavailable")
    return "failed"
  }
  const mail = buildFollowupEmail({
    message: row.followupMessage,
    companyName: sender.name,
    companyAddress: sender.address,
    replyTo: sender.replyTo,
    unsubscribeUrl,
  })
  const r = await sendEmail({ to: email, subject: mail.subject, html: mail.html, fromName: sender.name, replyTo: sender.replyTo })
  if (!r.ok) {
    await finishFollowup(companyId, id, "failed", "send_failed")
    return "failed"
  }
  await finishFollowup(companyId, id, "sent", null)
  return "sent"
}
