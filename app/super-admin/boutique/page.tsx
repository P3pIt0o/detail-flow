import type { Metadata } from "next"
import { requireSuperAdmin } from "@/lib/admin"
import {
  getClickStats,
  isMissingShopTable,
  listPartners,
  listProductsAdmin,
  type AdminPartner,
  type AdminProduct,
  type ClickStatRow,
} from "@/lib/shop/store"
import { shopToday } from "@/lib/shop/types"
import { PartnersSection, ProductsSection } from "@/components/super-admin/shop-forms"
import { PartnerAccessSection } from "@/components/super-admin/partner-access"
import { listPartnerAccesses, type PartnerAccessRow } from "@/lib/shop/partner"

export const metadata: Metadata = { title: "Boutique partenaires — Super-admin" }
export const dynamic = "force-dynamic"

/**
 * L111 — catalogue de la boutique (partenaires, produits) et statistiques de
 * clics. Réservé au super-admin (garde du layout ET de la page).
 */
export default async function SuperAdminShopPage() {
  await requireSuperAdmin()

  let partners: AdminPartner[] = []
  let products: AdminProduct[] = []
  let stats: { byPartner: ClickStatRow[]; byProduct: ClickStatRow[] } = { byPartner: [], byProduct: [] }
  let missing = false
  try {
    ;[partners, products, stats] = await Promise.all([listPartners(), listProductsAdmin(), getClickStats()])
  } catch (e) {
    if (!isMissingShopTable(e)) throw e
    missing = true
  }

  // L172 : migration distincte, le reste de la page fonctionne sans elle.
  let accesses: PartnerAccessRow[] | null = null
  if (!missing) {
    try {
      accesses = await listPartnerAccesses()
    } catch (e) {
      if (!isMissingShopTable(e)) throw e
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Boutique partenaires</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          L&apos;écran « Boutique » n&apos;apparaît chez les detailers que s&apos;il existe au moins une offre en ligne.
        </p>
      </div>

      {missing ? (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-foreground">
          Les tables de la boutique n&apos;existent pas encore : appliquez la migration
          <code className="mx-1">scripts/boutique-partenaires-migration.sql</code>.
        </p>
      ) : (
        <>
          <section className="flex flex-col gap-2" aria-labelledby="sa-shop-partners">
            <h2 id="sa-shop-partners" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Partenaires
            </h2>
            <PartnersSection partners={partners} />
          </section>

          {partners.length > 0 ? (
            <section className="flex flex-col gap-2" aria-labelledby="sa-shop-access">
              <h2 id="sa-shop-access" className="text-base font-semibold text-foreground">
                Accès à l&apos;espace partenaire
              </h2>
              {accesses ? (
                <PartnerAccessSection partners={partners} accesses={accesses} />
              ) : (
                <p role="alert" className="text-sm text-muted-foreground">
                  Appliquez la migration <code>scripts/l172-acces-partenaires-migration.sql</code> pour donner des accès.
                </p>
              )}
            </section>
          ) : null}

          <section className="flex flex-col gap-2" aria-labelledby="sa-shop-products">
            <h2 id="sa-shop-products" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Produits
            </h2>
            <ProductsSection partners={partners} products={products} today={shopToday()} />
          </section>

          <StatsTable id="sa-shop-stats-partners" title="Clics par partenaire" first="Partenaire" rows={stats.byPartner} />
          <StatsTable id="sa-shop-stats-products" title="Clics par produit" first="Produit" rows={stats.byProduct} />
        </>
      )}
    </div>
  )
}

function StatsTable({ id, title, first, rows }: { id: string; title: string; first: string; rows: ClickStatRow[] }) {
  return (
    <section className="flex flex-col gap-2" aria-labelledby={id}>
      <h2 id={id} className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
        {title}
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune donnée pour l&apos;instant.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="px-3 py-2 font-medium">{first}</th>
                <th className="px-3 py-2 font-medium">30 jours</th>
                <th className="px-3 py-2 font-medium">Entreprises (30 j)</th>
                <th className="px-3 py-2 font-medium">Total</th>
                <th className="px-3 py-2 font-medium">Entreprises (total)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-3 py-2 font-medium text-foreground">{r.name}</td>
                  <td className="px-3 py-2">{r.clicks30}</td>
                  <td className="px-3 py-2">{r.companies30}</td>
                  <td className="px-3 py-2">{r.clicksTotal}</td>
                  <td className="px-3 py-2">{r.companiesTotal}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
