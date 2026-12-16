import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Gift } from "lucide-react"
import { resolvePublicRequestTenant } from "@/lib/tenant"
import { getCompanyPaymentConfig } from "@/lib/payments/queries"
import { getGiftCardSettings } from "@/lib/gift-cards/queries"
import { tenantCanonical } from "@/lib/seo/tenant-seo.server"
import { GIFT_CUSTOM_MAX_CENTS, GIFT_CUSTOM_MIN_CENTS } from "@/lib/gift-cards/logic"
import { GiftCardPurchaseForm } from "@/components/gift-cards/purchase-form"

// L190 : canonique propre à chaque pro (même adresse que dans le sitemap).
export async function generateMetadata(): Promise<Metadata> {
  return { title: "Offrir une carte cadeau", alternates: { canonical: await tenantCanonical("/cartes-cadeaux") } }
}
export const dynamic = "force-dynamic"

/** L74 — Page publique d'achat. Réglages et droit d'encaisser relus côté serveur. */
export default async function CartesCadeauxPage() {
  const tenant = await resolvePublicRequestTenant()
  if (!tenant) notFound()
  const settings = await getGiftCardSettings(tenant.id)
  if (!settings.enabled) notFound()
  const cfg = await getCompanyPaymentConfig(tenant.id)
  if (!cfg?.canCollect) notFound()

  return (
    <section className="min-h-[70vh] bg-background py-12">
      <div className="mx-auto max-w-2xl px-4">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/15">
            <Gift className="h-7 w-7 text-primary" aria-hidden="true" />
          </div>
          <h1 className="mt-5 text-balance font-serif text-2xl font-bold text-foreground sm:text-3xl">
            Offrir une carte cadeau
          </h1>
          <p className="mt-2 text-pretty text-sm text-muted-foreground">
            Faites plaisir à un proche : une carte cadeau {tenant.name}, valable 12 mois, utilisable sur toutes les prestations.
          </p>
        </div>
        <div className="mt-8">
          <GiftCardPurchaseForm
            fixedAmountsCents={settings.fixedAmountsCents}
            allowCustom={settings.allowCustom}
            minCustomCents={GIFT_CUSTOM_MIN_CENTS}
            maxCustomCents={GIFT_CUSTOM_MAX_CENTS}
          />
        </div>
      </div>
    </section>
  )
}
