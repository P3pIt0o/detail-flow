import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { SitePricesEditor } from "@/components/admin/site-prices-editor"
import { requireCompanyMember } from "@/lib/admin"
import { resolvePublicLink } from "@/lib/admin/public-link"
import { shownNote } from "@/lib/custom-sites/prices"
import { getSitePrices, priceLinesFor } from "@/lib/custom-sites/prices.server"

export const metadata: Metadata = { title: "Prix de mon site" }

export default async function SitePricesPage() {
  const { tenant } = await requireCompanyMember(["OWNER", "ADMIN"])
  const lines = priceLinesFor(tenant.customSiteKey)
  if (!lines) notFound()
  const prices = await getSitePrices(tenant.customSiteKey!.trim(), tenant.id)
  const link = resolvePublicLink({
    slug: tenant.slug,
    intent: null,
    customSiteKey: tenant.customSiteKey ?? null,
    status: tenant.status,
    rootDomain: process.env.NEXT_PUBLIC_ROOT_DOMAIN,
  })

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-[22px] font-semibold">Prix de mon site</h1>
      <p className="mt-1 text-sm text-muted-foreground">Chaque prix enregistré s&apos;affiche aussitôt sur les pages de votre site.</p>
      {/* La réservation en ligne calcule à part : le detailer doit le savoir. Spirit ACS n'en a pas. */}
      {tenant.customSiteKey!.trim() !== "spirit-acs" && (
        <p className="mt-2 text-sm">
          La réservation en ligne calcule ses prix à partir de « Mes prestations » et de vos réglages de déplacement : modifiez-les aussi.
        </p>
      )}
      {link && (
        <a
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm font-medium"
        >
          Voir sur mon site
        </a>
      )}
      <SitePricesEditor
        // Fonctions retirées : elles ne passent pas du serveur au navigateur.
        lines={lines.map(({ original: _, ...line }) => line)}
        prices={Object.fromEntries(lines.map((l) => [l.key, { ...prices[l.key], note: shownNote(l, prices) }]))}
      />
    </div>
  )
}
