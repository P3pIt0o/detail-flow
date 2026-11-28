import { NextResponse } from "next/server"
import { handleResendEvent, verifyResendSignature } from "@/lib/newsletter/webhook"
import { newsletterStore } from "@/lib/newsletter/store"

export const dynamic = "force-dynamic"

const MAX_BODY_BYTES = 256 * 1024

/**
 * L109 — Webhook Resend (rebonds, plaintes, ouvertures).
 * Fail-closed : 503 sans RESEND_WEBHOOK_SECRET, 401 si la signature est invalide.
 * Aucun effet avant vérification ; événement rejoué sans effet.
 */
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET
  if (!secret) return NextResponse.json({ ok: false }, { status: 503 })

  // Taille annoncée contrôlée AVANT de lire le corps, puis taille réelle (en-tête absent ou faux).
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return NextResponse.json({ ok: false }, { status: 413 })
  const body = await request.text()
  if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) return NextResponse.json({ ok: false }, { status: 413 })
  const id = request.headers.get("svix-id")
  const valid = verifyResendSignature({
    secret,
    id,
    timestamp: request.headers.get("svix-timestamp"),
    signature: request.headers.get("svix-signature"),
    body,
  })
  if (!valid || !id) return NextResponse.json({ ok: false }, { status: 401 })

  let event: unknown
  try {
    event = JSON.parse(body)
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 })
  }
  try {
    const outcome = await handleResendEvent(id, (event ?? {}) as Parameters<typeof handleResendEvent>[1], newsletterStore)
    return NextResponse.json({ ok: true, outcome })
  } catch {
    console.error("[newsletter] webhook Resend en échec")
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}
