import type { Metadata } from "next"
import { cookies } from "next/headers"
import { requireCompanyMember } from "@/lib/admin"
import { getMetaConfig, PICK_COOKIE } from "@/lib/flow/social/config"
import { openPickFor } from "@/lib/flow/social/pick"
import { AccountPicker } from "@/components/flow/social/account-picker"
import { canRetry, connectErrorMessage, failureMessage, needsReconnect, type PostStatus } from "@/lib/flow/social/messages"
import { getFlowSocialPack } from "@/lib/flow/social/pack"
import { slotLabel } from "@/lib/flow/social/schedule"
import { cleanTenantParam } from "@/lib/flow/social/signing"
import { getAccount, listPosts } from "@/lib/flow/social/store"
import { withTenant } from "@/lib/tenant-link"
import { ConnectCard } from "@/components/flow/social/connect-card"
import { SocialDashboard, type DashboardPost } from "@/components/flow/social/social-dashboard"

export const metadata: Metadata = { title: "Instagram" }
/** Le retry du suivi publie tout de suite (durée bornée côté publication) : marge de durée serveur. */
export const maxDuration = 60

/** Départ de la connexion : adresse absolue (cookie sur le domaine du retour) + `?tenant=` conservé. */
function connectHref(siteUrl: string, tenant: string | null): string {
  const t = cleanTenantParam(tenant)
  return `${siteUrl}/api/flow/instagram/connect${t ? `?tenant=${encodeURIComponent(t)}` : ""}`
}
export const dynamic = "force-dynamic"

/** L127 — connexion, suivi des publications et réglage. OWNER/ADMIN (contrôle serveur). */
export default async function FlowInstagramPage({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string; erreur?: string; connecte?: string; choisir?: string }>
}) {
  const ctx = await requireCompanyMember(["OWNER", "ADMIN"])
  const companyId = ctx.tenant.id
  const { tenant, erreur, connecte, choisir } = await searchParams
  const cfg = getMetaConfig()
  const pack = getFlowSocialPack()

  // L133 — plusieurs comptes reliés : choix en attente (cookie chiffré lié à CE membre : entreprise + utilisateur).
  let pickError: string | null = null
  if (cfg && choisir) {
    const jar = await cookies()
    const pending = openPickFor(jar.get(PICK_COOKIE)?.value, { companyId, userId: ctx.user.id }, new Date())
    if (pending) {
      return (
        <AccountPicker
          accounts={pending.accounts.map((a) => ({ id: a.id, username: a.username }))}
          doneHref={withTenant("/admin/flow/instagram?connecte=1", tenant ?? null)}
          cancelHref={withTenant("/admin/flow/instagram", tenant ?? null)}
        />
      )
    }
    pickError = "pick"
  }

  const account = cfg ? await getAccount(companyId) : null

  if (!cfg || !account) {
    return (
      <ConnectCard
        pack={pack}
        configured={Boolean(cfg)}
        connectHref={cfg ? connectHref(cfg.siteUrl, tenant ?? null) : "#"}
        error={pickError ?? (typeof erreur === "string" ? erreur : null)}
      />
    )
  }

  const now = new Date()
  const tz = ctx.tenant.timezone
  const rows = await listPosts(companyId, 10)
  const posts: DashboardPost[] = rows.map((r) => {
    const status = r.status as PostStatus
    const date = status === "published" && r.publishedAt ? r.publishedAt : r.scheduledAt
    const when =
      status === "scheduled" && date.getTime() > now.getTime()
        ? slotLabel(date, now, tz)
        : new Intl.DateTimeFormat("fr-FR", { timeZone: tz, day: "numeric", month: "short" }).format(date)
    const title = (r.caption.split("\n")[0] ?? "").slice(0, 70)
    return {
      id: r.id,
      status,
      when,
      title,
      errorMessage: status === "failed" ? failureMessage(r.lastErrorCode) : null,
      canRetry: canRetry(status, r.lastErrorCode),
      needsReconnect: needsReconnect(status, r.lastErrorCode),
    }
  })

  // L133 — compte déjà relié (ex. reconnexion après passage à la connexion unifiée) : un échec de
  // reconnexion ou un choix expiré reste visible au-dessus du suivi (sinon le pro croirait que c'est fait).
  const connectError = connectErrorMessage(pickError ?? (typeof erreur === "string" ? erreur : null))
  return (
    <>
      {connectError && (
        <div className="mx-auto mb-4 w-full max-w-2xl">
          <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {connectError}
          </p>
        </div>
      )}
      <SocialDashboard
      username={account.username}
      autoPublish={account.autoPublish}
      posts={posts}
      newHref={withTenant("/admin/flow/instagram/nouvelle", tenant ?? null)}
      reconnectHref={connectHref(cfg.siteUrl, tenant ?? null)}
      notice={connecte ? "Instagram est connecté." : null}
      />
    </>
  )
}
