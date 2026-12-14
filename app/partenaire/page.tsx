import type { Metadata } from "next"
import Link from "next/link"
import { ShopGrid } from "@/components/admin/shop/shop-grid"
import { PartnerLogin } from "@/components/partner/partner-login"
import { PartnerSignOut } from "@/components/partner/partner-signout"
import { getSupportContacts } from "@/config/site"
import { getPartnerResults, listPartnerOffers, type ClickCells } from "@/lib/shop/partner"
import { requirePartner } from "@/lib/shop/partner-guard"
import { SHOP_CATEGORIES, shopToday } from "@/lib/shop/types"

export const metadata: Metadata = { title: "Espace partenaire", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

/** L172 — vitrine et résultats d'une marque partenaire, en lecture seule. */
export default async function PartnerPage({
  searchParams,
}: {
  searchParams: Promise<{ onglet?: string; error?: string }>
}) {
  const { onglet, error } = await searchParams
  const partner = await requirePartner()
  if (!partner) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-4 py-10">
        <PartnerLogin expired={Boolean(error)} />
      </main>
    )
  }

  const results = onglet === "resultats"
  const mailto = `mailto:${getSupportContacts().email}?subject=${encodeURIComponent(
    `Modification de ma vitrine — ${partner.partnerName}`,
  )}`
  const tab = (active: boolean) =>
    `inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
      active ? "border-primary bg-primary text-primary-foreground" : "border-border text-foreground hover:bg-muted"
    }`

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 pb-10 pt-3 md:px-8">
      <header className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-sm text-muted-foreground">Espace partenaire · {partner.partnerName}</p>
        <PartnerSignOut />
      </header>
      <div>
        <h1 className="text-2xl font-semibold text-foreground">{results ? "Mes résultats" : "Ma vitrine"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {results ? "Les clics des detailers vers votre site." : "Vos articles, tels que les detailers les voient."}
        </p>
      </div>
      <nav aria-label="Sections" className="flex gap-2">
        <Link href="/partenaire" aria-current={results ? undefined : "page"} className={tab(!results)}>
          Ma vitrine
        </Link>
        <Link href="/partenaire?onglet=resultats" aria-current={results ? "page" : undefined} className={tab(results)}>
          Mes résultats
        </Link>
      </nav>

      {results ? <Results partnerId={partner.partnerId} /> : <Showcase partnerId={partner.partnerId} />}

      <a
        href={mailto}
        className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:self-start"
      >
        Demander une modification
      </a>
    </main>
  )
}

async function Showcase({ partnerId }: { partnerId: number }) {
  const offers = await listPartnerOffers(partnerId, shopToday())
  if (offers.length === 0) {
    return <p className="text-base text-muted-foreground">Aucun article pour l&apos;instant. Demandez leur ajout ci-dessous.</p>
  }
  const visible = offers.filter((o) => o.status === "Visible").length
  return (
    <>
      <p className="text-sm text-foreground">
        {visible} {visible > 1 ? "articles visibles" : "article visible"} sur {offers.length}
      </p>
      <ShopGrid
        categories={SHOP_CATEGORIES.filter((c) => offers.some((o) => o.offer.category === c.key)).map((c) => ({
          key: c.key,
          label: c.label,
        }))}
        items={offers.map(({ offer, status }) => ({
          offer,
          status,
          // Lien direct : une visite du partenaire ne compte aucun clic.
          orderHref: offer.url,
          imageSrc: offer.imagePathname ? `/api/partenaire/image?p=${encodeURIComponent(offer.imagePathname)}` : null,
        }))}
      />
    </>
  )
}

function Cells({ values }: { values: ClickCells }) {
  return values.map((v, i) => (
    <td key={i} className="w-16 px-2 py-3 text-right align-top tabular-nums sm:w-32">
      {v === null ? <span className="text-muted-foreground">moins de 3</span> : <span className="font-semibold">{v}</span>}
    </td>
  ))
}

async function Results({ partnerId }: { partnerId: number }) {
  const { total, products, detailers } = await getPartnerResults(partnerId)
  return (
    <>
      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-sm text-muted-foreground">Detailers inscrits qui voient la boutique</p>
        <p className="text-3xl font-bold tabular-nums text-foreground">{detailers ?? "moins de 3"}</p>
      </div>
      <table className="w-full text-sm text-foreground">
        <caption className="sr-only">Clics vers votre site, par article</caption>
        <thead>
          <tr className="text-muted-foreground">
            <th scope="col" className="py-2 pr-2 text-left font-medium">
              Clics par article
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              7 jours
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              30 jours
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              En tout
            </th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-t border-border bg-card">
            <th scope="row" className="py-3 pl-2 pr-2 text-left align-top font-semibold">
              Tous vos articles
            </th>
            <Cells values={total} />
          </tr>
          {products.map((p) => (
            <tr key={p.id} className="border-t border-border">
              <th scope="row" className="py-3 pl-2 pr-2 text-left align-top font-normal">
                {p.name}
              </th>
              <Cells values={p.clicks} />
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm text-muted-foreground">
        « moins de 3 » : moins de 3 entreprises différentes ont cliqué. Vos propres visites ne sont pas comptées.
      </p>
    </>
  )
}
