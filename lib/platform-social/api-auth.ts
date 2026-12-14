import "server-only"
import { timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"

/** L182 — accès des agents : `Authorization: Bearer PLATFORM_SOCIAL_API_SECRET`. Fermé par défaut. */
export function rejectUnauthorizedApi(request: Request): NextResponse | null {
  const secret = process.env.PLATFORM_SOCIAL_API_SECRET?.trim() ?? ""
  if (secret.length < 32) {
    return NextResponse.json({ error: "Accès par secret non configuré." }, { status: 503 })
  }
  const expected = Buffer.from(`Bearer ${secret}`)
  const received = Buffer.from(request.headers.get("authorization") ?? "")
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 })
  }
  return null
}
