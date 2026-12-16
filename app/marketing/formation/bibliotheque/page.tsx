import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { FormationShell } from "@/components/formation/shell"
import { COMING_SOON, libraryItems } from "@/lib/formation/content"
import { getFormationUser } from "@/lib/formation/session"
import { formatNewsDate } from "@/lib/newsletter/news"
import { listTicketArchive } from "../ticket/data"

export const metadata: Metadata = { title: "Bibliothèque — Formation DetailFlow", robots: { index: false } }

export default async function Bibliotheque() {
  if (!(await getFormationUser())) redirect("/formation/connexion")
  const items = libraryItems()
  const tickets = await listTicketArchive()
  return (
    <FormationShell active="bibliotheque" signedIn>
      <h1 className="text-[28px] font-extrabold tracking-tight">Conseils</h1>
      <p className="fm-muted mt-1 text-[16px]">Des conseils de terrain, tirés d&apos;échanges entre detailers. Ce sont des pratiques courantes, pas des garanties : pour les dilutions et les précautions, suis toujours l&apos;étiquette du fabricant.</p>
      <ul className="mt-5 divide-y fm-line border-y fm-line">
        {items.map((c) => (
          <li key={c.id} id={`c-${c.id}`} className="scroll-mt-20 py-3">
            <p className="text-[16px] font-semibold">{c.title}</p>
            <p className="fm-muted mt-1 text-[15px] leading-relaxed">{c.text}</p>
          </li>
        ))}
      </ul>
      <h2 className="mt-8 text-lg font-bold">Les anciens Tickets</h2>
      {tickets.length ? (
        <ul className="mt-3 divide-y fm-line border-y fm-line">
          {tickets.map((t) => (
            <li key={t.id}>
              <details>
                <summary className="flex min-h-12 cursor-pointer items-center py-2 text-[16px] font-semibold">
                  {formatNewsDate(t.date)} · {t.subject}
                </summary>
                <ul className="pb-3">
                  {t.items.map((i) => (
                    <li key={i.title} className="mt-2">
                      <p className="text-[16px] font-semibold">{i.title}</p>
                      <p className="fm-muted text-[16px] leading-relaxed">{i.body}</p>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      ) : (
        <p className="fm-muted mt-1 text-[16px]">Aucun Ticket à afficher pour le moment.</p>
      )}
      <p className="fm-muted mt-3 text-[16px]">
        <Link href="/nouveautes" className="fm-link underline" style={{ color: "var(--fm-blue)" }}>Toutes les nouveautés DetailFlow</Link>
      </p>
      {COMING_SOON.map((title) => (
        <section key={title} className="mt-8">
          <h2 className="text-lg font-bold">{title}</h2>
          <p className="fm-muted mt-1 text-[15px]">Bientôt.</p>
        </section>
      ))}
    </FormationShell>
  )
}
