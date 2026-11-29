import { type NextRequest, NextResponse } from "next/server"
import { requireCompanyMember } from "@/lib/admin"
import { callbackUrl, getMetaConfig, OAUTH_COOKIE } from "@/lib/flow/social/config"
import { encryptSecret } from "@/lib/flow/social/crypto"
import { createProviderClient } from "@/lib/flow/social/meta-client"
import { completeOAuth } from "@/lib/flow/social/oauth"
import { cleanTenantParam, verifyOAuthState } from "@/lib/flow/social/signing"
import { saveAccount } from "@/lib/flow/social/store"
import { withTenant } from "@/lib/tenant-link"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * L127 — retour de la connexion Instagram. L'entreprise vient de requireCompanyMember() ;
 * celle du `state` doit être la même (sinon refus). Le jeton est chiffré avant d'être stocké,
 * jamais renvoyé au navigateur ni journalisé.
 */
export async function GET(request: NextRequest) {
  // L'adresse de retour enregistrée chez Meta est fixe (sans `?tenant=`) : l'entreprise choisie au départ
  // est rendue par le `state` signé. On relance ce même retour avec `?tenant=` pour que la garde
  // résolve CETTE entreprise ; elle revérifie ensuite l'appartenance, et l'entreprise du `state` reste comparée.
  const sp = request.nextUrl.searchParams
  const stateTenant = verifyOAuthState(sp.get("state"), new Date())?.tenant ?? null
  if (stateTenant && !sp.get("tenant")) {
    const again = new URL(request.url)
    again.searchParams.set("tenant", stateTenant)
    const res = NextResponse.redirect(again)
    res.headers.set("Cache-Control", "no-store")
    return res
  }

  const ctx = await requireCompanyMember(["OWNER", "ADMIN"])
  const tenant = cleanTenantParam(sp.get("tenant"))
  const back = (query: string) => {
    const res = NextResponse.redirect(new URL(withTenant(`/admin/flow/instagram?${query}`, tenant), request.url))
    res.cookies.set(OAUTH_COOKIE, "", { httpOnly: true, path: "/api/flow/instagram", maxAge: 0 })
    res.headers.set("Cache-Control", "no-store")
    return res
  }

  const cfg = getMetaConfig()
  if (!cfg) return back("erreur=unavailable")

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
