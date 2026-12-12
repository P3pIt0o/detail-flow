import type { Metadata } from "next"
import Image from "next/image"
import { ArrowRight } from "lucide-react"
import { Container } from "@/components/marketing/v4/primitives"
import { PARTNERS } from "@/config/partners"
import { BRAND_ASSETS, PLATFORM_BRAND_NAME } from "@/lib/brand"

const TITLE = `Partenaires — ${PLATFORM_BRAND_NAME}`
const DESCRIPTION = `Les marques que nous recommandons aux detailers qui utilisent ${PLATFORM_BRAND_NAME}.`

// openGraph et twitter remplacent en entier ceux du layout : image et nom du site à redire.
export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/partenaires" },
  openGraph: {
    type: "website",
    siteName: PLATFORM_BRAND_NAME,
    title: TITLE,
    description: DESCRIPTION,
    url: "/partenaires",
    locale: "fr_FR",
    images: [BRAND_ASSETS.og],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [BRAND_ASSETS.og] },
}

// Liens volontairement suivis (partenariat éditorial) : ni nofollow ni sponsored.
const EXTERNAL = { target: "_blank", rel: "noopener" } as const

export default function PartenairesPage() {
  return (
    <section className="pb-16 pt-28 md:pb-24 md:pt-32">
      <Container>
        <h1 className="text-balance text-4xl font-semibold tracking-tight md:text-5xl">Nos partenaires</h1>
        <p className="mt-5 max-w-2xl text-pretty text-lg leading-relaxed text-muted-foreground">{DESCRIPTION}</p>
        <div className="mt-12 grid gap-6">
          {PARTNERS.map((p) => (
            <article
              key={p.id}
              className="grid gap-6 rounded-3xl border border-border bg-card p-6 sm:grid-cols-[10rem_1fr] md:p-8"
            >
              <div className="flex size-40 items-center justify-center overflow-hidden rounded-2xl bg-white">
                {/* Le fichier fourni porte des pastilles de couleur en bas : on n'affiche que le haut (carré). */}
                <Image src={p.logo} alt={p.logoAlt} width={541} height={651} className="size-full object-cover object-top" />
              </div>
              <div>
                <h2 className="text-2xl font-semibold">{p.name}</h2>
                <p className="mt-3 text-pretty leading-relaxed text-muted-foreground">{p.text}</p>
                <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
                  <a
                    href={p.href}
                    {...EXTERNAL}
                    className="inline-flex items-center gap-2 rounded-full bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90"
                  >
                    {p.hrefLabel} <ArrowRight className="size-4" aria-hidden="true" />
                  </a>
                  {p.secondaryHref && (
                    <a
                      href={p.secondaryHref}
                      {...EXTERNAL}
                      className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    >
                      {p.secondaryLabel}
                    </a>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      </Container>
    </section>
  )
}
