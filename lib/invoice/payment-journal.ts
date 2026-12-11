/**
 * L107 — Journal des encaissements : une écriture par paiement, numérotée par
 * entreprise et chaînée par SHA-256, avec clôtures jour / mois / année posées au
 * premier encaissement ou à l'export suivant la période (pas de cron).
 * Aucune fonction de ce module ne modifie ni ne supprime une écriture.
 * Limite connue : sans signature à clé, un accès direct à la base pourrait
 * recalculer toute la chaîne.
 */
import { createHash } from "node:crypto"
import { asc, desc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { paymentJournal, paymentJournalClosures, settings } from "@/lib/db/schema"

export const GENESIS_HASH = "0".repeat(64)

export type JournalPayment = {
  companyId: number
  paymentId: number
  invoiceId: number
  invoiceNumber: string | null
  amountCents: number
  currencyCode: string | null
  method: string
  paidAt: string
  /** Horodatage ISO de l'enregistrement (stocké en texte : empreinte stable). */
  recordedAt: string
}
export type JournalEntry = JournalPayment & { seq: number; prevHash: string; hash: string }

export type PeriodType = "day" | "month" | "year"
export type JournalClosure = {
  companyId: number
  periodType: string
  period: string
  entryCount: number
  totalCents: number
  lastSeq: number
  lastHash: string
  hash: string
  createdAt: string
}

const sha256 = (values: unknown[]) => createHash("sha256").update(JSON.stringify(values)).digest("hex")

const entryHash = (e: Omit<JournalEntry, "hash">) =>
  sha256([e.companyId, e.seq, e.paymentId, e.invoiceId, e.invoiceNumber, e.amountCents, e.currencyCode, e.method, e.paidAt, e.recordedAt, e.prevHash])

const closureHash = (c: Omit<JournalClosure, "hash">) =>
  sha256([c.companyId, c.periodType, c.period, c.entryCount, c.totalCents, c.lastSeq, c.lastHash, c.createdAt])

export function chainEntry(previous: Pick<JournalEntry, "seq" | "hash"> | null, payment: JournalPayment): JournalEntry {
  const entry = { ...payment, seq: (previous?.seq ?? 0) + 1, prevHash: previous?.hash ?? GENESIS_HASH }
  return { ...entry, hash: entryHash(entry) }
}

// Heure de Paris (identique en Suisse).
const parisDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" })

export function periodKeys(isoDate: string): Record<PeriodType, string> {
  const day = parisDay.format(new Date(isoDate))
  return { day, month: day.slice(0, 7), year: day.slice(0, 4) }
}

/** Clôtures manquantes pour les périodes TERMINÉES qui contiennent des écritures. */
export function closuresToCreate(entries: JournalEntry[], existing: JournalClosure[], now: string): JournalClosure[] {
  const current = periodKeys(now)
  const done = new Set(existing.map((c) => `${c.periodType}:${c.period}`))
  const created: JournalClosure[] = []
  for (const periodType of ["day", "month", "year"] as const) {
    const byPeriod = new Map<string, JournalEntry[]>()
    for (const e of entries) {
      const period = periodKeys(e.recordedAt)[periodType]
      if (period >= current[periodType] || done.has(`${periodType}:${period}`)) continue
      byPeriod.set(period, [...(byPeriod.get(period) ?? []), e])
    }
    for (const [period, rows] of byPeriod) {
      const last = rows[rows.length - 1]
      const closure = {
        companyId: last.companyId,
        periodType,
        period,
        entryCount: rows.length,
        totalCents: rows.reduce((sum, r) => sum + r.amountCents, 0),
        lastSeq: last.seq,
        lastHash: last.hash,
        createdAt: now,
      }
      created.push({ ...closure, hash: closureHash(closure) })
    }
  }
  return created
}

/** Contrôle de la chaîne (écritures triées par numéro) et des clôtures. */
export function verifyJournal(entries: JournalEntry[], closures: JournalClosure[]): { ok: true } | { ok: false; error: string } {
  let previous = GENESIS_HASH
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    if (e.seq !== i + 1 || e.prevHash !== previous || e.hash !== entryHash(e)) {
      return { ok: false, error: `écriture ${e.seq}` }
    }
    previous = e.hash
  }
  for (const c of closures) {
    if (c.hash !== closureHash(c) || entries[c.lastSeq - 1]?.hash !== c.lastHash) {
      return { ok: false, error: `clôture ${c.periodType} ${c.period}` }
    }
  }
  return { ok: true }
}

function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v)
  // Neutralise les formules de tableur (texte saisi par un utilisateur).
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function buildJournalCsv(entries: JournalEntry[], closures: JournalClosure[]): string {
  const check = verifyJournal(entries, closures)
  const rows: unknown[][] = [
    ["Numéro", "Enregistré le", "Date du paiement", "Facture", "Montant (centimes)", "Devise", "Moyen", "Empreinte précédente", "Empreinte"],
    ...entries.map((e) => [e.seq, e.recordedAt, e.paidAt, e.invoiceNumber, e.amountCents, e.currencyCode, e.method, e.prevHash, e.hash]),
    [],
    ["Clôture", "Période", "Nombre", "Total (centimes)", "Dernier numéro", "Dernière empreinte", "Posée le", "Empreinte"],
    ...closures.map((c) => [c.periodType, c.period, c.entryCount, c.totalCents, c.lastSeq, c.lastHash, c.createdAt, c.hash]),
    [],
    ["Empreinte finale", entries.at(-1)?.hash ?? GENESIS_HASH],
    ["Contrôle de la chaîne", check.ok ? "OK" : `ALTÉRÉ (${check.error})`],
  ]
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n")
}

/* -------------------------------------------------------------------------- */
/*  Base de données (toujours filtrée par companyId)                          */
/* -------------------------------------------------------------------------- */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Verrou par entreprise : deux écritures simultanées ne prennent jamais le même numéro. */
async function lockJournal(tx: Tx, companyId: number) {
  await tx.select({ id: settings.id }).from(settings).where(eq(settings.companyId, companyId)).limit(1).for("update")
}

async function readJournal(tx: Tx, companyId: number) {
  const entries = await tx.select().from(paymentJournal).where(eq(paymentJournal.companyId, companyId)).orderBy(asc(paymentJournal.seq))
  const closures = await tx
    .select()
    .from(paymentJournalClosures)
    .where(eq(paymentJournalClosures.companyId, companyId))
    .orderBy(asc(paymentJournalClosures.id))
  return { entries: entries as JournalEntry[], closures: closures as JournalClosure[] }
}

async function closeElapsedPeriods(tx: Tx, companyId: number, now: string) {
  const journal = await readJournal(tx, companyId)
  const created = closuresToCreate(journal.entries, journal.closures, now)
  if (created.length) await tx.insert(paymentJournalClosures).values(created)
  return { entries: journal.entries, closures: [...journal.closures, ...created] }
}

/** À appeler dans la MÊME transaction que l'insertion du paiement. */
export async function appendPaymentToJournal(tx: Tx, payment: Omit<JournalPayment, "recordedAt">) {
  await lockJournal(tx, payment.companyId)
  const recordedAt = new Date().toISOString()
  const [last] = await tx
    .select()
    .from(paymentJournal)
    .where(eq(paymentJournal.companyId, payment.companyId))
    .orderBy(desc(paymentJournal.seq))
    .limit(1)
  // Premier encaissement du jour : on clôt les périodes terminées.
  if (last && periodKeys(last.recordedAt).day !== periodKeys(recordedAt).day) {
    await closeElapsedPeriods(tx, payment.companyId, recordedAt)
  }
  await tx.insert(paymentJournal).values(chainEntry(last ?? null, { ...payment, recordedAt }))
}

/** Archive CSV de l'entreprise (pose au passage les clôtures dues). */
export async function exportPaymentJournal(companyId: number): Promise<string> {
  return db.transaction(async (tx) => {
    await lockJournal(tx, companyId)
    const { entries, closures } = await closeElapsedPeriods(tx, companyId, new Date().toISOString())
    return buildJournalCsv(entries, closures)
  })
}
