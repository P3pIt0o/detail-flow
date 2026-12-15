/**
 * L185 — acompte : choix unique, IBAN, date limite et suivi de réception.
 *
 * Sans import de la base : ce fichier sert aussi au navigateur. Les fonctions SQL
 * reçoivent l'exécuteur (`db` ou transaction). Les colonnes viennent de
 * scripts/deposit-mode-migration.sql et ne sont pas dans `schema.ts` : elles sont
 * lues par `to_jsonb`, donc sans erreur tant que la migration n'est pas passée.
 *
 * SÉCURITÉ : `companyId` est résolu côté serveur par l'appelant et CHAQUE requête
 * filtre dessus. L'IBAN n'est jamais journalisé.
 */

import { sql, type SQL } from "drizzle-orm"
import { formatPrice } from "@/lib/format"
import { parseDepositMethods } from "@/lib/booking/types"
import type { PaymentMode } from "@/lib/payments/mode"

export type DepositChoice = "card" | "transfer" | "none"

export const DEPOSIT_DELAYS = [24, 48, 72] as const
export const DEFAULT_DEPOSIT_DELAY = 48

export const isDepositChoice = (v: unknown): v is DepositChoice => v === "card" || v === "transfer" || v === "none"

export const depositDelay = (hours: unknown): number =>
  (DEPOSIT_DELAYS as readonly number[]).includes(Number(hours)) ? Number(hours) : DEFAULT_DEPOSIT_DELAY

/** Choix affiché : calculé à la lecture, les anciens réglages ne sont jamais réécrits. */
export function resolveDepositChoice(p: {
  stored: DepositChoice | null
  depositType: string
  depositValue: number
  /** Anciennes cases cochées (CSV). */
  methods: string | null | undefined
  /** Compte de paiement relié et capable d'encaisser. */
  connected: boolean
  /** L'acompte est déjà réellement demandé en ligne (mode acompte ou au choix). */
  collectingDepositOnline: boolean
}): DepositChoice {
  // « Virement » et « aucun » enregistrés priment : le paiement en ligne peut rester actif pour le reste.
  if (p.stored === "transfer" || p.stored === "none") return p.stored
  const asked = p.depositType !== "none" && p.depositValue > 0
  if (asked && p.collectingDepositOnline) return "card"
  if (p.stored) return p.stored
  if (!asked) return "none"
  return p.connected && (p.methods ?? "").split(",").includes("stripe") ? "card" : "transfer"
}

/* ---------------------------------- IBAN ---------------------------------- */

const IBAN_LENGTHS: Record<string, number> = {
  BE: 16,
  CH: 21,
  DE: 22,
  ES: 24,
  FR: 27,
  GB: 22,
  IT: 27,
  LU: 20,
  MC: 27,
  NL: 18,
  PT: 25,
}

export const normalizeIban = (raw: string): string => raw.replace(/[\s.-]/g, "").toUpperCase()

/** Format et clé de contrôle (modulo 97). */
export function isValidIban(raw: string): boolean {
  const iban = normalizeIban(raw)
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false
  const length = IBAN_LENGTHS[iban.slice(0, 2)]
  if (length && iban.length !== length) return false
  let rest = 0
  for (const char of iban.slice(4) + iban.slice(0, 4)) {
    for (const digit of String(parseInt(char, 36))) rest = (rest * 10 + Number(digit)) % 97
  }
  return rest === 1
}

export const formatIban = (raw: string): string => normalizeIban(raw).replace(/(.{4})(?=.)/g, "$1 ")

/* ------------------------------- Date limite ------------------------------ */

export function depositDueAt(now: Date, hours: number, appointmentAt?: Date | null): Date {
  const due = new Date(now.getTime() + depositDelay(hours) * 3_600_000)
  // Jamais après le début du rendez-vous (réservation de dernière minute).
  return appointmentAt && appointmentAt < due ? appointmentAt : due
}

/** « mardi 15 décembre à 14 h 30 » (sans le jour si `weekday: false`), dans le fuseau de l'entreprise. */
export function formatDueAt(date: Date, timeZone: string | null | undefined, opts?: { weekday?: boolean }): string {
  const weekday = opts?.weekday === false ? undefined : ("long" as const)
  const format = (zone: string) => {
    const day = new Intl.DateTimeFormat("fr-FR", { weekday, day: "numeric", month: "long", timeZone: zone })
    const time = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: zone })
    return `${day.format(date).replace(/(^| )1 /, "$11er ")} à ${time.format(date).replace(":", " h ")}`
  }
  try {
    return format(timeZone || "Europe/Paris")
  } catch {
    return format("Europe/Paris")
  }
}

export function isDepositLate(
  b: { status: string; depositStatus: string | null; dueAt: Date | null },
  now: Date,
): boolean {
  return b.status === "pending_deposit" && b.depositStatus !== "received" && b.dueAt !== null && b.dueAt < now
}

/* ----------------------------------- SQL ---------------------------------- */

export type SqlExecutor = { execute: (query: SQL) => PromiseLike<unknown> }

async function rows<T>(db: SqlExecutor, query: SQL): Promise<T[]> {
  return ((await db.execute(query)) as { rows?: T[] } | undefined)?.rows ?? []
}

/** Horodatage stocké en UTC sans fuseau. */
const utc = (value: unknown): Date | null => {
  if (typeof value !== "string" || !value) return null
  const d = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(value) ? value : `${value}Z`)
  return Number.isNaN(d.getTime()) ? null : d
}

export type DepositSettingsRow = {
  /** Faux tant que la migration n'est pas appliquée. */
  ready: boolean
  mode: DepositChoice | null
  iban: string
  holder: string
  wero: string
  delayHours: number
}

export async function readDepositSettings(db: SqlExecutor, companyId: number): Promise<DepositSettingsRow> {
  const [result] = await rows<{ ready: boolean; row: Record<string, unknown> | null }>(
    db,
    sql`select
      exists (select 1 from information_schema.columns
              where table_schema = current_schema() and table_name = 'settings' and column_name = 'depositMode') as ready,
      (select to_jsonb(s) from settings s where s."companyId" = ${companyId} limit 1) as row`,
  )
  const row = result?.row ?? {}
  const text = (key: string) => (typeof row[key] === "string" ? (row[key] as string) : "")
  return {
    ready: Boolean(result?.ready),
    mode: isDepositChoice(row.depositMode) ? row.depositMode : null,
    iban: text("depositIban"),
    holder: text("depositAccountHolder"),
    wero: text("depositWero"),
    delayHours: depositDelay(row.depositDelayHours),
  }
}

/**
 * Anciennes cases et texte libre : plus envoyés au client dès que « Par carte » est enregistré,
 * même si le compte ne peut plus encaisser (ils peuvent contenir un vieil IBAN).
 */
export async function legacyDepositInfo(
  db: SqlExecutor,
  companyId: number,
  old: { methods: string | null; instructions: string | null },
): Promise<{ methods: string | null; instructions: string | null }> {
  if (!old.methods && !old.instructions) return old
  const mode = await readDepositSettings(db, companyId).then(
    (s) => s.mode,
    () => null,
  )
  return mode === "card" ? { methods: null, instructions: null } : old
}

/**
 * Mode de paiement en ligne À LA RÉSERVATION, seule règle pour le tunnel. « Virement » :
 * aucun paiement en ligne ; « pas d'acompte » : pareil, sauf paiement intégral. L'interrupteur
 * `paymentsEnabled` n'est pas touché : il sert aussi aux cartes cadeaux et aux abonnements.
 */
export async function bookingPaymentMode(db: SqlExecutor, companyId: number, mode: PaymentMode): Promise<PaymentMode> {
  if (mode === "none") return mode
  // Échec fermé : si la lecture échoue, on n'encaisse rien par carte (le choix « virement »
  // du professionnel ne doit pas être contourné lors d'un incident). « Migration absente »
  // n'est pas une erreur : `readDepositSettings` rend alors `mode: null`.
  try {
    return effectivePaymentMode((await readDepositSettings(db, companyId)).mode, mode)
  } catch {
    return "none"
  }
}

/** Même règle, pour un choix déjà lu. */
export function effectivePaymentMode(choice: DepositChoice | null, mode: PaymentMode): PaymentMode {
  return choice === "transfer" || (choice === "none" && mode !== "full") ? "none" : mode
}

/**
 * Anciennes cases et texte libre à montrer au porteur du jeton quand aucun IBAN n'est
 * saisi. Même règle que `legacyDepositInfo` : rien dès que « Par carte » est enregistré.
 */
export async function loadLegacyDeposit(
  db: SqlExecutor,
  companyId: number,
): Promise<{ methods: string[]; instructions: string } | null> {
  const [result] = await rows<{ row: Record<string, unknown> | null }>(
    db,
    sql`select (select to_jsonb(s) from settings s where s."companyId" = ${companyId} limit 1) as row`,
  )
  const row = result?.row ?? {}
  if (row.depositMode === "card") return null
  const methods = parseDepositMethods(typeof row.depositMethods === "string" ? row.depositMethods : null)
  const instructions = typeof row.depositInstructions === "string" ? row.depositInstructions.trim() : ""
  return methods.length || instructions ? { methods, instructions } : null
}

/**
 * Page de paiement limitée à la carte cadeau (aucun encaissement par carte bancaire) :
 * acompte attendu par virement (ou déjà reçu), ou aucun paiement en ligne et aucun acompte.
 * Une réservation carte déjà en attente reste payable par carte. `mode` = `bookingPaymentMode`.
 */
export function isGiftCardOnly(p: { mode: PaymentMode; depositStatus: string | null; depositCents: number }): boolean {
  return p.depositStatus === "pending" || p.depositStatus === "received" || (p.mode === "none" && p.depositCents <= 0)
}

/**
 * Plus rien à demander pour l'acompte : reçu, ou réservation confirmée par le bouton de statut
 * alors qu'on l'attendait. Sinon la carte cadeau s'appliquerait sur le total, en plus du
 * virement. Aucune date de réception n'est inventée.
 */
export function isDepositSettled(depositStatus: string | null, bookingStatus: string): boolean {
  if (depositStatus === "received") return true
  return depositStatus === "pending" && (bookingStatus === "confirmed" || bookingStatus === "completed")
}

export const GIFT_ONLY_CODE_REQUIRED = "Saisissez le code de votre carte cadeau."
export const giftOnlyInsufficient = (depositCents: number): string =>
  `Cette carte ne couvre pas l’acompte de ${formatPrice(depositCents)}. Indiquez votre code au professionnel.`

/** Onglet Paiements : ce que le choix d'acompte écarte à la réservation. */
export function depositModeNotice(choice: DepositChoice | null, cardCollects = true): string | null {
  if (choice === "card" && !cardCollects) {
    return "« Par carte » est choisi mais rien n’est encaissé en ligne : vos clients voient un acompte sans aucun moyen de le régler. Contactez-les, ou choisissez le virement dans l’onglet Acompte."
  }
  if (choice === "transfer") {
    return "Acompte réglé par virement ou Wero : à la réservation, rien n’est encaissé en ligne, quel que soit le mode choisi ici."
  }
  if (choice === "none") {
    return "« Pas d’acompte » : les modes « Acompte » et « Au choix » n’encaissent rien à la réservation. Seul le paiement intégral reste actif."
  }
  return null
}

export type BookingDeposit = {status: string | null; dueAt: Date | null; receivedAt: Date | null }

export async function readBookingDeposit(db: SqlExecutor, companyId: number, bookingId: number): Promise<BookingDeposit> {
  const [row] = await rows<Record<string, unknown>>(
    db,
    sql`select to_jsonb(b)->>'depositStatus' as status, to_jsonb(b)->>'depositDueAt' as "dueAt",
      to_jsonb(b)->>'depositReceivedAt' as "receivedAt"
      from bookings b where b."companyId" = ${companyId} and b.id = ${bookingId} limit 1`,
  )
  return {
    status: typeof row?.status === "string" ? row.status : null,
    dueAt: utc(row?.dueAt),
    receivedAt: utc(row?.receivedAt),
  }
}

export async function listLateDepositIds(db: SqlExecutor, companyId: number, now: Date): Promise<number[]> {
  const late = await rows<{ id: number }>(
    db,
    sql`select b.id from bookings b
      where b."companyId" = ${companyId} and b.status = 'pending_deposit'
        and coalesce(to_jsonb(b)->>'depositStatus', '') <> 'received'
        and (to_jsonb(b)->>'depositDueAt')::timestamp < ${now.toISOString()}::timestamp`,
  )
  return late.map((r) => Number(r.id))
}

/** Réservation à régler par virement ou Wero : marque l'attente et fige la date limite. */
export async function startTransferDeposit(
  db: SqlExecutor,
  companyId: number,
  bookingId: number,
  now: Date,
  appointmentAt?: Date | null,
): Promise<void> {
  const s = await readDepositSettings(db, companyId)
  if (!s.ready || s.mode !== "transfer" || !s.iban) return
  await db.execute(sql`update bookings set "depositStatus" = 'pending',
    "depositDueAt" = ${depositDueAt(now, s.delayHours, appointmentAt).toISOString()}::timestamp
    where "companyId" = ${companyId} and id = ${bookingId}`)
}

export async function writeDepositReceived(
  db: SqlExecutor,
  companyId: number,
  bookingId: number,
  at: Date,
): Promise<void> {
  await db.execute(sql`update bookings set "depositStatus" = 'received',
    "depositReceivedAt" = ${at.toISOString()}::timestamp
    where "companyId" = ${companyId} and id = ${bookingId}`)
}

export type TransferInstructions = {
  holder: string
  iban: string
  wero: string | null
  reference: string
  dueLabel: string | null
}

/**
 * Coordonnées à montrer au client d'UNE réservation en attente de virement. L'appelant
 * a déjà vérifié le droit de les voir (jeton secret de la réservation, ou e-mail).
 */
export async function loadTransferInstructions(
  db: SqlExecutor,
  p: { companyId: number; bookingId: number; reference: string; timeZone: string | null | undefined },
): Promise<TransferInstructions | null> {
  const booking = await readBookingDeposit(db, p.companyId, p.bookingId)
  if (booking.status !== "pending") return null
  const s = await readDepositSettings(db, p.companyId)
  if (!s.iban) return null
  return {
    holder: s.holder,
    iban: formatIban(s.iban),
    wero: s.wero || null,
    reference: p.reference,
    dueLabel: booking.dueAt ? formatDueAt(booking.dueAt, p.timeZone) : null,
  }
}
