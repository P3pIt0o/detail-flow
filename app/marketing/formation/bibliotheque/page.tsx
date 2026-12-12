import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { FormationShell } from "@/components/formation/shell"
import { libraryItems } from "@/lib/formation/content"
import { getFormationUser } from "@/lib/formation/session"

export const metadata: Metadata = { title: "Bibliothèque — Formation DetailFlow", robots: { index: false } }

export default async function Bibliotheque() {
  if (!(await getFormationUser())) redirect("/formation/connexion")
  const items = libraryItems()
  return (
    <FormationShell active="bibliotheque" signedIn>
      <h1 className="text-[28px] font-extrabold tracking-tight">Bibliothèque</h1>
      <p className="fm-muted mt-1 text-[16px]">Des conseils de terrain, tirés d&apos;échanges entre detailers. Ce sont des pratiques courantes, pas des garanties : pour les dilutions et les précautions, suis toujours l&apos;étiquette du fabricant.</p>
      <ul className="mt-5 divide-y fm-line border-y fm-line">
        {items.map((c) => (
          <li key={c.id} className="py-3">
            <p className="text-[16px] font-semibold">{c.title}</p>
            <p className="fm-muted mt-1 text-[15px] leading-relaxed">{c.text}</p>
          </li>
        ))}
      </ul>
      <h2 className="mt-8 text-lg font-bold">Les anciens Tickets</h2>
      <p className="fm-muted mt-1 text-[15px]">
        Les nouveautés DetailFlow sont rassemblées sur{" "}
        <Link href="/nouveautes" className="fm-link underline" style={{ color: "var(--fm-blue)" }}>la page des nouveautés</Link>.
      </p>
      <h2 className="mt-8 text-lg font-bold">Ce qui marche ailleurs</h2>
      <p className="fm-muted mt-1 text-[15px]">Bientôt.</p>
    </FormationShell>
  )
}
