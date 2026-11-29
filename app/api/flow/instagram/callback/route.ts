import { type NextRequest, NextResponse } from "next/server"
import { requireCompanyMember } from "@/lib/admin"
import { callbackUrl, getMetaConfig, OAUTH_COOKIE } from "@/lib/flow/social/config"
import { encryptSecret } from "@/lib/flow/social/crypto"
import { createProviderClient } from "@/lib/flow/social/meta-client"
import { completeOAuth } from "@/lib/flow/social/oauth"
import { saveAccount } from "@/lib/flow/social/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L127 — retour de la connexion Instagram. L'entreprise vient de requireCompanyMember() ;
 * celle du `state` doit être la même (sinon refus). Le jeton est chiffré avant d'être stocké,
 * jamais renvoyé au navigateur ni journalisé.
 */
export async function GET(request: NextRequest) {
  const ctx = await requireCompanyMember(["OWNER", "ADMIN"])
  const back = (query: string) => {
    const res = NextResponse.redirect(new URL(`/admin/flow/instagram?${query}`, request.url))
    res.cookies.set(OAUTH_COOKIE, "", { httpOnly: true, path: "/api/flow/instagram", maxAge: 0 })
    res.headers.set("Cache-Control", "no-store")
    return res
  }

  const cfg = getMetaConfig()
  if (!cfg) return back("erreur=unavailable")

  const sp = request.nextUrl.searchParams
  const result = await completeOAuth(
    {
      code: sp.get("code"),
      state: sp.get("state"),
      error: sp.get("error"),
      cookieNonce: request.cookies.get(OAUTH_COOKIE)?.value ?? null,
      member: { companyId: ctx.tenant.id, userId: ctx.user.id },
      redirectUri: callbackUrl(cfg.siteUrl),
      now: new Date(),
    },
    {
      client: createProviderClient({ appId: cfg.appId, appSecret: cfg.appSecret }),
      encrypt: (p) => encryptSecret(p),
      saveAccount,
    },
  )
  if (!result.ok) {
    console.warn("[flow-social] connect_refused", { reason: result.reason })
    return back(`erreur=${result.reason}`)
  }
  return back("connecte=1")
}
