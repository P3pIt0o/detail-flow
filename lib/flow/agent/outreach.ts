import "server-only"

/**
 * L137 — prospection par e-mail au nom du pro.
 *
 * Rien ne part sans « Flow s'en occupe » ou un geste du pro (`approved`). Au
 * moment d'envoyer, sous verrou (entreprise puis adresse) : plafonds, liste
 * COMMUNE de désinscription, un seul expéditeur par adresse sur 30 jours, état
 * du prospect. Une ligne « sending » n'est jamais renvoyée (pas de doublon).
 * Toutes les requêtes d'une entreprise filtrent par `companyId` ; seule la
 * vérification « autre expéditeur » lit par empreinte d'adresse.
 */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { outreachFromAddress } from "@/lib/brand"
import { sendEmail, type SendResult } from "@/lib/email/send"
import { canUseFeature } from "@/lib/licensing/enforce"
import { isValidNotificationEmail } from "@/lib/notifications/runtime"
import { localClock } from "@/lib/flow/calls"
import { addDaysYmd } from "@/lib/flow/automation/rules"
import { rowsOf } from "@/lib/flow/automation/store"
import { emailHash, isBusinessAddress } from "./outreach-rules"
import { outreachUnsubscribeUrl } from "./outreach-unsubscribe"
import { findBusinessEmail } from "./site-reader"
import { getAgentSettings } from "./settings-store"
import { markExecuted, markOutcome } from "./plan-store"
import { getAgentPack, type MissionAnswer } from "./pack"
import { isAnswer } from "./missions"

/** Plafond mensuel par entreprise, relances comprises : 10 par jour (fiche) × 30 jours ; aucun coût de rédaction (textes du pack). */
export const OUTREACH_MONTHLY_CAP = 300
export const FOLLOW_UP_AFTER_DAYS = 5
export const OTHER_SENDER_QUIET_DAYS = 30
const PREPARE_BATCH = 10

type Env = Record<string, string | undefined>
export type OutreachMail = { to: string; subject: string; html: string; fromName: string; fromAddress: string; replyTo: string }
export type OutreachDeps = {
  env: Env
  findEmail: (website: string) => Promise<string | null>
  send: (mail: OutreachMail) => Promise<SendResult>
}
const realDeps = (): OutreachDeps => ({ env: process.env, findEmail: (w) => findBusinessEmail(w), send: sendEmail })

export async function recordPlatformOptOut(hash: string): Promise<void> {
  await db.execute(sql`INSERT INTO flow_outreach_opt_outs (email_hash) VALUES (${hash}) ON CONFLICT (email_hash) DO NOTHING`)
}

async function isOptedOut(exec: Pick<typeof db, "execute">, hash: string): Promise<boolean> {
  return rowsOf(await exec.execute(sql`SELECT 1 FROM flow_outreach_opt_outs WHERE email_hash = ${hash}`)).length > 0
}

async function isClient(exec: Pick<typeof db, "execute">, companyId: number, email: string): Promise<boolean> {
  return rowsOf(await exec.execute(sql`SELECT 1 FROM bookings WHERE "companyId" = ${companyId} AND lower(trim("customerEmail")) = ${email} LIMIT 1`)).length > 0
}

/** Cherche l'adresse d'entreprise de nouveaux prospects de la catégorie et prépare leur e-mail. */
export async function prepareOutreach(
  companyId: number,
  action: { planId: number; angle: string; category: string },
  now: Date,
  deps: OutreachDeps = realDeps(),
  deadline = Number.POSITIVE_INFINITY,
): Promise<number> {
  const { modes } = await getAgentSettings(companyId, true)
  if (modes.prospecting === "off") return 0
  const leads = rowsOf<{ id: number; website: string }>(
    await db.execute(sql`
      SELECT l.id, l."sourceMetadata"->>'website' AS website FROM leads l
      WHERE l."companyId" = ${companyId} AND l.source = 'FLOW' AND l.status = 'NEW' AND l."contactedAt" IS NULL
        AND l."sourceMetadata"->>'category' = ${action.category} AND coalesce(l."sourceMetadata"->>'website', '') <> ''
        AND NOT EXISTS (SELECT 1 FROM flow_outreach o WHERE o."companyId" = ${companyId} AND o."leadId" = l.id)
      ORDER BY l.id LIMIT ${PREPARE_BATCH}`),
  )
  let ready = 0
  for (const lead of leads) {
    if (Date.now() > deadline) break
    const found = (await deps.findEmail(lead.website).catch(() => null))?.trim().toLowerCase() ?? null
    // Revérifié ici : seule une adresse générique au domaine du site est acceptée.
    const email = found && isBusinessAddress(found, lead.website.replace(/^http:/i, "https:")) ? found : null
    const hash = email ? emailHash(email) : null
    const usable = !!email && !(await isOptedOut(db, hash!)) && !(await isClient(db, companyId, email))
    const res = await db.execute(sql`
      INSERT INTO flow_outreach ("companyId", "leadId", "planId", angle, email, email_hash, step, status, created_at)
      VALUES (${companyId}, ${lead.id}, ${action.planId}, ${action.angle}, ${usable ? email : null}, ${usable ? hash : null}, 1,
        ${usable ? "pending" : "no_address"}, ${now.toISOString()})
      ON CONFLICT ("companyId", "leadId", step) DO NOTHING RETURNING id`)
    if (usable && rowsOf(res).length) ready++
  }
  return ready
}

/**
 * Un premier e-mail non approuvé ne vit que le temps de son plan validé (`livePlanId`, null : aucun).
 * La ligne est supprimée : le prospect pourra être préparé à nouveau. Ce que le pro a approuvé reste.
 */
export async function dropStaleFirstEmails(companyId: number, livePlanId: number | null): Promise<void> {
  await db.execute(sql`
    DELETE FROM flow_outreach WHERE "companyId" = ${companyId} AND step = 1 AND status = 'pending' AND NOT approved
      AND "planId" IS DISTINCT FROM ${livePlanId}::int`)
}

/** Reste-t-il un prospect de ces catégories à contacter (e-mail en attente compris) ? */
export async function hasUsableLead(companyId: number, categories: string[]): Promise<boolean> {
  if (!categories.length) return false
  const res = await db.execute(sql`
    SELECT 1 FROM leads l
    WHERE l."companyId" = ${companyId} AND l.source = 'FLOW' AND l.status = 'NEW' AND l."contactedAt" IS NULL
      AND l."sourceMetadata"->>'category' IN (${sql.join(categories.map((c) => sql`${c}`), sql`, `)})
      AND coalesce(l."sourceMetadata"->>'website', '') <> ''
      AND NOT EXISTS (SELECT 1 FROM flow_outreach o WHERE o."companyId" = ${companyId} AND o."leadId" = l.id AND o.status <> 'pending')
    LIMIT 1`)
  return rowsOf(res).length > 0
}

/** Vrai si l'adresse e-mail de l'entreprise permet d'envoyer (sinon rien ne part). */
export async function canSendOutreach(companyId: number): Promise<boolean> {
  return (await loadSender(companyId)) !== null
}

/** Geste du pro « Envoyer ces e-mails » (relance à J+5 comprise). */
export async function approveOutreach(companyId: number, planId: number): Promise<number> {
  const res = await db.execute(sql`
    UPDATE flow_outreach SET approved = true WHERE "companyId" = ${companyId} AND ("planId" = ${planId} OR (step = 2 AND created_at > now() - interval '14 days')) AND status = 'pending' AND NOT approved
    RETURNING id`)
  return rowsOf(res).length
}

export type OutreachRow = {
  id: number
  leadId: number
  planId: number | null
  name: string
  email: string
  step: number
  status: string
  approved: boolean
  sentAt: Date | null
  repliedAt: Date | null
  /** Statut du prospect au CRM : la relance ne part que s'il est resté « Contacté ». */
  leadStatus: string
}

export async function listOutreach(companyId: number): Promise<OutreachRow[]> {
  const res = await db.execute(sql`
    SELECT o.id, o."leadId" AS lead_id, o."planId" AS plan_id, l."contactName" AS name, o.email, o.step, o.status, o.approved, o.sent_at, o.replied_at, l.status AS lead_status
    FROM flow_outreach o JOIN leads l ON l.id = o."leadId" AND l."companyId" = ${companyId}
    WHERE o."companyId" = ${companyId} AND o.status <> 'no_address' ORDER BY o.id DESC LIMIT 200`)
  return rowsOf<{ id: number; lead_id: number; plan_id: number | null; name: string; email: string; step: number; status: string; approved: boolean; sent_at: string | null; replied_at: string | null; lead_status: string }>(res).map((r) => ({
    leadStatus: r.lead_status,
    id: Number(r.id),
    leadId: Number(r.lead_id),
    planId: r.plan_id == null ? null : Number(r.plan_id),
    name: r.name,
    email: r.email,
    step: Number(r.step),
    status: r.status,
    approved: r.approved,
    sentAt: r.sent_at ? new Date(r.sent_at) : null,
    repliedAt: r.replied_at ? new Date(r.replied_at) : null,
  }))
}

/**
 * Relances prévues d'ici demain, ou en attente d'envoi : TOUTES sont annoncées, pour que le pro
 * puisse signaler une réponse (Flow ne lit pas sa boîte). `today` : date locale de l'entreprise.
 */
export function dueFollowUps(rows: OutreachRow[], today: string, timezone: string, auto: boolean): Array<{ id: number; name: string }> {
  const limit = addDaysYmd(today, 1)
  const second = new Map(rows.filter((o) => o.step === 2).map((o) => [o.leadId, o]))
  // Peut-elle encore partir ? Pas déjà traitée, et approuvée ou « Flow s'en occupe ».
  const canLeave = (first: OutreachRow) => {
    const next = second.get(first.leadId)
    return (!next || next.status === "pending") && (auto || (next ?? first).approved)
  }
  return rows
    .filter((o) => o.step === 1 && o.status === "sent" && !o.repliedAt && o.leadStatus === "CONTACTED" && canLeave(o) && o.sentAt)
    .filter((o) => addDaysYmd(localClock(o.sentAt!, timezone).date, FOLLOW_UP_AFTER_DAYS) <= limit)
    .map((o) => ({ id: o.id, name: o.name }))
}

/** « Il m'a répondu » : plus aucune relance pour ce prospect, résultat noté au plan. */
export async function markReplied(companyId: number, outreachId: number, now: Date): Promise<boolean> {
  const row = rowsOf<{ lead_id: number; plan_id: number | null; angle: string }>(
    await db.execute(sql`SELECT "leadId" AS lead_id, "planId" AS plan_id, angle FROM flow_outreach WHERE id = ${outreachId} AND "companyId" = ${companyId}`),
  )[0]
  if (!row) return false
  await db.execute(sql`
    UPDATE flow_outreach SET replied_at = coalesce(replied_at, ${now.toISOString()}),
      status = CASE WHEN status = 'pending' THEN 'dismissed' ELSE status END
    WHERE "companyId" = ${companyId} AND "leadId" = ${row.lead_id}`)
  if (row.plan_id != null) await markOutcome(companyId, Number(row.plan_id), row.angle, "reply")
  return true
}

/**
 * L147 — réponse du prospect notée par le pro en une touche. Toute réponse stoppe la relance
 * (`markReplied`) ; « pas intéressé » passe le prospect à « Perdu » seulement s'il est encore « Contacté ».
 */
export async function markAnswer(companyId: number, outreachId: number, answer: MissionAnswer, now: Date): Promise<boolean> {
  if (!isAnswer(answer)) return false
  const row = rowsOf<{ lead_id: number }>(
    await db.execute(sql`SELECT "leadId" AS lead_id FROM flow_outreach WHERE id = ${outreachId} AND "companyId" = ${companyId} AND status = 'sent'`),
  )[0]
  if (!row) return false
  // Colonne d'abord : si la migration manque, rien d'autre n'est modifié.
  await db.execute(sql`UPDATE flow_outreach SET answer = ${answer} WHERE "companyId" = ${companyId} AND "leadId" = ${row.lead_id}`)
  if (!(await markReplied(companyId, outreachId, now))) return false
  if (answer === "not_interested") {
    await db.execute(sql`
      UPDATE leads SET status = 'LOST', "lostAt" = ${now.toISOString()}, "updatedAt" = ${now.toISOString()}
      WHERE id = ${row.lead_id} AND "companyId" = ${companyId} AND status = 'CONTACTED'`)
  }
  return true
}

/** « Passer » : un prospect sans e-mail écarté par le pro passe à « Perdu » (seulement s'il est encore « Nouveau »). */
export async function passProspect(companyId: number, leadId: number, now: Date): Promise<boolean> {
  const r = await db.execute(sql`
    UPDATE leads SET status = 'LOST', "lostAt" = ${now.toISOString()}, "updatedAt" = ${now.toISOString()}
    WHERE id = ${leadId} AND "companyId" = ${companyId} AND source = 'FLOW' AND status = 'NEW' RETURNING id`)
  return rowsOf<{ id: number }>(r).length > 0
}

/** Rendez-vous et clients notés au CRM → résultats des actions du plan. */
export async function syncOutcomes(companyId: number): Promise<void> {
  const res = await db.execute(sql`
    SELECT DISTINCT o."planId" AS plan_id, o.angle, l.status FROM flow_outreach o
    JOIN leads l ON l.id = o."leadId" AND l."companyId" = ${companyId}
    WHERE o."companyId" = ${companyId} AND o."planId" IS NOT NULL AND o.sent_at IS NOT NULL AND l.status IN ('APPOINTMENT_BOOKED', 'CLIENT')`)
  for (const r of rowsOf<{ plan_id: number; angle: string; status: string }>(res)) {
    await markOutcome(companyId, Number(r.plan_id), r.angle, r.status === "CLIENT" ? "client" : "meeting")
  }
}

/** E-mails de prospection : du lundi au vendredi, de 9 h à 18 h (heure de l'entreprise). */
export function inOutreachHours(now: Date, timezone: string): { open: boolean; date: string } {
  const c = localClock(now, timezone)
  const weekday = new Date(`${c.date}T12:00:00Z`).getUTCDay()
  return { open: weekday >= 1 && weekday <= 5 && c.minutes >= 9 * 60 && c.minutes < 18 * 60, date: c.date }
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** E-mail de prospection : textes du pack, identité de l'expéditeur et désinscription. */
export function renderOutreach(
  input: { business: string; address: string | null; city: string | null; angle: string; step: number },
  unsubscribeUrl: string,
): { subject: string; html: string } {
  const pack = getAgentPack()
  const angle = pack.angles.find((a) => a.key === input.angle)
  const { subject, lines } = pack.outreach({ business: input.business, city: input.city, pitch: angle?.pitch ?? "", followUp: input.step === 2 })
  const body = lines.map((l) => `<p style="font-size:15px;line-height:1.6;margin:0 0 12px;">${escapeHtml(l)}</p>`).join("")
  const sender = [input.business, input.address].filter(Boolean).map((s) => escapeHtml(s!)).join(" — ")
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;max-width:520px;">${body}<p style="font-size:12px;color:#64748b;margin:24px 0 0;">${sender}<br><a href="${escapeHtml(unsubscribeUrl)}" style="color:#64748b;">Ne plus recevoir de proposition</a></p></div>`
  return { subject, html }
}

type Sender = { business: string; email: string; address: string | null; city: string | null; timezone: string }

async function loadSender(companyId: number): Promise<Sender | null> {
  const r = rowsOf<{ name: string; business: string | null; email: string | null; address: string | null; city: string | null; timezone: string | null }>(
    await db.execute(sql`
      SELECT c.name, c.city, c.timezone, s."businessName" AS business, s."businessEmail" AS email, s."businessAddress" AS address
      FROM companies c LEFT JOIN settings s ON s."companyId" = c.id WHERE c.id = ${companyId} LIMIT 1`),
  )[0]
  const email = (r?.email ?? "").trim()
  // Sans adresse du pro, les réponses n'arriveraient nulle part : rien ne part.
  if (!r || !isValidNotificationEmail(email)) return null
  return { business: r.business?.trim() || r.name, email, address: r.address?.trim() || null, city: r.city, timezone: r.timezone || "Europe/Paris" }
}

type Pending = { id: number; lead_id: number; plan_id: number | null; angle: string; email: string; email_hash: string; step: number }

/** Prend UN e-mail sous verrou : "ok" (à envoyer), "cap" (plafond atteint), "skip". */
async function claim(companyId: number, row: Pending, today: string, perDay: number): Promise<"ok" | "cap" | "skip"> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(1137, ${companyId})`)
    await tx.execute(sql`SELECT pg_advisory_xact_lock(1138, hashtext(${row.email_hash}))`)
    const [n] = rowsOf<{ day: number; month: number }>(
      await tx.execute(sql`
        SELECT count(*) FILTER (WHERE sent_day = ${today})::int AS day,
          count(*) FILTER (WHERE to_char(sent_day, 'YYYY-MM') = ${today.slice(0, 7)})::int AS month
        FROM flow_outreach WHERE "companyId" = ${companyId} AND status IN ('sending', 'sent')`),
    )
    if (Number(n.day) >= perDay || Number(n.month) >= OUTREACH_MONTHLY_CAP) return "cap"
    const dismiss = async (reason: string) => {
      await tx.execute(sql`UPDATE flow_outreach SET status = 'dismissed', reason = ${reason} WHERE id = ${row.id} AND "companyId" = ${companyId} AND status = 'pending'`)
      return "skip" as const
    }
    if (await isOptedOut(tx, row.email_hash)) return dismiss("opted_out")
    if (await isClient(tx, companyId, row.email)) return dismiss("client")
    const other = await tx.execute(sql`
      SELECT 1 FROM flow_outreach WHERE email_hash = ${row.email_hash} AND "companyId" <> ${companyId}
        AND status IN ('sending', 'sent') AND sent_day > ${addDaysYmd(today, -OTHER_SENDER_QUIET_DAYS)} LIMIT 1`)
    if (rowsOf(other).length) return dismiss("other_sender")
    // Même adresse sur deux fiches de l'entreprise : une seule séquence.
    const twin = await tx.execute(sql`
      SELECT 1 FROM flow_outreach WHERE "companyId" = ${companyId} AND email_hash = ${row.email_hash} AND "leadId" <> ${row.lead_id}
        AND status IN ('sending', 'sent') LIMIT 1`)
    if (rowsOf(twin).length) return dismiss("duplicate")
    const lead = rowsOf<{ status: string; contacted: boolean }>(
      await tx.execute(sql`SELECT status, "contactedAt" IS NOT NULL AS contacted FROM leads WHERE id = ${row.lead_id} AND "companyId" = ${companyId}`),
    )[0]
    // Premier e-mail : prospect neuf. Relance : toujours « Contacté » (tout autre statut = arrêt).
    const fits = Number(row.step) === 1 ? lead?.status === "NEW" && !lead.contacted : lead?.status === "CONTACTED"
    if (!fits) return dismiss("lead_changed")
    const res = await tx.execute(sql`
      UPDATE flow_outreach SET status = 'sending', sent_day = ${today}
      WHERE id = ${row.id} AND "companyId" = ${companyId} AND status = 'pending' RETURNING id`)
    return rowsOf(res).length ? "ok" : "skip"
  })
}

/** Envoie les e-mails dus d'UNE entreprise (relances d'abord). Renvoie le nombre parti. */
export async function runCompanyOutreach(
  companyId: number,
  now: Date,
  deps: OutreachDeps = realDeps(),
  deadline = Number.POSITIVE_INFINITY,
): Promise<number> {
  const from = outreachFromAddress(deps.env)
  if (!from) return 0
  const settings = await getAgentSettings(companyId, true)
  if (settings.paused || settings.modes.prospecting === "off") return 0
  if (!(await canUseFeature(companyId, "flow").catch(() => false))) return 0
  const sender = await loadSender(companyId)
  if (!sender) return 0
  const hours = inOutreachHours(now, sender.timezone)
  if (!hours.open) return 0
  const auto = settings.modes.prospecting === "auto"

  // Relance unique à J+5, sauf réponse signalée (la contrainte d'unicité interdit une 2e relance).
  // Toujours « à confirmer » par le pro (même en mode « Flow s'en occupe ») : Flow ne voit pas les réponses.
  await db.execute(sql`
    INSERT INTO flow_outreach ("companyId", "leadId", "planId", angle, email, email_hash, step, status, approved, created_at)
    SELECT "companyId", "leadId", "planId", angle, email, email_hash, 2, 'pending', false, ${now.toISOString()}
    FROM flow_outreach
    WHERE "companyId" = ${companyId} AND step = 1 AND status = 'sent' AND replied_at IS NULL
      AND sent_day <= ${addDaysYmd(hours.date, -FOLLOW_UP_AFTER_DAYS)}
      AND EXISTS (SELECT 1 FROM leads l WHERE l.id = flow_outreach."leadId" AND l."companyId" = ${companyId} AND l.status = 'CONTACTED')
    ON CONFLICT ("companyId", "leadId", step) DO NOTHING`)

  const pending = rowsOf<Pending>(
    await db.execute(sql`
      SELECT id, "leadId" AS lead_id, "planId" AS plan_id, angle, email, email_hash, step FROM flow_outreach
      WHERE "companyId" = ${companyId} AND status = 'pending' ${auto ? sql`AND (step = 1 OR approved)` : sql`AND approved`}
      ORDER BY step DESC, id LIMIT 30`),
  )
  let sent = 0
  for (const row of pending) {
    if (Date.now() > deadline) break
    const url = outreachUnsubscribeUrl(row.email_hash, deps.env)
    if (!url) return sent
    const claimed = await claim(companyId, row, hours.date, settings.knobs.perDay)
    if (claimed === "cap") break
    if (claimed !== "ok") continue
    const mail = renderOutreach({ ...sender, angle: row.angle, step: Number(row.step) }, url)
    const r = await deps
      .send({ to: row.email, ...mail, fromName: sender.business, fromAddress: from, replyTo: sender.email })
      .catch((): SendResult => ({ ok: false }))
    await db.execute(sql`
      UPDATE flow_outreach SET status = ${r.ok ? "sent" : "failed"}, sent_at = ${r.ok ? now.toISOString() : null}
      WHERE id = ${row.id} AND "companyId" = ${companyId}`)
    if (!r.ok) continue
    sent++
    if (Number(row.step) === 1) {
      await db.execute(sql`
        UPDATE leads SET status = 'CONTACTED', "contactedAt" = ${now.toISOString()}, "nextFollowUpAt" = NULL, "updatedAt" = ${now.toISOString()}
        WHERE id = ${row.lead_id} AND "companyId" = ${companyId} AND status = 'NEW'`)
    }
    if (row.plan_id != null) await markExecuted(companyId, Number(row.plan_id), row.angle, now)
  }
  return sent
}
