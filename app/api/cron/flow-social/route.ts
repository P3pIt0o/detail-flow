import { NextResponse } from "next/server"
import { rejectUnauthorizedCron } from "@/lib/cron/auth"
import { isSocialPublishingConfigured } from "@/lib/flow/social/config"
import { runSocialCron } from "@/lib/flow/social/service"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * L127 — file de publication de Flow, toutes les 30 min (même rythme que les notifications pour
 * ne réveiller la base qu'une fois). Garde CRON_SECRET fail-closed ; sans clés Meta : aucun effet,
 * aucune requête base.
 */
export async function GET(request: Request) {
  const denied = rejectUnauthorizedCron(request)
  if (denied) return denied
  if (!isSocialPublishingConfigured()) return NextResponse.json({ ok: true, skipped: "not_configured" })
  try {
    const r = await runSocialCron(new Date())
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    console.error("[cron/flow-social] unexpected_error", { kind: e instanceof Error ? e.name : "unknown" })
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 })
  }
}
