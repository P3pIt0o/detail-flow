import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { SitePricesEditor } from "@/components/admin/site-prices-editor"
import { requireCompanyMember } from "@/lib/admin"
import { resolvePublicLink } from "@/lib/admin/public-link"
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
      <p className="mt-1 text-sm text-muted-foreground">Chaque prix enregistré s&apos;affiche aussitôt partout sur votre site.</p>
      {/* Cleanyzer a une réservation en ligne qui calcule à part : le detailer doit le savoir. */}
      {tenant.customSiteKey?.trim() === "cleanyzer" && (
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
      <SitePricesEditor lines={lines} prices={prices} />
    </div>
  )
}
