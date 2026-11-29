import type { Metadata } from "next"
import Link from "next/link"
import { requireCompanyMember } from "@/lib/admin"
import { isSocialPublishingConfigured } from "@/lib/flow/social/config"
import { COMING_SOON } from "@/lib/flow/social/messages"
import { getFlowSocialPack } from "@/lib/flow/social/pack"
import { getAccount } from "@/lib/flow/social/store"
import { withTenant } from "@/lib/tenant-link"

export const metadata: Metadata = { title: "Flow" }
export const dynamic = "force-dynamic"

/**
 * L127 — page Flow minimale (L125 non fusionné : à la fusion, garder la page de L125 et y
 * ajouter la carte Instagram). La publication est réservée à OWNER/ADMIN.
 */
export default async function FlowPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const ctx = await requireCompanyMember()
  const { tenant } = await searchParams
  const pack = getFlowSocialPack()
  const configured = isSocialPublishingConfigured()
  const canPublish = ctx.isSuperAdmin || ctx.role === "OWNER" || ctx.role === "ADMIN"
  const account = configured && canPublish ? await getAccount(ctx.tenant.id) : null

  const status = !configured
    ? COMING_SOON
    : account
      ? `Connecté : @${account.username}`
      : "Pas encore connecté."

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-bold text-foreground">Flow</h1>
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        <b className="text-foreground">Instagram</b>
        <p className="text-sm text-muted-foreground">{pack.menuHint}</p>
        {canPublish ? (
          <>
            <p className="text-sm text-muted-foreground">{status}</p>
            <Link
              href={withTenant("/admin/flow/instagram", tenant ?? null)}
              className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground"
            >
              {account ? "Ouvrir" : "Commencer"}
            </Link>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Réservé au responsable de l&apos;entreprise.</p>
        )}
      </div>
    </div>
  )
}
