"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import { celebrationFor, parseFormationSignup, type Celebration } from "@/lib/formation/progress"
import { getFormationUser, requestMagicLink } from "@/lib/formation/session"
import {
  claimCelebration,
  getAnswers,
  listDoneSteps,
  markStepDone,
  saveAnswer,
  setCheck,
  signTicketChoice,
  unmarkStepDone,
} from "@/lib/formation/store"
import { confirmFlowImport } from "@/lib/formation/flow-import"
import { requireCompanyMember } from "@/lib/admin"

/**
 * L175 — actions du centre de formation. L'identité vient TOUJOURS de la session (`getFormationUser`) ;
 * aucune action ne lit un identifiant d'utilisateur ou d'entreprise dans un formulaire.
 */

/** Inscription gratuite : prénom + e-mail → lien de connexion par e-mail. Même réponse que l'adresse existe ou non. */
export async function requestFormationLink(formData: FormData): Promise<void> {
  const parsed = parseFormationSignup({
    email: formData.get("email"),
    firstName: formData.get("prenom"),
    ticket: formData.get("ticket"),
    country: formData.get("pays"),
    trap: formData.get("site"),
  })
  if (!parsed.ok) redirect(`/formation/connexion?erreur=${parsed.error}`)
  if (!parsed.robot) {
    // Case « Ticket » : rien n'est inscrit ici. Le choix part, signé, dans le lien (double confirmation).
    const choix = parsed.ticket.ok && parsed.ticket.contact
      ? signTicketChoice(parsed.email, parsed.ticket.contact.country, Date.now(), process.env.BETTER_AUTH_SECRET, parsed.firstName.slice(0, 40) || null)
      : null
    try {
      await requestMagicLink(
        // Lien mort : retour sur /formation (qui l'explique), jamais sur la page du Ticket qui ignore `error`.
        { email: parsed.email, name: parsed.firstName, callbackURL: choix ? `/formation/ticket?t=${choix}` : "/formation", errorCallbackURL: "/formation" },
        await headers(),
      )
    } catch (e) {
      // Aucune différence visible selon l'adresse (on ne révèle rien), mais la panne est journalisée, sans l'adresse.
      console.error("[formation] Lien de connexion non demandé :", e instanceof Error ? e.message : e)
    }
  }
  redirect("/formation/connexion?envoye=1")
}

export async function toggleCheckAction(stepKey: string, itemKey: string, checked: boolean): Promise<{ ok: boolean }> {
  const u = await getFormationUser()
  if (!u) return { ok: false }
  const ok = await setCheck(u.id, stepKey, itemKey, checked === true)
  return { ok }
}

export async function saveAnswerAction(key: string, value: unknown): Promise<{ ok: boolean }> {
  const u = await getFormationUser()
  if (!u) return { ok: false }
  const ok = await saveAnswer(u.id, key, value)
  if (ok) revalidatePath("/formation")
  return { ok }
}

/** Renvoie la célébration à afficher (une seule fois) ; sinon redirige vers l'étape suivante. */
export async function completeStepAction(stepKey: string, nextHref: string): Promise<Celebration | undefined> {
  const u = await getFormationUser()
  if (!u) redirect("/formation/connexion")
  const marked = await markStepDone(u.id, stepKey)
  revalidatePath("/formation")
  if (marked) {
    const [done, answers] = await Promise.all([listDoneSteps(u.id), getAnswers(u.id)])
    const fete = celebrationFor(stepKey, done, answers)
    if (fete && (await claimCelebration(u.id, fete.id))) return fete
  }
  // Redirection limitée à l'intérieur de la formation.
  redirect(/^\/formation(\/[a-z0-9-]+)*$/.test(nextHref) ? nextHref : "/formation")
}

/** « J'ai mon premier client » (annulable). `fete` : vrai la première fois seulement. */
export async function firstClientAction(oui: boolean): Promise<{ ok: boolean; fete?: boolean }> {
  const u = await getFormationUser()
  if (!u) return { ok: false }
  const ok = await saveAnswer(u.id, "premier-client", oui === true ? "oui" : "non")
  if (!ok) return { ok }
  revalidatePath("/formation")
  return { ok, fete: oui === true && (await claimCelebration(u.id, "premier-client")) }
}

export async function reopenStepAction(stepKey: string): Promise<void> {
  const u = await getFormationUser()
  if (!u) redirect("/formation/connexion")
  await unmarkStepDone(u.id, stepKey)
  revalidatePath("/formation")
}

/** Confirmation explicite de la reprise par Flow : l'entreprise vient de `requireCompanyMember`, jamais du formulaire. */
export async function confirmFlowImportAction(): Promise<void> {
  const u = await getFormationUser()
  if (!u) redirect("/formation/connexion")
  const ctx = await requireCompanyMember()
  const res = await confirmFlowImport(u.id, ctx.tenant.id)
  redirect(`/formation/reprise?${res.ok ? `fait=${res.created}` : "erreur=1"}`)
}
