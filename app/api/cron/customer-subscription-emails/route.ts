import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { drainCustomerSubscriptionOutbox } from "@/lib/customer-subscriptions/notifications"
import { sendEmail } from "@/lib/email/send"
import { rejectUnauthorizedCron } from "@/lib/cron/auth"
import { runScheduledNewsletter } from "@/lib/newsletter/campaign"
import { runScheduledRelances } from "@/lib/relances/run"

export const dynamic = "force-dynamic"
// L109 : l'outbox puis un passage de nouveautés (600 ms entre deux envois)
// peuvent dépasser la durée par défaut de la fonction.
export const maxDuration = 60

/**
 * Worker dédié à l'outbox emails des abonnements clients (voir vercel.json).
 * Filet horaire : l'envoi normal est immédiat après la mise en file (email-drain-now.ts).
 * Ne traite QUE l'outbox : aucun rappel Booking, SMS, nettoyage ou appel Stripe.
 * Le claim/idempotence de l'outbox reste la seule source de vérité.
 * Sécurité : `Authorization: Bearer <CRON_SECRET>` exigé ; fail-closed (503)
 * si CRON_SECRET n'est pas configuré (lib/cron/auth.ts).
 *
 * L109 : le même passage appelle ensuite les nouveautés DetailFlow (aucun cron
 * ajouté, L81). Chaque mardi 10 h–18 h (Paris), plus le premier envoi et son ticket
 * 2/2 (10 h–21 h) ; hors de ces heures, elles ne touchent pas
 * la base. Leur résultat ou leur échec ne change ni l'outbox ni la réponse.
 */
export async function GET(request: Request) {
  const denied = rejectUnauthorizedCron(request)
  if (denied) return denied

  let response: NextResponse
  try {
    const result = await drainCustomerSubscriptionOutbox(
      db,
      (args) => sendEmail(args as never),
      new Date(),
      { limit: 100 },
    )
    response = NextResponse.json({ ok: true, sent: result.sent, failed: result.failed, skipped: result.skipped })
  } catch (error) {
    console.error("[customer-subscriptions] email outbox drain failed", { code: (error as { code?: string })?.code ?? "unknown" })
    response = NextResponse.json({ ok: false }, { status: 500 })
  }
  try {
    await runScheduledNewsletter(new Date())
  } catch {
    // runScheduledNewsletter ne lève pas ; filet de sécurité supplémentaire.
  }
  // L168 : APRÈS les nouveautés, pour voir les tickets partis à l'instant.
  try {
    await runScheduledRelances(new Date())
  } catch {
    // runScheduledRelances ne lève pas ; filet de sécurité supplémentaire.
  }
  return response
}
