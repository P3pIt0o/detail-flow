import { redirect } from "next/navigation"
import { readTicketChoice, subscribeFromFormation } from "@/lib/formation/store"

/**
 * L175 — bouton « Confirmer mon inscription au Ticket » de l'e-mail : la seconde confirmation. Aucune session
 * requise : l'adresse vient du jeton signé par le serveur et envoyé à cette seule adresse.
 */
export async function GET(request: Request): Promise<never> {
  const choix = readTicketChoice(new URL(request.url).searchParams.get("t"))
  if (!choix) redirect("/formation?ticket=expire")
  let etat = "confirme"
  try {
    await subscribeFromFormation({
      email: choix.email,
      firstName: choix.firstName,
      company: null,
      country: choix.country,
      consent: true,
      source: "inscription formation detailflow.fr/formation",
    })
  } catch (e) {
    console.error("[formation] Inscription au Ticket non faite :", e instanceof Error ? e.message : e)
    etat = "erreur"
  }
  redirect(`/formation?ticket=${etat}`)
}
