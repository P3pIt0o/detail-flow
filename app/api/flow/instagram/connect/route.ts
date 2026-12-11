import { NextResponse } from "next/server"
import { requireCompanyMember } from "@/lib/admin"
import { callbackUrl, getMetaConfig, OAUTH_COOKIE, STATE_TTL_MS } from "@/lib/flow/social/config"
import { randomNonce } from "@/lib/flow/social/crypto"
import { createProviderClient } from "@/lib/flow/social/meta-client"
import { cleanTenantParam, createOAuthState } from "@/lib/flow/social/signing"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L127 — départ de la connexion Instagram (OWNER/ADMIN). `state` signé (entreprise, utilisateur,
 * nonce, expiration) + cookie anti-CSRF httpOnly portant le même nonce.
 */
export async function GET(request: Request) {
  const ctx = await requireCompanyMember(["OWNER", "ADMIN"])
  const cfg = getMetaConfig()
  if (!cfg) return NextResponse.redirect(new URL("/admin/flow/instagram?erreur=unavailable", request.url))

  const nonce = randomNonce()
  // `?tenant=` (assistance super-admin, plusieurs entreprises) : porté par le `state` signé pour le retour.
  const tenant = cleanTenantParam(new URL(request.url).searchParams.get("tenant"))
  const state = createOAuthState({ companyId: ctx.tenant.id, userId: ctx.user.id, nonce, now: new Date(), tenant })
  // L133 : avec META_LOGIN_CONFIG_ID, dialogue Facebook Login for Business (sinon connexion Instagram de L127).
  const client = createProviderClient({ appId: cfg.appId, appSecret: cfg.appSecret, loginConfigId: cfg.loginConfigId })
  const res = NextResponse.redirect(client.authorizeUrl({ redirectUri: callbackUrl(cfg.siteUrl), state }))
  res.cookies.set(OAUTH_COOKIE, nonce, {
    httpOnly: true,
    secure: cfg.siteUrl.startsWith("https://"),
    sameSite: "lax",
    path: "/api/flow/instagram",
    maxAge: Math.floor(STATE_TTL_MS / 1000),
  })
  res.headers.set("Cache-Control", "no-store")
  return res
}
