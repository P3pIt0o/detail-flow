import { NextResponse } from "next/server"
import { rejectUnauthorizedCron } from "@/lib/cron/auth"
import { runFlowAgent } from "@/lib/flow/agent/run"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/** L137 — plan de la semaine, prospection autorisée, publication et bilan. Garde CRON_SECRET fail-closed. */
export async function GET(request: Request) {
  const denied = rejectUnauthorizedCron(request)
  if (denied) return denied
  try {
    return NextResponse.json({ ok: true, ...(await runFlowAgent(new Date())) })
  } catch (e) {
    console.error("[cron/flow-agent] unexpected_error", { kind: e instanceof Error ? e.name : "unknown" })
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 })
  }
}
