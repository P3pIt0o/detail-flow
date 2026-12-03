import type { Metadata, Viewport } from "next"
import { BRAND_ASSETS } from "@/lib/brand"
import { MARKETING_MAINTENANCE_ENABLED } from "@/lib/marketing/maintenance"
import { OFFRE_UNIQUE } from "@/lib/pricing/offer-mode"
import { getCommercialPlansAt } from "@/lib/pricing/plans"
import { SiteNav } from "@/components/marketing/v4/site-nav"
import { SiteFooter } from "@/components/marketing/v4/site-footer"

// `title.absolute` évite le gabarit "%s | DetailFlow" du root layout : la marque
// n'apparaît donc qu'UNE fois dans le <title> de la home marketing.
const baseDescription =
  "Site internet, réservation en ligne, planning, clients et véhicules, acomptes, facturation : DetailFlow réunit la gestion de votre centre de detailing dans une seule plateforme."
const marketingDescription = OFFRE_UNIQUE ? `${baseDescription} Gratuit pour commencer.` : baseDescription

// L138 : prix et minuteur calculés à chaque visite (aucune page en cache à l'ancien prix après la bascule).
export const dynamic = "force-dynamic"

export function generateMetadata(): Metadata {
  // L112 : prix lu dans la source unique (aucun montant en dur).
  const price = getCommercialPlansAt(new Date(), true)[1].price
  const marketingTitle = OFFRE_UNIQUE
    ? `DetailFlow — Logiciel pour detailing automobile, ${price}/mois tout compris`
    : "DetailFlow — Logiciel de gestion et de réservation pour le detailing automobile"
  return {
    title: { absolute: marketingTitle },
    description: marketingDescription,
    keywords: [
      "logiciel detailing automobile",
      "logiciel detailing",
      "logiciel réservation detailing",
      "logiciel gestion detailing",
      "prise de rendez-vous detailing",
      "site internet detailing",
      "logiciel centre esthétique automobile",
      "logiciel lavage automobile",
      "logiciel gestion centre detailing",
    ],
    alternates: { canonical: "/" },
    openGraph: {
      type: "website",
      url: "/",
      siteName: "DetailFlow",
      locale: "fr_FR",
      title: marketingTitle,
      description: marketingDescription,
      images: [{ url: BRAND_ASSETS.og, width: 1200, height: 630, alt: "DetailFlow — logiciel de gestion pour detailing automobile" }],
    },
    twitter: {
      card: "summary_large_image",
      title: marketingTitle,
      description: marketingDescription,
      images: [BRAND_ASSETS.og],
    },
  }
}

export function generateViewport(): Viewport {
  return MARKETING_MAINTENANCE_ENABLED ? {} : { themeColor: "#fbfcfe", colorScheme: "light" }
}

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  // MODE MAINTENANCE : on retire l'en-tête/pied de page marketing (dont la
  // navigation par ancres qui n'existent plus sur l'écran de maintenance).
  // L'écran de maintenance fournit sa propre mise en page complète.
  if (MARKETING_MAINTENANCE_ENABLED) {
    return <div className="min-h-screen bg-background text-foreground">{children}</div>
  }

  // `.df-mkt` : thème clair SCOPÉ à la vitrine (voir globals.css). Aucun tenant
  // ni espace admin ne porte cette classe.
  return (
    <div className="df-mkt min-h-screen bg-background font-sans text-foreground antialiased">
      <a
        href="#contenu"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-foreground focus:px-4 focus:py-2 focus:text-sm focus:text-background"
      >
        Aller au contenu
      </a>
      <SiteNav />
      <main id="contenu">{children}</main>
      <SiteFooter />
    </div>
  )
}
