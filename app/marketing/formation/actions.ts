"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import { auth } from "@/lib/auth"
import { importNewsletterContacts } from "@/lib/newsletter/store"
import { parseFormationSignup } from "@/lib/formation/progress"
import { isFormationLinkRateLimited } from "@/lib/formation/rate-limit"
import { getFormationUser } from "@/lib/formation/session"
import { markStepDone, saveAnswer, setCheck, unmarkStepDone } from "@/lib/formation/store"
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
    trap: formData.get("site"),
  })
  if (!parsed.ok) redirect(`/formation/connexion?erreur=${parsed.error}`)
  // Au-delà de la limite : même réponse, rien n'est envoyé ni inscrit.
  const h = await headers()
  if (!parsed.robot && !(await isFormationLinkRateLimited(h, parsed.email))) {
    try {
      await auth.api.signInMagicLink({
        body: { email: parsed.email, name: parsed.firstName, callbackURL: "/formation" },
        headers: h,
      })
    } catch {
      // Aucune différence visible selon l'adresse : on ne révèle rien.
    }
    if (parsed.ticket.ok && parsed.ticket.contact) {
      await importNewsletterContacts([{ ...parsed.ticket.contact, source: "inscription formation detailflow.fr/formation" }]).catch(() => undefined)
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

export async function completeStepAction(stepKey: string, nextHref: string): Promise<void> {
  const u = await getFormationUser()
  if (!u) redirect("/formation/connexion")
  await markStepDone(u.id, stepKey)
  revalidatePath("/formation")
  // Redirection limitée à l'intérieur de la formation.
  redirect(/^\/formation(\/[a-z0-9-]+)*$/.test(nextHref) ? nextHref : "/formation")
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
