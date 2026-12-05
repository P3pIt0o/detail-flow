import type { Metadata } from "next"
import { requireCompanyMember } from "@/lib/admin"
import { canManageSeo, defaultHomeTitle } from "@/lib/seo/settings"
import { buildOwnSiteJsonLdSnippet, getSeoSettings } from "@/lib/seo/settings.server"
import { humanSiteUrl } from "@/lib/admin/public-link"
import { SeoSettingsForm } from "@/components/admin/seo/seo-settings-form"
import { OwnSiteSnippet } from "@/components/admin/seo/own-site-snippet"

export const metadata: Metadata = { title: "Référencement · DetailFlow" }
export const dynamic = "force-dynamic"

export default async function ReferencementPage() {
  const { tenant, role, isSuperAdmin } = await requireCompanyMember()
  const [settings, snippet] = await Promise.all([getSeoSettings(tenant.id), buildOwnSiteJsonLdSnippet(tenant)])
  const isCustomSite = Boolean(tenant.customSiteKey?.trim())
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <h1 className="text-2xl font-bold">Référencement</h1>
      <SeoSettingsForm
        initial={settings}
        defaultTitle={defaultHomeTitle(tenant.name, tenant.city)}
        siteUrl={humanSiteUrl(tenant.slug, process.env.NEXT_PUBLIC_ROOT_DOMAIN)}
        editableTexts={!isCustomSite}
        canManage={canManageSeo(role, isSuperAdmin)}
      />
      <OwnSiteSnippet code={snippet} />
    </div>
  )
}
