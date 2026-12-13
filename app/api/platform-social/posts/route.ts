import { NextResponse } from "next/server"
import { rejectUnauthorizedApi } from "@/lib/platform-social/api-auth"
import { schedulePost } from "@/lib/platform-social/service"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L182 — programmer une publication de la plateforme depuis un agent. Mêmes champs que le formulaire :
 * account, type, mediaPaths, caption, tag, date, time (Europe/Zurich), idempotencyKey (obligatoire).
 */
export async function POST(request: Request) {
  const denied = rejectUnauthorizedApi(request)
  if (denied) return denied
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 })
  }
  const r = await schedulePost(body, "api")
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.httpStatus })
  return NextResponse.json(
    { id: r.id, status: r.status, scheduledAt: r.scheduledAt, duplicate: r.duplicate },
    { status: r.duplicate ? 200 : 201 },
  )
}
