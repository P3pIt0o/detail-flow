import "server-only"
/**
 * L175 — le Ticket vu depuis la formation. Tables de la plateforme (aucune donnée d'utilisateur ni d'entreprise),
 * donc à part de `lib/formation/store.ts`, où toute requête filtre `userId`.
 */
import { desc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { newsletterBlocklist, newsletterCampaigns, newsletterContacts } from "@/lib/db/schema"
import type { ImportedContact } from "@/lib/newsletter/csv"

/** Résultat dit à la personne : on ne confirme que ce qui sera vraiment envoyé. */
export type TicketResult = "confirme" | "connu" | "bloque" | "pays"

/** Abonnement au Ticket : une fiche déjà connue n'est JAMAIS modifiée. */
export async function subscribeFromFormation(contact: ImportedContact): Promise<TicketResult> {
  // Sans pays, `buildAudience` n'envoie jamais rien à un prospect.
  if (!contact.country) return "pays"
  const blocked = await db.select({ email: newsletterBlocklist.email }).from(newsletterBlocklist).where(eq(newsletterBlocklist.email, contact.email)).limit(1)
  if (blocked.length) return "bloque"
  const rows = await db
    .insert(newsletterContacts)
    .values({ ...contact, updatedAt: new Date() })
    .onConflictDoNothing()
    .returning({ email: newsletterContacts.email })
  return rows.length ? "confirme" : "connu"
}

export type TicketArchive = { id: number; date: string; subject: string; items: Array<{ title: string; body: string }> }

/** Anciens Tickets : sujet et nouveautés, jamais les destinataires. */
export async function listTicketArchive(): Promise<TicketArchive[]> {
  try {
    const rows = await db
      .select({ id: newsletterCampaigns.id, sendDate: newsletterCampaigns.sendDate, subject: newsletterCampaigns.subject, items: newsletterCampaigns.items })
      .from(newsletterCampaigns)
      .orderBy(desc(newsletterCampaigns.sendDate))
      .limit(20)
    return rows.map((r) => ({
      id: r.id,
      date: r.sendDate,
      subject: r.subject,
      items: (Array.isArray(r.items) ? (r.items as TicketArchive["items"]) : []).map((i) => ({ title: i.title, body: i.body })),
    }))
  } catch (e) {
    console.error("[formation] Anciens Tickets illisibles :", e instanceof Error ? e.message : e)
    return []
  }
}
