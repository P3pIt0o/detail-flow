import type { ReactNode } from "react"
import { getCustomSitePublicData } from "@/lib/custom-sites/server"
import { SpiritSiteShell } from "@/components/custom-sites/spirit-acs/site-shell"
import { buildSpiritShellPropsForSubpage } from "@/components/custom-sites/spirit-acs/shell-props"

/** Cadre des pages blog : coquille + DA Spirit ACS pour ce tenant, cadre sobre du site standard sinon. */
export async function BlogFrame({ spirit, wide = false, children }: { spirit: boolean; wide?: boolean; children: ReactNode }) {
  if (spirit) {
    const data = await getCustomSitePublicData()
    if (data) {
      return (
        <SpiritSiteShell {...(await buildSpiritShellPropsForSubpage(data))}>
          <div className="bg-[var(--spirit-paper)] text-[color:var(--spirit-ink)]">
            <div className={`mx-auto px-4 py-12 sm:px-6 lg:px-8 lg:py-16 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>{children}</div>
          </div>
        </SpiritSiteShell>
      )
    }
  }
  return <div className={`mx-auto px-4 pb-16 pt-28 sm:px-6 lg:px-8 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>{children}</div>
}
