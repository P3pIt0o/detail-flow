import Link from "next/link"
import { ChevronRight } from "lucide-react"
import { withTenant } from "@/lib/tenant-link"
import { credibilityLine, findType, pricingTips, searchTypes, slugOf, type FlowGuide, type GuideType } from "@/lib/flow/guide"

const section = "flex flex-col gap-2 border-t border-border pt-4"
const h2 = "text-base font-semibold text-foreground"

function List({ items }: { items: string[] }) {
  return (
    <ul className="list-disc pl-5 text-muted-foreground">
      {items.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  )
}

function Fiche({ t, guide, tenant }: { t: GuideType; guide: FlowGuide; tenant: string | null }) {
  const x = guide.texts
  const price = pricingTips(t)
  const tips = t.conseils.filter((c) => !price.includes(c))
  return (
    <>
      <Link href={withTenant("/admin/flow/guide", tenant)} className="flex min-h-11 items-center text-sm font-semibold text-primary">
        {x.back}
      </Link>
      <h1 className="text-2xl font-bold tracking-tight text-foreground">{t.type}</h1>
      {t.outils.length > 0 ? (
        <section className={section}>
          <h2 className={h2}>{x.tools}</h2>
          <List items={t.outils} />
        </section>
      ) : null}
      {t.produits.length > 0 ? (
        <section className={section}>
          <h2 className={h2}>{x.products}</h2>
          <p className="text-sm text-muted-foreground">{guide.data.formulation}</p>
          <List items={t.produits} />
        </section>
      ) : null}
      {tips.length > 0 ? (
        <section className={section}>
          <h2 className={h2}>{x.tips}</h2>
          <List items={tips} />
        </section>
      ) : null}
      {price.length > 0 ? (
        <section className={section}>
          <h2 className={h2}>{x.pricing}</h2>
          <List items={price} />
        </section>
      ) : null}
      <p className="text-sm text-muted-foreground">{x.manufacturer}</p>
    </>
  )
}

/** L143 — « Le guide du detailer » : liste + recherche (GET, sans JS) ou une fiche (`?type=`). Aucune donnée de tenant. */
export function GuideView({ guide, q, type, tenant }: { guide: FlowGuide | null; q: string; type: string; tenant: string | null }) {
  if (!guide) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Le guide du detailer</h1>
        <p className="text-base text-muted-foreground">Le guide arrive bientôt.</p>
      </div>
    )
  }
  const x = guide.texts
  const fiche = findType(guide.data, type)
  const found = searchTypes(guide.data, q)
  const credibility = credibilityLine(guide.data.messages_analyses)
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
      {fiche ? (
        <Fiche t={fiche} guide={guide} tenant={tenant} />
      ) : (
        <>
          <header>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{x.title}</h1>
            {credibility ? <p className="mt-1 text-sm text-muted-foreground">{credibility}</p> : null}
            <p className="mt-1 text-sm text-muted-foreground">{x.intro}</p>
          </header>
          <form method="get" className="flex gap-2" role="search">
            {tenant ? <input type="hidden" name="tenant" value={tenant} /> : null}
            <input
              type="search"
              name="q"
              defaultValue={q}
              aria-label={x.searchLabel}
              placeholder={x.searchLabel}
              className="min-h-11 flex-1 rounded-xl border border-border bg-card px-3 text-base text-foreground"
            />
            <button type="submit" className="min-h-11 rounded-xl bg-primary px-4 font-semibold text-primary-foreground">
              {x.searchButton}
            </button>
          </form>
          {found.length === 0 ? (
            <p className="text-base text-muted-foreground">{x.noResult}</p>
          ) : (
            <ul className="flex flex-col">
              {found.map((t) => (
                <li key={t.type} className="border-b border-border first:border-t">
                  <Link
                    href={withTenant(`/admin/flow/guide?type=${slugOf(t.type)}`, tenant)}
                    className="flex min-h-14 items-center justify-between gap-3 text-base text-foreground"
                  >
                    {t.type}
                    <ChevronRight className="size-4 text-primary" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
