import { canUseFeature } from "@/lib/licensing/enforce"
import { AUTOMATIONS_FEATURE, listClientJournal } from "@/lib/automations/store"
import { journalLine } from "@/lib/automations/journal"

/**
 * L91 — « Messages automatiques » d'un client. Lecture filtrée par `companyId` (session) et
 * rapprochée par e-mail / mobile du client de CETTE entreprise. Rien n'est affiché sans entrée.
 */
export async function ClientAutomationJournal({
  companyId,
  timeZone,
  email,
  phone,
}: {
  companyId: number
  timeZone: string
  email: string | null
  phone: string | null
}) {
  if (!(await canUseFeature(companyId, AUTOMATIONS_FEATURE).catch(() => false))) return null
  const entries = await listClientJournal(companyId, email, phone, 20)
  if (entries.length === 0) return null
  return (
    <section aria-label="Messages automatiques" className="mt-6 rounded-2xl border border-border bg-card p-4">
      <h2 className="text-lg font-semibold text-foreground">Messages automatiques</h2>
      <ul className="mt-2 flex flex-col gap-1 text-base text-foreground">
        {entries.map((e) => (
          <li key={e.id}>{journalLine(e, timeZone)}</li>
        ))}
      </ul>
    </section>
  )
}
