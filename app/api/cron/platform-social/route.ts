import { NextResponse } from "next/server"
import { rejectUnauthorizedCron } from "@/lib/cron/auth"
import { isSocialPublishingConfigured } from "@/lib/flow/social/config"
import { runPlatformCron } from "@/lib/platform-social/service"

export const dynamic = "force-dynamic"
export const maxDuration = 300

/** L182 — file de publication de la plateforme, toutes les 30 min (mêmes réveils de base que Flow). */
export async function GET(request: Request) {
  const denied = rejectUnauthorizedCron(request)
  if (denied) return denied
  if (!isSocialPublishingConfigured()) return NextResponse.json({ ok: true, skipped: "not_configured" })
  try {
    return NextResponse.json({ ok: true, ...(await runPlatformCron(new Date())) })
  } catch (e) {
    console.error("[cron/platform-social] unexpected_error", { kind: e instanceof Error ? e.name : "unknown" })
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 })
  }
}
