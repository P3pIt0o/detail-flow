"use server"

import { revalidatePath } from "next/cache"
import { requireSuperAdmin } from "@/lib/admin"
import { parseContactsCsv } from "@/lib/newsletter/csv"
import { parisClock } from "@/lib/newsletter/campaign"
import { validateCampaignInput } from "@/lib/newsletter/conseils"
import { newsletterConfig } from "@/lib/newsletter/send"
import {
  cancelScheduledCampaign,
  createScheduledCampaign,
  findCampaignConflict,
  importNewsletterContacts,
  setNewsletterPaused,
} from "@/lib/newsletter/store"

/* L109 — Actions super-admin des nouveautés. TOUTES commencent par requireSuperAdmin(). */

export type NewsletterActionState = { ok: true; message: string } | { ok: false; error: string } | null

const MAX_CSV_BYTES = 1024 * 1024

export async function setNewsletterPausedAction(
  _prev: NewsletterActionState,
  formData: FormData,
): Promise<NewsletterActionState> {
  await requireSuperAdmin()
  const paused = formData.get("paused") === "1"
  if (!paused) {
    const config = newsletterConfig()
    if (!config.ready) {
      return { ok: false, error: `Activation impossible : ${[...config.missing, ...config.problems].join(", ")}` }
    }
  }
  try {
    await setNewsletterPaused(paused, paused ? "Suspendu par le super-admin" : null)
  } catch {
    return { ok: false, error: "Réglage indisponible : la migration L109 est-elle appliquée ?" }
  }
  revalidatePath("/super-admin/nouveautes")
  return { ok: true, message: paused ? "Envois suspendus." : "Envois activés." }
}

export async function importNewsletterContactsAction(
  _prev: NewsletterActionState,
  formData: FormData,
): Promise<NewsletterActionState> {
  await requireSuperAdmin()
  const file = formData.get("file")
  if (!file || typeof file === "string" || typeof (file as Blob).text !== "function") {
    return { ok: false, error: "Choisissez un fichier CSV." }
  }
  if ((file as Blob).size > MAX_CSV_BYTES) return { ok: false, error: "Fichier trop lourd (1 Mo maximum)." }
  const parsed = parseContactsCsv(await (file as Blob).text())
  if (!parsed.rows.length) {
    return { ok: false, error: parsed.rejected[0]?.reason ?? "Aucune ligne valide." }
  }
  try {
    const result = await importNewsletterContacts(parsed.rows)
    revalidatePath("/super-admin/nouveautes")
    return {
      ok: true,
      message: `${result.added} ajouté(s), ${result.updated} mis à jour, ${parsed.rejected.length} ligne(s) refusée(s).`,
    }
  } catch {
    return { ok: false, error: "Import impossible : la migration L109 est-elle appliquée ?" }
  }
}

/* L169 — Campagne : objet, texte, bouton, date. Envoyée une seule fois, aux comptes (mêmes règles que le mardi). */

export async function createCampaignAction(_prev: NewsletterActionState, formData: FormData): Promise<NewsletterActionState> {
  await requireSuperAdmin()
  const checked = validateCampaignInput(
    {
      subject: formData.get("subject"),
      body: formData.get("body"),
      ctaLabel: formData.get("ctaLabel"),
      ctaHref: formData.get("ctaHref"),
      sendOn: formData.get("sendOn"),
    },
    parisClock(new Date()).dayKey,
  )
  if (!checked.ok) return { ok: false, error: checked.error }
  try {
    const conflict = await findCampaignConflict(checked.value.sendOn)
    if (conflict === "date") return { ok: false, error: "Un envoi existe déjà à cette date : choisissez un autre jour." }
    if (conflict === "semaine") return { ok: false, error: "Une campagne est déjà prévue cette semaine-là (une par semaine)." }
    await createScheduledCampaign(checked.value)
  } catch {
    return { ok: false, error: "Enregistrement impossible : la migration L169 est-elle appliquée ?" }
  }
  revalidatePath("/super-admin/nouveautes")
  return { ok: true, message: "Campagne planifiée. Elle part ce jour-là entre 10 h et 18 h, aux comptes." }
}

export async function cancelCampaignAction(_prev: NewsletterActionState, formData: FormData): Promise<NewsletterActionState> {
  await requireSuperAdmin()
  const id = Number(formData.get("id"))
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Campagne introuvable." }
  try {
    if (!(await cancelScheduledCampaign(id))) return { ok: false, error: "Cette campagne est déjà partie ou annulée." }
  } catch {
    return { ok: false, error: "Annulation impossible : la migration L169 est-elle appliquée ?" }
  }
  revalidatePath("/super-admin/nouveautes")
  return { ok: true, message: "Campagne annulée." }
}
