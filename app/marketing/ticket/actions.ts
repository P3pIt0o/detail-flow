"use server"

import { redirect } from "next/navigation"
import { importNewsletterContacts } from "@/lib/newsletter/store"
import { parseTicketSignup } from "@/lib/newsletter/signup"

/** L174 (version rapide) — inscription publique au Ticket DetailFlow : accord explicite obligatoire, aucune donnée dans l'URL. */
export async function subscribeToTicket(formData: FormData): Promise<void> {
  const parsed = parseTicketSignup({
    email: formData.get("email"),
    firstName: formData.get("prenom"),
    country: formData.get("pays"),
    consent: formData.get("accord"),
    trap: formData.get("site"),
  })
  if (!parsed.ok) redirect(`/ticket?erreur=${parsed.error}`)
  if (parsed.contact) await importNewsletterContacts([parsed.contact])
  redirect("/ticket?ok=1")
}
