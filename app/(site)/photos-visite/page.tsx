import type { Metadata } from "next"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { companies, settings } from "@/lib/db/schema"
import { readShareToken } from "@/lib/visits/share"
import { sharedVisitPhotos } from "@/lib/visits/store"

export const dynamic = "force-dynamic"
// Lien personnel : jamais indexé, jamais transmis en référent.
export const metadata: Metadata = { title: "Vos photos", robots: { index: false, follow: false }, referrer: "no-referrer" }

/**
 * L160 — page client sobre : avant / après et nom du detailer. L'entreprise et la visite
 * viennent UNIQUEMENT du jeton signé ; rien sans envoi activé.
 */
export default async function VisitPhotosPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams
  const share = readShareToken(t, process.env.BETTER_AUTH_SECRET, new Date())
  const photos = share ? await sharedVisitPhotos(share.companyId, share.bookingId) : []

  let businessName = ""
  if (share && photos.length) {
    const [[s], [company]] = await Promise.all([
      db.select({ name: settings.businessName }).from(settings).where(eq(settings.companyId, share.companyId)).limit(1),
      db.select({ name: companies.name }).from(companies).where(eq(companies.id, share.companyId)).limit(1),
    ])
    businessName = s?.name?.trim() || company?.name?.trim() || ""
  }

  return (
    // Plein écran : recouvre la navigation du site (page sans menu).
    <main className="fixed inset-0 z-[100] overflow-y-auto bg-background px-4 py-8 text-foreground">
      <div className="mx-auto max-w-2xl">
        {photos.length === 0 ? (
          <p className="text-center text-base">Ce lien n&apos;est plus valable.</p>
        ) : (
          <>
            <h1 className="text-center text-2xl font-bold">{businessName}</h1>
            <p className="mt-1 text-center text-sm text-muted-foreground">Votre véhicule : avant / après</p>
            <div className="mt-6 grid grid-cols-2 items-start gap-3">
              {(["before", "after"] as const).map((kind) => {
                const list = photos.filter((p) => p.kind === kind)
                if (!list.length) return null
                const label = kind === "before" ? "Avant" : "Après"
                return (
                  <section key={kind}>
                    <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{label}</h2>
                    <ul className="grid gap-3">
                      {list.map((p) => {
                        const src = `/api/visit-photo/media?t=${encodeURIComponent(t ?? "")}&p=${encodeURIComponent(p.pathname)}`
                        return (
                          <li key={p.pathname}>
                            <a href={src} className="block">
                              {/* eslint-disable-next-line @next/next/no-img-element -- photo privée servie par une route vérifiée */}
                              <img src={src} alt={`Photo ${label.toLowerCase()}`} className="w-full rounded-xl" />
                            </a>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                )
              })}
            </div>
          </>
        )}
      </div>
    </main>
  )
}
