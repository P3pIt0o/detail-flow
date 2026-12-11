import "server-only"

/**
 * L156 — « N propositions » : tout ce que Flow attend du pro, au même endroit.
 * `companyId` vient de la session ; chaque identifiant reçu du navigateur est relu avec lui.
 * L'envoi passe par les moteurs existants (horaires, désinscription, crédits SMS inchangés).
 */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { canUseFeature } from "@/lib/licensing/enforce"
import { humanReservationUrl } from "@/lib/admin/public-link"
import { formatInTenantTimeZone, tenantLocalToInstant } from "@/lib/notifications/schedule"
import { requestReviewNow } from "@/lib/notifications/outbox"
import { resolveTenantReviewLink } from "@/lib/notifications/review-resolver"
import { addDaysYmd, firstNameOf, formatEuros, isProposalExpired, todayInTz } from "@/lib/flow/automation/rules"
import { previewRhythm } from "@/lib/flow/engine/rhythm"
import { rankByYield } from "@/lib/flow/engine/rules"
import { loadResultCounts } from "@/lib/flow/agent/results"
import { followupMessage, gapMessage, idleMessage, weatherMessage } from "@/lib/flow/automation/messages"
import { buildFlowUnsubscribeUrl } from "@/lib/flow/automation/unsubscribe"
import {
  dismissProposal,
  expireProposal,
  getFlowCompany,
  getFlowMessage,
  getFlowSettings,
  listProposed,
  rowsOf,
  type FlowCompany,
  type FlowMessageRow,
} from "@/lib/flow/automation/store"
import { answerProposal, getFlowBrief, sendSeasonOffer } from "@/lib/flow/automation/run"
import { declineGapOffer, getGapView, launchGapOffer, planRecipients } from "@/lib/flow/gaps/run"
import { gapDayWord, getGapSettings, loadGapAgenda } from "@/lib/flow/gaps/store"
import { buildGapLink, codeFromBytes } from "@/lib/flow/gaps/rules"
import { approveAutomation } from "@/lib/automations/run"
import { AUTOMATIONS_FEATURE, askTypes, automationSchemaReady, getRules, realAutomationDeps } from "@/lib/automations/store"
import { MAX_BODY_LENGTH, buildAutomationMessage, sanitizeBody, smsSegments, toGsmFriendly, type AutomationType } from "@/lib/automations/rules"
import { recentReviewBookings } from "@/lib/flow/daily/facts"
import { flowAnswerDeps, flowSchemaReady as callsReady } from "@/lib/flow/calls-store"
import { loadLines } from "./lines-store"

export type ProposalKind = "weather" | "followup" | "season" | "gap" | "quote" | "thanks" | "review"

export type Proposal = {
  /** « flow:12 », « auto:5 » ou « review:99 » : jamais une information d'entreprise. */
  key: string
  kind: ProposalKind
  title: string
  /** Raison réelle, affichée après « Pourquoi : ». */
  why: string
  example: string | null
  /** `text` : message complet modifiable ; `note` : un mot ajouté (jours creux) ; `intro` : première phrase seule. */
  editable: "text" | "note" | "intro" | null
  /** Avec `intro` : la suite ajoutée automatiquement (créneaux, prix, lien). */
  tail?: string
  /** À savoir avant d'envoyer (réduction, agenda plein). */
  info?: string
  season: {
    services: Array<{ id: number; name: string; priceCents: number }>
    count: number
    smsCount: number
    /** De quoi montrer le message avant l'envoi. */
    label: string
    companyName: string
    bookingUrl: string
  } | null
}

export type ProposalResult = { ok: boolean; message?: string }

export const MAX_NOTE_LENGTH = 160
const GONE: ProposalResult = { ok: false, message: "Cette proposition n'est plus disponible." }
const TOO_LONG: ProposalResult = { ok: false, message: "Ce texte coûterait un SMS de plus : raccourcissez-le." }

export function parseProposalKey(v: unknown): { source: "flow" | "auto" | "review"; id: number } | null {
  const m = typeof v === "string" ? /^(flow|auto|review):([1-9]\d{0,11})$/.exec(v) : null
  return m ? { source: m[1] as "flow" | "auto" | "review", id: Number(m[2]) } : null
}

const base = (p: Omit<Proposal, "season" | "example" | "editable"> & Partial<Proposal>): Proposal => ({ example: null, editable: null, season: null, ...p })

const withoutUnsubscribe = (text: string) => text.replace(/\.? Ne plus recevoir : \S*$/, "")

const dayText = (date: string, tz: string) => {
  const at = tenantLocalToInstant(date, "12:00", tz)
  return at ? formatInTenantTimeZone(at, tz, { weekday: "long", day: "numeric", month: "long", timeZone: tz }) : date
}

const bookingUrlOf = (c: FlowCompany) => humanReservationUrl(c.slug, process.env.NEXT_PUBLIC_ROOT_DOMAIN)

function followupDraft(c: FlowCompany, row: FlowMessageRow) {
  const unsubscribeUrl = row.contact ? (buildFlowUnsubscribeUrl(c.id, row.contact) ?? "") : ""
  const input = { name: row.recipientName ?? "", companyName: c.name, bookingUrl: bookingUrlOf(c), unsubscribeUrl }
  const message =
    row.payload.idle === true ? idleMessage(input) : followupMessage({ ...input, serviceName: String(row.payload.serviceName ?? "") })
  return { message, unsubscribeUrl }
}

const rhythmPreview = (c: FlowCompany, row: FlowMessageRow, now: Date) =>
  previewRhythm(c, row, now, {
    bookingUrl: bookingUrlOf(c),
    unsubscribeUrl: row.contact ? (buildFlowUnsubscribeUrl(c.id, row.contact) ?? "") : "",
  })

/** L153 — relance au rythme du client : sa raison, son message et sa réduction, visibles avant l'envoi. */
async function rhythmProposal(c: FlowCompany, row: FlowMessageRow, name: string, now: Date): Promise<Proposal> {
  const common = {
    key: `flow:${row.id}`,
    kind: "followup" as const,
    title: `Rappel pour ${name}`,
    why: `vient d'habitude tous les ${Number(row.payload.rhythmDays)} jours`,
  }
  const draft = await rhythmPreview(c, row, now).catch(() => null)
  if (!draft) return base({ ...common, info: "Aucun créneau libre trouvé : le message ne peut pas partir pour le moment." })
  const full = withoutUnsubscribe(draft.message().text)
  return base({
    ...common,
    example: draft.intro,
    editable: "intro",
    tail: full.slice(draft.intro.length).trim(),
    info: draft.discountCents ? `Avec votre réduction de jours creux de ${formatEuros(draft.discountCents)}.` : undefined,
  })
}

/* ---------------------------------- Lecture ---------------------------------- */

async function flowProposals(c: FlowCompany, now: Date): Promise<Proposal[]> {
  const settings = await getFlowSettings(c.id)
  const out: Proposal[] = []
  const kinds: Array<"weather" | "followup"> = []
  if (settings.weatherEnabled) kinds.push("weather")
  if (settings.followupsEnabled) kinds.push("followup")
  for (const row of (await Promise.all(kinds.map((k) => listProposed(c.id, [k])))).flat()) {
    if (isProposalExpired(row.kind, row.payload, now, c.timezone)) {
      await expireProposal(c.id, row.id)
      continue
    }
    const name = row.recipientName?.trim() || "ce client"
    if (row.kind === "weather") {
      const date = String(row.payload.date ?? "")
      const time = String(row.payload.time ?? "")
      const what = row.payload.weather === "frost" ? "gel prévu" : "pluie forte prévue"
      out.push(
        base({
          key: `flow:${row.id}`,
          kind: "weather",
          title: `Proposer un autre créneau à ${name}`,
          why: `${what} ${dayText(date, c.timezone)} à ${time}`,
          example: weatherMessage({
            name,
            companyName: c.name,
            kind: row.payload.weather === "frost" ? "frost" : "rain",
            whenLabel: `${dayText(date, c.timezone)} à ${time}`,
            manageUrl: null,
            bookingUrl: bookingUrlOf(c),
          }).text,
        }),
      )
      continue
    }
    if (row.payload.rhythm === true) {
      out.push(await rhythmProposal(c, row, name, now))
      continue
    }
    const months = Number(row.payload.months)
    out.push(
      base({
        key: `flow:${row.id}`,
        kind: "followup",
        title: `Rappel pour ${name}`,
        why: row.payload.idle ? `pas revenu depuis ${months} mois` : `${String(row.payload.serviceName ?? "prestation")} : ${months} mois écoulés`,
        example: withoutUnsubscribe(followupDraft(c, row).message.text),
        editable: "text",
      }),
    )
  }
  return out
}

async function gapProposal(companyId: number, now: Date): Promise<Proposal | null> {
  const view = await getGapView(companyId, now)
  const p = view?.proposal
  if (!p) return null
  return base({
    key: `flow:${p.id}`,
    kind: "gap",
    title: `Offre jour creux du ${p.label}`,
    why: `il reste de la place le ${p.label}`,
    example: `${p.count} client${p.count > 1 ? "s" : ""}, par exemple : « ${p.example} »`,
    editable: "note",
  })
}

async function seasonProposal(c: FlowCompany, now: Date): Promise<Proposal | null> {
  const s = (await getFlowBrief(c.id, now))?.season
  if (!s) return null
  return base({
    key: `flow:${s.id}`,
    kind: "season",
    title: `Offre ${s.label} à vos anciens clients`,
    why: `${s.count} client${s.count > 1 ? "s" : ""} pas revenu${s.count > 1 ? "s" : ""} depuis plus de 2 mois`,
    season: { services: s.services, count: s.count, smsCount: s.smsCount, label: s.label, companyName: c.name, bookingUrl: bookingUrlOf(c) },
  })
}

type AutoRow = { id: number; type: "quote" | "thanks"; contact: string; name: string | null; payload: Record<string, unknown>; created: string | Date }

/** `only` : types encore actifs (la file des 20 n'est jamais occupée par une ligne arrêtée), ou une ligne précise. */
async function autoRows(companyId: number, only: { types?: string[]; id?: number } = {}): Promise<AutoRow[]> {
  const types = only.types ?? ["quote", "thanks"]
  if (types.length === 0) return []
  const res = await db.execute(sql`
    SELECT id, type, contact, recipient_name AS name, payload, created_at AS created FROM automation_sends
    WHERE "companyId" = ${companyId} AND status = 'proposed' AND type IN (${sql.join(types.map((t) => sql`${t}`), sql`, `)})
    ${only.id ? sql`AND id = ${only.id}` : sql``}
    ORDER BY id LIMIT 20`)
  return rowsOf<AutoRow>(res).map((r) => ({
    ...r,
    id: Number(r.id),
    payload: typeof r.payload === "string" ? (JSON.parse(r.payload) as Record<string, unknown>) : (r.payload ?? {}),
  }))
}

function autoExpired(row: AutoRow, now: Date, tz: string): boolean {
  if (row.type === "thanks") return !(now.getTime() <= Date.parse(String(row.payload.deadline)))
  return typeof row.payload.dueBy === "string" && todayInTz(now, tz) > row.payload.dueBy
}

/** Message d'origine d'une proposition de devis ou de remerciement (texte de la règle). */
async function autoDraft(c: FlowCompany, row: AutoRow) {
  const deps = realAutomationDeps()
  const body = (await getRules(c.id)).find((r) => r.type === row.type)?.body ?? null
  const unsubscribeUrl = deps.unsubscribeUrl(c.id, row.contact) ?? ""
  const vars = {
    prenom: firstNameOf(row.name),
    entreprise: c.name,
    prestation: "",
    lien: row.type === "quote" && typeof row.payload.token === "string" ? deps.quoteUrl(c, row.payload.token) : deps.bookingUrl(c),
  }
  const build = (text: string | null) => buildAutomationMessage({ type: row.type as AutomationType, body: text, vars, unsubscribeUrl })
  return { original: build(body), build }
}

/** Devis et remerciement à valider. Ligne arrêtée ou formule sans le droit : rien. */
async function automationProposals(c: FlowCompany, now: Date): Promise<Proposal[]> {
  if (!(await automationSchemaReady()) || !(await canUseFeature(c.id, AUTOMATIONS_FEATURE).catch(() => false))) return []
  const [asking, rules] = await Promise.all([askTypes(c.id), getRules(c.id)])
  const active = (["quote", "thanks"] as const).filter((t) => asking.has(t) || rules.some((r) => r.type === t && r.enabled))
  const out: Proposal[] = []
  for (const row of await autoRows(c.id, { types: active })) {
    if (autoExpired(row, now, c.timezone)) {
      await db.execute(sql`
        UPDATE automation_sends SET status = 'dismissed', reason = 'expired', updated_at = now()
        WHERE id = ${row.id} AND "companyId" = ${c.id} AND status = 'proposed'`)
      continue
    }
    const name = row.name?.trim() || "ce client"
    out.push(
      base({
        key: `auto:${row.id}`,
        kind: row.type,
        title: row.type === "quote" ? `Relancer le devis de ${name}` : `Remercier ${name}`,
        why: row.type === "quote" ? "devis envoyé, toujours sans réponse" : "visite terminée",
        example: withoutUnsubscribe((await autoDraft(c, row)).original.text),
        editable: "text",
      }),
    )
  }
  return out
}

type ReviewCandidate = { id: number; name: string | null; date: string }

/** Visites récentes sans demande d'avis ni réponse. */
async function reviewCandidates(c: FlowCompany, now: Date): Promise<ReviewCandidate[]> {
  if (!(await canUseFeature(c.id, "review_requests").catch(() => false))) return []
  if (!(await resolveTenantReviewLink(c.id).catch(() => null)) || !(await callsReady())) return []
  const ids = await recentReviewBookings(c.id, todayInTz(now, c.timezone))
  if (ids.length === 0) return []
  const answered = new Set((await flowAnswerDeps.answered(c.id, ids)).filter((r) => r.question === "review").map((r) => r.bookingId))
  const open = ids.filter((id) => !answered.has(id))
  if (open.length === 0) return []
  const res = await db.execute(sql`
    SELECT id, "customerName" AS name, date::text AS date FROM bookings
    WHERE "companyId" = ${c.id} AND id IN (${sql.join(open.map((id) => sql`${id}`), sql`, `)})
    ORDER BY date DESC, id DESC`)
  return rowsOf<ReviewCandidate>(res).map((r) => ({ ...r, id: Number(r.id) }))
}

async function reviewProposals(c: FlowCompany, now: Date): Promise<Proposal[]> {
  if ((await loadLines(c.id)).lines.reviews.state !== "ask") return []
  const today = todayInTz(now, c.timezone)
  return (await reviewCandidates(c, now)).map((b) =>
    base({
      key: `review:${b.id}`,
      kind: "review",
      title: `Demander un avis à ${b.name?.trim() || "ce client"}`,
      why: b.date === today ? "visite terminée aujourd'hui" : b.date === addDaysYmd(today, -1) ? "visite terminée hier" : `visite terminée ${dayText(b.date, c.timezone)}`,
    }),
  )
}

/** Toutes les propositions en attente. Une source illisible ne cache pas les autres. */
export async function listProposals(companyId: number, now: Date = new Date()): Promise<Proposal[]> {
  const company = await getFlowCompany(companyId)
  if (!company) return []
  const safe = async (run: () => Promise<Proposal[]>): Promise<Proposal[]> => {
    try {
      return await run()
    } catch {
      console.error("[flow] proposals_read_error", { companyId })
      return []
    }
  }
  const groups = await Promise.all([
    safe(async () => [await gapProposal(companyId, now)].filter((p): p is Proposal => p !== null)),
    safe(() => flowProposals(company, now)),
    safe(() => reviewProposals(company, now)),
    safe(() => automationProposals(company, now)),
    safe(async () => [await seasonProposal(company, now)].filter((p): p is Proposal => p !== null)),
  ])
  const all = groups.flat()
  if (all.length < 2) return all
  // L153 : la pluie reste en tête, puis ce qui a réellement rapporté ; sans données, l'ordre ne change pas.
  const earned = await loadResultCounts(companyId, now).catch(() => null)
  const cents = (earned?.followupCents ?? 0) + (earned?.gapCents ?? 0)
  return rankByYield(all, (p) => (p.kind === "weather" ? Infinity : p.kind === "followup" || p.kind === "gap" ? cents : 0))
}

/* ----------------------------------- Gestes ----------------------------------- */

export type SendInput = { text?: unknown; serviceId?: unknown; discount?: unknown }

async function sendFlow(companyId: number, row: FlowMessageRow, input: SendInput, now: Date): Promise<ProposalResult> {
  const company = await getFlowCompany(companyId)
  if (!company || row.status !== "proposed") return GONE
  const text = typeof input.text === "string" ? input.text.trim() : ""
  if (row.kind === "gap_offer") {
    if (text.length > MAX_NOTE_LENGTH) return TOO_LONG
    if (text && !(await noteFits(company, row, text, now))) return TOO_LONG
    const r = await launchGapOffer(companyId, row.id, now, Infinity, text || null)
    return { ok: r.ok, message: r.message }
  }
  if (row.kind === "season_offer") {
    return sendSeasonOffer(companyId, row.id, Number(input.serviceId), typeof input.discount === "string" ? input.discount : "", now)
  }
  if (row.kind !== "weather" && row.kind !== "followup") return GONE
  if (row.kind === "followup" && row.payload.rhythm === true) {
    let custom: string | null = null
    if (text) {
      // Mesuré sur la relance telle qu'elle part maintenant : l'accroche du pro ne coûte aucun SMS de plus.
      const draft = await rhythmPreview(company, row, now)
      if (draft && text !== draft.intro) {
        if (text.length > MAX_BODY_LENGTH || smsSegments(draft.message(text).text) > smsSegments(draft.message().text)) return TOO_LONG
        custom = text
      }
    }
    await db.execute(sql`
      UPDATE flow_messages SET payload = payload || ${JSON.stringify({ customIntro: custom })}::jsonb, updated_at = now()
      WHERE id = ${row.id} AND "companyId" = ${companyId} AND status = 'proposed' AND kind = 'followup'`)
  } else if (row.kind === "followup") {
    const { message, unsubscribeUrl } = followupDraft(company, row)
    const original = withoutUnsubscribe(message.text)
    const custom = text && text !== original ? text : null
    if (custom) {
      if (custom.length > MAX_BODY_LENGTH) return TOO_LONG
      const full = `${custom.replace(/[.\s]+$/, "")}. Ne plus recevoir : ${unsubscribeUrl}`
      if (smsSegments(full) > smsSegments(message.text)) return TOO_LONG
    }
    // Écrit même vide : un texte modifié puis abandonné ne repart jamais.
    await db.execute(sql`
      UPDATE flow_messages SET payload = payload || ${JSON.stringify({ customText: custom })}::jsonb, updated_at = now()
      WHERE id = ${row.id} AND "companyId" = ${companyId} AND status = 'proposed' AND kind = 'followup'`)
  }
  return answerProposal(companyId, row.id, true, now)
}

/** Le mot ajouté tient-il dans le même nombre de SMS que l'offre d'origine, chez chaque destinataire joignable par SMS ? */
async function noteFits(c: FlowCompany, row: FlowMessageRow, note: string, now: Date): Promise<boolean> {
  const date = String(row.payload.date ?? "")
  const day = (await loadGapAgenda(c.id, c.timezone, now, date, date)).days[0]
  if (!day) return true
  const planned = await planRecipients(c.id, c.timezone, date, day.places, await getGapSettings(c.id), now)
  const dayLabel = gapDayWord(date, todayInTz(now, c.timezone), c.timezone)
  return planned.every((r) => {
    const input = {
      name: r.habit.name,
      companyName: c.name,
      serviceName: r.serviceName,
      vehicleLabel: r.habit.vehicleLabel,
      priceCents: r.priceCents,
      finalCents: r.offer.finalCents,
      dayLabel,
      times: r.slots.slice(0, 2),
      // Même lien qu'à l'envoi ; le code promo n'existe pas encore, seul sa longueur compte ici.
      bookingUrl: buildGapLink(bookingUrlOf(c), {
        serviceId: r.habit.serviceId,
        vehicleTypeId: r.habit.vehicleTypeId,
        date,
        code: codeFromBytes(new Uint8Array(16)),
      }),
      unsubscribeUrl: buildFlowUnsubscribeUrl(c.id, r.habit.contact) ?? "",
    }
    return smsSegments(gapMessage({ ...input, note }).text) <= smsSegments(gapMessage(input).text)
  })
}

async function sendAuto(companyId: number, id: number, input: SendInput, now: Date): Promise<ProposalResult> {
  const company = await getFlowCompany(companyId)
  const row = (await autoRows(companyId, { id })).find((r) => r.id === id)
  if (!company || !row) return GONE
  if ((await loadLines(companyId)).lines[row.type].state === "off") return { ok: false, message: "Cette ligne est arrêtée dans vos réglages." }
  if (autoExpired(row, now, company.timezone)) return GONE
  let body: string | null = null
  const text = typeof input.text === "string" ? input.text.trim() : ""
  if (text) {
    const { original, build } = await autoDraft(company, row)
    // Comparé avant tout contrôle : un message d'origine long, non modifié, doit pouvoir partir.
    if (text !== withoutUnsubscribe(original.text).trim()) {
      const clean = sanitizeBody(text)
      if (!clean.ok) return TOO_LONG
      if (clean.body) {
        if (smsSegments(toGsmFriendly(build(clean.body).text)) > smsSegments(original.text)) return TOO_LONG
        body = clean.body
      }
    }
  }
  const r = await approveAutomation(realAutomationDeps(), company, id, body, now)
  if (r.ok) return { ok: true, message: r.queued ? "C'est noté : le message partira à partir de 9 h." : "Message envoyé" }
  if (r.reason === "paused") return { ok: false, message: "Flow est en pause : rien n'est envoyé." }
  return r.reason === "gone" ? GONE : { ok: false, message: "Message non envoyé : il n'est plus d'actualité ou l'envoi a échoué." }
}

export async function sendProposal(companyId: number, key: unknown, input: SendInput = {}, now: Date = new Date()): Promise<ProposalResult> {
  const k = parseProposalKey(key)
  if (!k) return GONE
  if (k.source === "auto") return sendAuto(companyId, k.id, input, now)
  if (k.source === "review") {
    const company = await getFlowCompany(companyId)
    if (!company || !(await reviewCandidates(company, now)).some((b) => b.id === k.id)) return GONE
    if ((await loadLines(companyId)).paused) return { ok: false, message: "Flow est en pause : rien n'est envoyé." }
    const result = await requestReviewNow(companyId, k.id)
    return result === "sent" ? { ok: true, message: "Demande d'avis envoyée" } : { ok: false, message: "La demande d'avis n'a pas pu partir." }
  }
  const row = await getFlowMessage(companyId, k.id)
  return row ? sendFlow(companyId, row, input, now) : GONE
}

/** « Pas cette fois » / « Ignorer ». */
export async function ignoreProposal(companyId: number, key: unknown, now: Date = new Date()): Promise<ProposalResult> {
  const k = parseProposalKey(key)
  if (!k) return GONE
  if (k.source === "auto") {
    const res = await db.execute(sql`
      UPDATE automation_sends SET status = 'dismissed', reason = 'declined', updated_at = now()
      WHERE id = ${k.id} AND "companyId" = ${companyId} AND status = 'proposed' RETURNING id`)
    return rowsOf(res).length > 0 ? { ok: true } : GONE
  }
  if (k.source === "review") {
    const company = await getFlowCompany(companyId)
    if (!company || !(await reviewCandidates(company, now)).some((b) => b.id === k.id)) return GONE
    // Noté « non » en automatique : ne compte pas dans la série qui rend une réponse automatique.
    const id = await flowAnswerDeps.claimAnswer(companyId, k.id, "review", "no", { note: null, auto: true })
    if (id != null) await flowAnswerDeps.setOutcome(companyId, id, "auto:none")
    return { ok: true }
  }
  const row = await getFlowMessage(companyId, k.id)
  if (!row) return GONE
  if (row.kind === "gap_offer") {
    const r = await declineGapOffer(companyId, row.id)
    return { ok: r.ok, message: r.message }
  }
  return (await dismissProposal(companyId, row.id)) ? { ok: true } : GONE
}
