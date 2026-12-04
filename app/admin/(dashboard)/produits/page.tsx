import type { Metadata } from "next"
import { requireAdmin } from "@/lib/admin"
import { getProductPurchases } from "@/lib/admin/queries"
import { ProductPurchasesTable } from "@/components/admin/product-purchases-table"
import { requireAdminCompanyId } from "@/lib/admin/admin-company"
import { canUseFeature } from "@/lib/licensing/enforce"
import { listTrackedProducts } from "@/lib/flow/store"
import { getConsoFields, getRealConso, isConsoEnabled } from "@/lib/flow/conso-store"
import { bankDilution } from "@/lib/flow/packs/detailing/conso"
import { getServices } from "@/lib/booking/queries"
import { ProductTracking } from "@/components/admin/flow/product-tracking"

export const metadata: Metadata = { title: "Produits" }
export const dynamic = "force-dynamic"

export default async function ProduitsPage() {
  await requireAdmin()
  // companyId résolu côté serveur (isolation + évaluation des droits).
  const companyId = await requireAdminCompanyId()
  // Feature expense_management. LEGACY (licensePlan = NULL) => autorisé.
  const canExpenses = await canUseFeature(companyId, "expense_management")
  const tracked = canExpenses ? await listTrackedProducts(companyId) : []
  const fields = canExpenses ? await getConsoFields(companyId) : new Map()
  // Suivi désactivé : plus aucun calcul affiché.
  const real = canExpenses && (await isConsoEnabled(companyId)) ? await getRealConso(companyId) : new Map<number, number>()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Produits / Consommables</h1>
        <p className="text-sm text-muted-foreground">
          Enregistrez vos achats de produits utilisés pour vos prestations (shampoing, polish, céramique…).
        </p>
      </div>

      {canExpenses ? (
        // Ne charge les dépenses QUE si la feature est incluse (aucun calcul
        // premium inutile). La sécurité d'écriture reste dans les Server Actions.
        <>
          {/* L131 : suivi Flow au-dessus ; le tableau des achats reste inchangé. */}
          <ProductTracking
            products={tracked}
            conso={Object.fromEntries(
              tracked.map((p) => {
                const f = fields.get(p.id)
                return [p.id, { dilutionFabricant: f?.dilutionFabricant ?? null, doseConseilleeMl: f?.doseConseilleeMl ?? null, suggested: bankDilution(p.name)?.dilution ?? null, realMl: real.get(p.id) ?? null }]
              }),
            )}
            services={(await getServices(companyId)).map((s) => ({ id: s.id, name: s.name }))}
          />
          <ProductPurchasesTable purchases={await getProductPurchases(companyId)} />
        </>
      ) : (
        // Page verrouillée proprement (préférée à un 404 dans l'admin). Aucune
        // donnée supprimée : les dépenses historiques réapparaissent à la
        // réactivation de la feature.
        <div className="rounded-xl border border-border bg-card p-6">
          <p className="text-sm text-muted-foreground">Cette fonctionnalité n&apos;est pas incluse dans votre licence.</p>
        </div>
      )}
    </div>
  )
}
