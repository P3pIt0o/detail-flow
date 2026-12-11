import type React from "react"
import type { Metadata } from "next"
import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { getCurrentTenant } from "@/lib/tenant"
import { readBookingLinkSettings } from "@/lib/booking-link/settings"
import { BookingLinkFrameSync } from "@/components/booking-link/booking-link-frame-sync"
import { SiteTracker } from "@/components/site/site-tracker"
import { bookingLinkMetadata } from "@/lib/booking-link/view"
import { bookingLinkUrl } from "@/lib/tenant-shared"

/**
 * L108 — Lien de réservation `/r/<slug>` : tunnel fermé, sans le chrome du site
 * (hors du groupe `(site)` : ni menu, ni pied de page, ni liens annexes).
 *
 * Tenant : posé par le middleware (`x-tenant-slug`). Sur le domaine d'un detailer,
 * c'est l'hôte qui fait foi : un autre slug dans le chemin répond 404.
 */
// Partage (WhatsApp, Instagram…) au nom du detailer : rien d'hérité de la vitrine DetailFlow.
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const tenant = (await headers()).get("x-tenant-slug")?.trim() === slug ? await getCurrentTenant() : null
  if (!tenant || tenant.slug !== slug) return { robots: { index: false, follow: false } }
  return bookingLinkMetadata({
    slug,
    name: tenant.name,
    city: tenant.city,
    hasLogo: Boolean(tenant.logoUrl),
    settings: readBookingLinkSettings(tenant.siteContent, tenant.id),
    url: bookingLinkUrl(slug, process.env.NEXT_PUBLIC_ROOT_DOMAIN),
  })
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/

export default async function BookingLinkLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  if ((await headers()).get("x-tenant-slug")?.trim() !== slug) notFound()
  const tenant = await getCurrentTenant()
  if (!tenant || tenant.slug !== slug) notFound()

  const settings = readBookingLinkSettings(tenant.siteContent, tenant.id)
  const accent = settings.primaryColor ?? (tenant.brandPrimary && HEX_RE.test(tenant.brandPrimary) ? tenant.brandPrimary : null)
  const style = accent ? ({ "--primary": accent, "--ring": accent } as React.CSSProperties) : undefined

  return (
    // Widget (`df-embed` posée dans l'iframe) : pas de hauteur d'écran, la hauteur publiée peut redescendre.
    <div style={style} className="min-h-dvh [html.df-embed_&]:min-h-0 bg-background text-foreground">
      <BookingLinkFrameSync />
      <SiteTracker tenant={tenant.slug} />
      <main id="contenu">{children}</main>
    </div>
  )
}
