/**
 * L121 — règles pures du suivi des prospects : validation des saisies et état
 * de la relance unique après devis. Aucun accès base ni réseau.
 */
import { isValidNotificationEmail } from "@/lib/notifications/runtime"
import { FOLLOWUP_DEFAULT_DAYS, isFollowupDelay, isProspectStage, type ProspectStage } from "./stages"
import { isProspectTarget, type ProspectTarget } from "./targets"

const DAY_MS = 86_400_000

export type ProspectInput = {
  name: string
  target: ProspectTarget | null
  contactName: string | null
  phone: string | null
  email: string | null
  address: string | null
  stage: ProspectStage
  note: string | null
  nextAction: string | null
  nextActionDate: string | null
  followupEnabled: boolean
  followupDelayDays: number
  followupMessage: string | null
}

export type ParseResult = { ok: true; data: ProspectInput } | { ok: false; error: string }

function text(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null) return null
  if (typeof v !== "string") return undefined
  const s = v.trim()
  if (s.length > max) return undefined
  return s === "" ? null : s
}

export function isYmd(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

/** Validation STRICTE d'une fiche prospect reçue du navigateur. */
export function parseProspectInput(raw: unknown): ParseResult {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Saisie invalide." }
  const r = raw as Record<string, unknown>
  const name = text(r.name, 160)
  if (!name) return { ok: false, error: "Indiquez le nom de l'entreprise (160 caractères au plus)." }
  const contactName = text(r.contactName, 120)
  const phone = text(r.phone, 40)
  const email = text(r.email, 254)
  const address = text(r.address, 240)
  const note = text(r.note, 2000)
  const nextAction = text(r.nextAction, 160)
  const nextActionDate = text(r.nextActionDate, 10)
  const followupMessage = text(r.followupMessage, 3000)
  if ([contactName, phone, email, address, note, nextAction, nextActionDate, followupMessage].some((v) => v === undefined)) {
    return { ok: false, error: "Un champ est trop long ou invalide." }
  }
  if (phone && !/^[+\d\s().-]{4,40}$/.test(phone)) return { ok: false, error: "Numéro de téléphone invalide." }
  if (email && !isValidNotificationEmail(email)) return { ok: false, error: "Adresse e-mail invalide." }
  if (nextActionDate && !isYmd(nextActionDate)) return { ok: false, error: "Date de la prochaine action invalide." }
  const stage = r.stage === undefined ? "to_contact" : r.stage
  if (!isProspectStage(stage)) return { ok: false, error: "Étape invalide." }
  const target = r.target === undefined || r.target === null || r.target === "" ? null : r.target
  if (target !== null && !isProspectTarget(target)) return { ok: false, error: "Type de pro invalide." }
  const followupEnabled = r.followupEnabled === undefined ? false : r.followupEnabled
  if (typeof followupEnabled !== "boolean") return { ok: false, error: "Saisie invalide." }
  const delay = r.followupDelayDays === undefined ? FOLLOWUP_DEFAULT_DAYS : r.followupDelayDays
  if (!isFollowupDelay(delay)) return { ok: false, error: "Le délai de relance doit être compris entre 2 et 30 jours." }
  if (followupEnabled && !email) return { ok: false, error: "Ajoutez l'e-mail du contact pour programmer la relance." }
  if (followupEnabled && !followupMessage) return { ok: false, error: "Le texte de la relance est vide." }
  return {
    ok: true,
    data: {
      name,
      target,
      contactName: contactName ?? null,
      phone: phone ?? null,
      email: email ? email.toLowerCase() : null,
      address: address ?? null,
      stage,
      note: note ?? null,
      nextAction: nextAction ?? null,
      nextActionDate: nextActionDate ?? null,
      followupEnabled,
      followupDelayDays: delay,
      followupMessage: followupMessage ?? null,
    },
  }
}

export type FollowupState = {
  stage: ProspectStage
  quoteSentAt: Date | null
  followupDueAt: Date | null
  followupStatus: string | null
  followupReason: string | null
}

/**
 * État de la relance après une modification de la fiche.
 * - Passage à « Devis envoyé » = nouveau devis : date du devis = maintenant,
 *   relance programmée à J+délai si elle est activée et qu'il y a un e-mail.
 * - Une seule relance par devis : déjà envoyée ou en échec → inchangée.
 * - Étape quittée, relance désactivée ou e-mail retiré → relance annulée.
 * - Envoi en cours (« sending ») → rien ne change (le cron décide).
 */
export function nextFollowupState(prev: FollowupState, input: Pick<ProspectInput, "stage" | "followupEnabled" | "followupDelayDays" | "email">, now: Date): FollowupState {
  const base: FollowupState = { ...prev, stage: input.stage }
  if (prev.followupStatus === "sending") return base
  if (input.stage !== "quote_sent") {
    if (prev.followupStatus === "pending") return { ...base, followupStatus: "cancelled", followupReason: "stage_changed", followupDueAt: null }
    return base
  }
  const wants = input.followupEnabled && Boolean(input.email)
  const entering = prev.stage !== "quote_sent"
  if (entering) {
    const quoteSentAt = now
    return {
      stage: input.stage,
      quoteSentAt,
      followupDueAt: wants ? new Date(quoteSentAt.getTime() + input.followupDelayDays * DAY_MS) : null,
      followupStatus: wants ? "pending" : null,
      followupReason: null,
    }
  }
  if (prev.followupStatus === "sent" || prev.followupStatus === "failed") return base
  if (wants) {
    const from = prev.quoteSentAt ?? now
    const due = Math.max(from.getTime() + input.followupDelayDays * DAY_MS, now.getTime())
    return { ...base, quoteSentAt: from, followupDueAt: new Date(due), followupStatus: "pending", followupReason: null }
  }
  if (prev.followupStatus === "pending") return { ...base, followupStatus: "cancelled", followupReason: "disabled", followupDueAt: null }
  return base
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

/**
 * E-mail de relance (prospection entre professionnels, règles CNIL) :
 * expéditeur identifié (nom, adresse, réponse possible), origine de l'adresse
 * rappelée, lien de désinscription simple et gratuit.
 */
export function buildFollowupEmail(p: {
  message: string
  companyName: string
  companyAddress: string | null
  replyTo: string
  unsubscribeUrl: string
}): { subject: string; html: string } {
  const name = p.companyName.trim() || "Votre detailer"
  const paragraphs = p.message
    .trim()
    .split(/\n{2,}/)
    .map((block) => `<p style="margin:0 0 14px;">${escapeHtml(block).replace(/\n/g, "<br>")}</p>`)
    .join("")
  const identity = [escapeHtml(name), p.companyAddress ? escapeHtml(p.companyAddress) : null, escapeHtml(p.replyTo)].filter(Boolean).join(" · ")
  const html = `<!DOCTYPE html><html lang="fr"><body style="margin:0;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;background:#ffffff;">
<div style="max-width:560px;margin:0 auto;font-size:15px;line-height:1.6;">${paragraphs}
<hr style="border:0;border-top:1px solid #e2e8f0;margin:24px 0 12px;">
<p style="margin:0 0 6px;font-size:12px;color:#64748b;">${identity}</p>
<p style="margin:0 0 6px;font-size:12px;color:#64748b;">Vous recevez ce message car ${escapeHtml(name)} a noté votre adresse professionnelle après un échange avec vous au sujet d'un devis. Vous pouvez répondre directement à cet e-mail.</p>
<p style="margin:0;font-size:12px;color:#64748b;"><a href="${escapeHtml(p.unsubscribeUrl)}" style="color:#64748b;">Ne plus recevoir de messages de ${escapeHtml(name)}</a></p>
</div></body></html>`
  return { subject: `Votre devis — ${name}`.slice(0, 150), html }
}
