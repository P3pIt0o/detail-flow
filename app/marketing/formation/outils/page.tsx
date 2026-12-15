import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { KitList } from "@/components/formation/kits"
import { FormationShell } from "@/components/formation/shell"
import { TOOLS } from "@/lib/formation/content"
import { getFormationUser } from "@/lib/formation/session"

export const metadata: Metadata = { title: "Tes outils — Formation DetailFlow", robots: { index: false } }

export default async function Outils() {
  if (!(await getFormationUser())) redirect("/formation/connexion")
  return (
    <FormationShell active="outils" signedIn>
      <h1 className="text-[28px] font-extrabold tracking-tight">Tes outils</h1>
      <p className="fm-muted mt-1 text-[16px]">Calculateurs et checklists, à utiliser quand tu veux.</p>
      <ul className="mt-5 divide-y fm-line border-y fm-line">
        {TOOLS.map((t) => (
          <li key={t.id}>
            {t.ready ? (
              <Link href={`/formation/outils/${t.id}`} className="fm-link flex min-h-14 items-center justify-between gap-3 py-2">
                <span>
                  <span className="block text-[16px] font-semibold">{t.title}</span>
                  <span className="fm-muted block text-sm">{t.summary}</span>
                </span>
                <span className="text-sm font-semibold" style={{ color: "var(--fm-ok)" }}>Prêt</span>
              </Link>
            ) : (
              <p className="fm-muted flex min-h-14 items-center justify-between gap-3 py-2">
                <span>
                  <span className="block text-[16px] font-semibold">{t.title}</span>
                  <span className="block text-sm">{t.summary}</span>
                </span>
                <span className="text-sm">Bientôt</span>
              </p>
            )}
          </li>
        ))}
      </ul>
      <section aria-labelledby="documents-title" className="mt-8">
        <h2 id="documents-title" className="text-lg font-bold">Tes documents</h2>
        <p className="fm-muted mt-1 text-[16px]">Prêts à servir, à ton nom. Ce que nous ne savons pas reste à remplir à la main.</p>
        <KitList signedIn />
      </section>
    </FormationShell>
  )
}
