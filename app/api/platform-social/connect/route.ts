import { NextResponse } from "next/server"
import { requireSuperAdmin } from "@/lib/admin"
import { callbackUrl, getMetaConfig, STATE_TTL_MS } from "@/lib/flow/social/config"
import { randomNonce } from "@/lib/flow/social/crypto"
import { createProviderClient } from "@/lib/flow/social/meta-client"
import { createOAuthState } from "@/lib/flow/social/signing"
import { isSlot } from "@/lib/platform-social/model"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** L182 — départ de la connexion d'un compte de la plateforme (super-admin). Adresse de retour Meta inchangée. */
export async function GET(request: Request) {
  const admin = await requireSuperAdmin()
  const cfg = getMetaConfig()
  const slot = new URL(request.url).searchParams.get("slot")
  if (!cfg || !isSlot(slot)) return NextResponse.redirect(new URL("/super-admin/reseaux?erreur=unavailable", request.url))

  const nonce = randomNonce()
  const state = createOAuthState({ companyId: 0, userId: admin.id, nonce, now: new Date(), platform: slot })
  const client = createProviderClient({ appId: cfg.appId, appSecret: cfg.appSecret, loginConfigId: cfg.loginConfigId })
  const res = NextResponse.redirect(client.authorizeUrl({ redirectUri: callbackUrl(cfg.siteUrl), state }))
  res.cookies.set("platform_social_oauth", nonce, {
    httpOnly: true,
    secure: cfg.siteUrl.startsWith("https://"),
    sameSite: "lax",
    path: "/api/flow/instagram",
    maxAge: Math.floor(STATE_TTL_MS / 1000),
  })
  res.headers.set("Cache-Control", "no-store")
  return res
}
