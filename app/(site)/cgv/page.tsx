import type { Metadata } from "next"
import { PageHeader } from "@/components/layout/page-header"
import { LegalContent } from "@/components/layout/legal-content"
import { getCurrentTenant } from "@/lib/tenant"
import { buildCleanyzerPageMetadata } from "@/lib/seo/tenant-seo.server"
import { clzNeonPage } from "@/components/custom-sites/cleanyzer/neon-page"

const legacyMetadata: Metadata = {
  title: "Conditions Générales de Vente",
  description: "Conditions générales de vente.",
  alternates: { canonical: "/cgv" },
  robots: { index: false, follow: true },
}

export async function generateMetadata(): Promise<Metadata> {
  return buildCleanyzerPageMetadata({
    path: "/cgv",
    title: "Conditions Générales de Vente",
    legacy: legacyMetadata,
    robots: { index: false, follow: true },
  })
}

export default async function CgvPage() {
  // ISOLATION : on n'affiche QUE les CGV de l'entreprise résolue pour ce site.
  const tenant = await getCurrentTenant()
  const cgv = tenant?.cgv?.trim() || ""

  const lastUpdated = tenant?.updatedAt
    ? new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "long", year: "numeric" }).format(
        new Date(tenant.updatedAt),
      )
    : null

  // L59 : coquille et thème néon si le site publié du tenant est Cleanyzer ; sinon rendu inchangé.
  return clzNeonPage(
    <>
      <PageHeader
        title="Conditions Générales de Vente"
        description={lastUpdated ? `Dernière mise à jour : ${lastUpdated}` : undefined}
      />
      <LegalContent>
        {cgv ? (
          // Texte libre saisi par l'entreprise : on préserve les sauts de ligne.
          <p className="whitespace-pre-wrap">{cgv}</p>
        ) : (
          <p>
            Les conditions générales de vente ne sont pas encore renseignées. Elles seront publiées ici prochainement.
          </p>
        )}
      </LegalContent>
    </>,
  )
}
