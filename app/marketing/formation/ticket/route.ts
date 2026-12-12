import { redirect } from "next/navigation"
import { getFormationUser } from "@/lib/formation/session"
import { readTicketChoice, subscribeFromFormation } from "@/lib/formation/store"

/**
 * L175 — arrivée du lien de connexion quand la case « Ticket » était cochée : c'est la seconde confirmation.
 * L'adresse vient de la session ; le jeton n'est valable que pour elle.
 */
export async function GET(request: Request): Promise<never> {
  const user = await getFormationUser()
  if (!user) redirect("/formation/connexion")
  const choix = readTicketChoice(new URL(request.url).searchParams.get("t"), user.email)
  if (choix) {
    await subscribeFromFormation({
      email: user.email.trim().toLowerCase(),
      firstName: user.name.trim().slice(0, 40) || null,
      company: null,
      country: choix.country,
      consent: true,
      source: "inscription formation detailflow.fr/formation",
    }).catch((e) => console.error("[formation] Inscription au Ticket non faite :", e instanceof Error ? e.message : e))
  }
  redirect("/formation")
}
