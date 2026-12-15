"use server"

import { revalidatePath } from "next/cache"
import { and, eq, gte, lte, inArray, sql } from "drizzle-orm"
import {
  depositDelay,
  effectivePaymentMode,
  isDepositChoice,
  isValidIban,
  normalizeIban,
  readDepositSettings,
  type DepositChoice,
} from "@/lib/booking/deposit"
import type { PaymentMode } from "@/lib/payments/mode"
import { getCompanyPaymentConfig } from "@/lib/payments/queries"
import { canUseFeature, FEATURE_LOCKED_MESSAGE } from "@/lib/licensing/enforce"
import { db } from "@/lib/db"
import { settings, businessHours, timeOff, bookings, companies } from "@/lib/db/schema"
import { requireCompanyMember } from "@/lib/admin"
import { isAllowedTenantLogoPathname } from "@/lib/admin/logo-policy"
import {
  normalizeFixedStarts,
  isValidDayOfWeek,
  isUndefinedColumnError,
  businessHoursFixedStarts,
} from "@/lib/booking/slot-times"
import { geocodeAddress } from "@/lib/booking/travel"
import { setShareDefault } from "@/lib/visits/store"
import { DEPOSIT_METHODS, type DepositMethod } from "@/lib/booking/types"
import { getCountryProfile, SUPPORTED_COUNTRIES } from "@/lib/billing/country-profiles"

/** `warning` : action réussie avec une réserve à afficher (en avertissement, pas en erreur). */
export type ActionResult = { ok: boolean; error?: string; warning?: string }

function revalidate() {
  revalidatePath("/admin/parametres")
  revalidatePath("/reservation")
  revalidatePath("/contact")
  revalidatePath("/")
}

/**
 * Assure l'existence de la ligne settings de l'entreprise courante.
 * Chaque entreprise possède exactement une ligne (contrainte UNIQUE companyId).
 */
async function ensureSettingsRow(companyId: number) {
  const rows = await db
    .select({ id: settings.id })
    .from(settings)
    .where(eq(settings.companyId, companyId))
    .limit(1)
  if (!rows.length) await db.insert(settings).values({ companyId })
}

/* ---------------------------- Facturation ---------------------------- */

export async function saveInvoicingSettings(input: {
  invoiceCompanyAddress: string
  invoiceSiret: string
  invoiceIban: string
  invoiceBic: string
  vatEnabled: boolean
  vatRate: string
  vatExemptNote: string
  invoicePrefix: string
  invoiceDueDays: number
  invoiceFooterNote: string
  invoiceLegalMentions: string
  invoiceEmailSubject: string
  invoiceEmailBody: string
  invoiceLogoPathname: string | null
}): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()

  // Le pathname vient du navigateur : il doit appartenir à CE tenant (logo déjà
  // enregistré ou namespace invoice-logo/{companyId}/), sinon aucun changement.
  const requestedLogo =
    typeof input.invoiceLogoPathname === "string" && input.invoiceLogoPathname.length > 0
      ? input.invoiceLogoPathname
      : null
  if (requestedLogo !== null) {
    const [current] = await db
      .select({ invoiceLogoPathname: settings.invoiceLogoPathname })
      .from(settings)
      .where(eq(settings.companyId, tenant.id))
      .limit(1)
    if (!isAllowedTenantLogoPathname(requestedLogo, tenant.id, current?.invoiceLogoPathname ?? null)) {
      return { ok: false, error: "Logo invalide. Téléversez à nouveau votre logo." }
    }
  }

  await ensureSettingsRow(tenant.id)

  const rate = Number.parseFloat(input.vatRate.replace(",", "."))
  if (input.vatEnabled && (!Number.isFinite(rate) || rate < 0 || rate > 100)) {
    return { ok: false, error: "Taux de TVA invalide (0 à 100)." }
  }
  const dueDays = Math.max(0, Math.round(input.invoiceDueDays || 0))

  await db
    .update(settings)
    .set({
      invoiceCompanyAddress: input.invoiceCompanyAddress.trim() || null,
      invoiceSiret: input.invoiceSiret.trim() || null,
      invoiceIban: input.invoiceIban.replace(/\s+/g, "").trim() || null,
      invoiceBic: input.invoiceBic.trim() || null,
      vatEnabled: input.vatEnabled,
      vatRate: input.vatEnabled ? String(rate) : "0",
      vatExemptNote: input.vatExemptNote.trim() || null,
      invoicePrefix: input.invoicePrefix.trim().toUpperCase() || "FAC",
      invoiceDueDays: dueDays,
      invoiceFooterNote: input.invoiceFooterNote.trim() || null,
      invoiceLegalMentions: input.invoiceLegalMentions.trim() || null,
      invoiceEmailSubject: input.invoiceEmailSubject.trim() || null,
      invoiceEmailBody: input.invoiceEmailBody.trim() || null,
      invoiceLogoPathname: requestedLogo,
      updatedAt: new Date(),
    })
    .where(eq(settings.companyId, tenant.id))

  revalidate()
  return { ok: true }
}

/* ------------------- Profil légal vendeur (multi-pays) ------------------- */

const ALLOWED_COUNTRIES = SUPPORTED_COUNTRIES.map((c) => c.code) as string[]
const VAT_STATUSES = ["subject", "exempt", "unknown"] as const
type VatStatus = (typeof VAT_STATUSES)[number]
// Catégorie entreprise FR (calendrier facturation électronique). Choix DÉCLARÉ,
// jamais déduit (forme juridique / CA / effectif / TVA).
const FR_BUSINESS_CATEGORIES = ["micro", "pme", "eti", "ge", "unknown"] as const
type FrBusinessCategory = (typeof FR_BUSINESS_CATEGORIES)[number]

/**
 * Enregistre + CONFIRME le profil de facturation du vendeur.
 * - `companies.country` = source de vérité pays (mise à jour ici).
 * - Identité légale générique validée/normalisée via CountryBillingProfile.
 * - `settings.billingProfileConfirmedAt` posé => profil confirmé (fin de l'état
 *   « à confirmer » hérité du default FR historique).
 * - `companies.currency` et les anciennes données ne sont JAMAIS écrasés.
 * Tout est fait dans UNE transaction pour éviter un état partiel.
 */
export async function saveSellerBillingProfile(input: {
  country: string
  legalForm: string
  legalRegistrationNumber: string
  vatNumber: string
  vatStatus: string
  frBusinessCategory?: string
  defaultCurrency: string
}): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  await ensureSettingsRow(tenant.id)

  const country = (input.country || "").toUpperCase()
  if (!ALLOWED_COUNTRIES.includes(country)) {
    return { ok: false, error: "Pays non pris en charge (France, Belgique ou Suisse)." }
  }
  const profile = getCountryProfile(country)

  // Validation FORMELLE (jamais d'affirmation de conformité). Vide = accepté.
  const legal = profile.validateLegalId(input.legalRegistrationNumber)
  if (!legal.valid) {
    return { ok: false, error: `${profile.sellerLegalIdLabel} : ${legal.message ?? "format invalide."}` }
  }
  const vat = profile.validateVatNumber(input.vatNumber)
  if (!vat.valid) {
    return { ok: false, error: `${profile.vatNumberLabel} : ${vat.message ?? "format invalide."}` }
  }

  const vatStatus: VatStatus = VAT_STATUSES.includes(input.vatStatus as VatStatus)
    ? (input.vatStatus as VatStatus)
    : "unknown"

  // Catégorie FR : normalisée sur la whitelist ; "unknown" si valeur non reconnue.
  // Hors France => undefined : on N'ÉCRASE PAS une éventuelle ancienne sélection
  // française (la colonne est simplement omise du .set()). Aucune déduction auto.
  const rawFrCategory = (input.frBusinessCategory || "").trim().toLowerCase()
  const frBusinessCategory: FrBusinessCategory | undefined =
    country === "FR"
      ? FR_BUSINESS_CATEGORIES.includes(rawFrCategory as FrBusinessCategory)
        ? (rawFrCategory as FrBusinessCategory)
        : "unknown"
      : undefined

  const currency = (input.defaultCurrency || "").toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { ok: false, error: "Devise invalide (code ISO à 3 lettres, ex. EUR, CHF)." }
  }

  const legalNumber = legal.normalized || null
  const legalScheme = legalNumber ? (legal.scheme ?? profile.legalIdScheme) : null
  const vatNumber = vat.normalized || null

  await db.transaction(async (tx) => {
    // Pays = source de vérité sur companies. currency legacy NON touchée.
    await tx.update(companies).set({ country }).where(eq(companies.id, tenant.id))
    await tx
      .update(settings)
      .set({
        legalRegistrationNumber: legalNumber,
        legalRegistrationScheme: legalScheme,
        vatNumber,
        vatStatus,
        // Écrit UNIQUEMENT pour la France ; hors FR la colonne est omise afin de
        // préserver une éventuelle ancienne catégorie française enregistrée.
        ...(frBusinessCategory !== undefined ? { frBusinessCategory } : {}),
        legalForm: input.legalForm.trim() || null,
        defaultCurrency: currency,
        // Rétrocompat FR : garde invoiceSiret en phase avec l'identité FR pour
        // ne pas casser le PDF/émission existants (additif, non destructif).
        ...(legalScheme === "FR_SIREN" || legalScheme === "FR_SIRET"
          ? { invoiceSiret: legalNumber ?? undefined }
          : {}),
        billingProfileConfirmedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(settings.companyId, tenant.id))
  })

  revalidate()
  return { ok: true }
}

/* --------------------- Coordonnées de l'entreprise --------------------- */

export async function saveBusinessContact(input: {
  businessName: string
  businessEmail: string
  businessPhone: string
}): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  await ensureSettingsRow(tenant.id)

  const email = input.businessEmail.trim()
  // Validation email simple : requis pour l'expéditeur / les notifications.
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Adresse email invalide." }
  }

  await db
    .update(settings)
    .set({
      businessName: input.businessName.trim() || null,
      businessEmail: email || null,
      businessPhone: input.businessPhone.trim() || null,
      updatedAt: new Date(),
    })
    .where(eq(settings.companyId, tenant.id))

  revalidate()
  return { ok: true }
}

/* ----------------------- Coordonnées & déplacement ----------------------- */

export async function saveBusinessAndTravel(input: {
  businessAddress: string
  freeDistanceKm: number
  pricePerKmCents: number
  maxDistanceKm: number
  roundTrip: boolean
}): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  await ensureSettingsRow(tenant.id)

  const address = input.businessAddress.trim()

  // Géocode l'adresse pro et met en cache les coordonnées pour éviter un
  // géocodage à chaque calcul de frais côté réservation.
  let lat: string | null = null
  let lng: string | null = null
  if (address) {
    const coords = await geocodeAddress(address)
    if (!coords) {
      return {
        ok: false,
        error: "Adresse de départ introuvable. Vérifiez l'orthographe et le code postal.",
      }
    }
    lat = coords.lat.toString()
    lng = coords.lng.toString()
  }

  await db
    .update(settings)
    .set({
      businessAddress: address || null,
      businessLat: lat,
      businessLng: lng,
      freeDistanceKm: Math.max(0, input.freeDistanceKm).toString(),
      pricePerKmCents: Math.max(0, Math.round(input.pricePerKmCents)),
      maxDistanceKm: Math.max(0, input.maxDistanceKm).toString(),
      roundTrip: input.roundTrip,
      updatedAt: new Date(),
    })
    .where(eq(settings.companyId, tenant.id))

  revalidate()
  return { ok: true }
}

/* ------------------------------ Planning ------------------------------ */

export async function savePlanning(input: {
  maxVehiclesPerDay: number
  slotIntervalMin: number
  bufferMin: number
  minNoticeHours: number
}): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  await ensureSettingsRow(tenant.id)
  await db
    .update(settings)
    .set({
      maxVehiclesPerDay: Math.max(1, Math.round(input.maxVehiclesPerDay)),
      slotIntervalMin: Math.max(5, Math.round(input.slotIntervalMin)),
      bufferMin: Math.max(0, Math.round(input.bufferMin)),
      minNoticeHours: Math.max(0, Math.round(input.minNoticeHours)),
      updatedAt: new Date(),
    })
    .where(eq(settings.companyId, tenant.id))
  revalidate()
  return { ok: true }
}

/* ------------------------------- Fin de visite ------------------------------- */

/** L160 — état par défaut de « Envoyer l'avant / après au client » (entreprise de la session). */
export async function saveVisitPhotosDefault(form: FormData): Promise<void> {
  const { tenant } = await requireCompanyMember()
  await ensureSettingsRow(tenant.id)
  await setShareDefault(tenant.id, form.get("send") === "on")
  revalidate()
}

/* ------------------------------- Acompte ------------------------------- */

/** L185 — l'IBAN désigne où va l'argent : propriétaire et administrateurs seulement. */
const canEditDeposit = (role: string) => role === "OWNER" || role === "ADMIN"
const DEPOSIT_ROLE_ERROR = "Seuls le propriétaire et les administrateurs modifient l'acompte."

export async function saveDeposit(input: {
  depositType: "none" | "fixed" | "percent"
  depositValue: number
  /** Slugs des moyens de paiement acceptés (ex. ["transfer","wero"]). */
  depositMethods?: string[]
  /** Instructions de paiement affichées au client (IBAN, n° Wero, lien…). */
  depositInstructions?: string
}): Promise<ActionResult> {
  const { tenant, role } = await requireCompanyMember()
  if (!canEditDeposit(role)) return { ok: false, error: DEPOSIT_ROLE_ERROR }
  await ensureSettingsRow(tenant.id)
  if (input.depositType === "percent" && (input.depositValue < 0 || input.depositValue > 100)) {
    return { ok: false, error: "Le pourcentage doit être entre 0 et 100." }
  }
  // Ne conserve que des slugs connus, dédupliqués, en CSV.
  const methods = Array.from(
    new Set((input.depositMethods ?? []).filter((m) => DEPOSIT_METHODS.includes(m as DepositMethod))),
  ).join(",")
  await db
    .update(settings)
    .set({
      depositType: input.depositType,
      // Pour "fixed" la valeur est en centimes, pour "percent" c'est un %.
      depositValue: Math.max(0, Math.round(input.depositValue)),
      depositMethods: input.depositType === "none" ? null : methods || null,
      depositInstructions:
        input.depositType === "none" ? null : input.depositInstructions?.trim() || null,
      updatedAt: new Date(),
    })
    .where(eq(settings.companyId, tenant.id))
  revalidate()
  return { ok: true }
}

/**
 * L185 — choix unique de l'acompte. « Par carte » active le paiement en ligne en mode
 * acompte (« au choix » conservé). « Virement/Wero » et « pas d'acompte » n'enregistrent que
 * le choix : `bookingPaymentMode` l'applique à la réservation, sans couper les cartes cadeaux
 * ni les abonnements. Les anciennes instructions ne sont pas effacées.
 */
export async function saveDepositChoice(input: {
  choice: DepositChoice
  depositType: "fixed" | "percent"
  /** Centimes pour "fixed", pourcentage entier pour "percent". */
  depositValue: number
  iban: string
  holder: string
  wero: string
  delayHours: number
  /** Accord explicite pour abandonner le paiement intégral actif. */
  confirmLeaveFull?: boolean
}): Promise<ActionResult> {
  const { tenant, role } = await requireCompanyMember()
  if (!canEditDeposit(role)) return { ok: false, error: DEPOSIT_ROLE_ERROR }
  const { choice } = input
  if (!isDepositChoice(choice)) return { ok: false, error: "Choix d'acompte invalide." }

  const type = input.depositType === "fixed" ? "fixed" : "percent"
  const value = Math.round(Number(input.depositValue))
  const iban = normalizeIban(String(input.iban ?? ""))
  const holder = String(input.holder ?? "").trim().slice(0, 100)
  const wero = String(input.wero ?? "").trim().slice(0, 30)
  if (choice !== "none") {
    if (!Number.isFinite(value) || value <= 0) return { ok: false, error: "Indiquez le montant de l'acompte." }
    if (type === "percent" && value > 100) return { ok: false, error: "Le pourcentage doit être entre 1 et 100." }
  }
  if (choice === "transfer") {
    if (!isValidIban(iban)) return { ok: false, error: "Cet IBAN n'est pas valide." }
    if (!holder) return { ok: false, error: "Indiquez le titulaire du compte." }
  }

  await ensureSettingsRow(tenant.id)
  const current = await readDepositSettings(db, tenant.id)
  if (!current.ready) {
    return { ok: false, error: "Ce réglage n'est pas encore disponible. Réessayez plus tard." }
  }
  if (choice === "card" && !(await canUseFeature(tenant.id, "online_payments"))) {
    return { ok: false, error: FEATURE_LOCKED_MESSAGE }
  }
  const payments = await getCompanyPaymentConfig(tenant.id)
  if (choice === "card" && !(payments?.stripeChargesEnabled && payments.stripeAccountId)) {
    return { ok: false, error: "Reliez d'abord votre compte de paiement pour encaisser par carte." }
  }
  // Ce que la réservation encaisse aujourd'hui, choix d'acompte déjà enregistré compris.
  const live =
    payments?.paymentsEnabled && payments.stripeChargesEnabled && payments.stripeAccountId
      ? effectivePaymentMode(current.mode, payments.paymentMode as PaymentMode)
      : "none"
  // Le client perd le paiement de la totalité : « au choix » le garde avec « Par carte »,
  // l'intégral le garde avec « Pas d'acompte ».
  const losesFull = (live === "full" && choice !== "none") || (live === "choice" && choice !== "card")
  if (losesFull && !input.confirmLeaveFull && (await canUseFeature(tenant.id, "online_payments"))) {
    return { ok: false, error: "Confirmez l'arrêt du paiement intégral avant d'enregistrer." }
  }
  const online =
    choice === "card"
      ? { paymentsEnabled: true, paymentMode: payments?.paymentMode === "choice" ? "choice" : "deposit" }
      : null

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(settings)
        .set(
          choice === "none"
            ? { depositType: "none", updatedAt: new Date() }
            : { depositType: type, depositValue: value, updatedAt: new Date() },
        )
        .where(eq(settings.companyId, tenant.id))
      await tx.execute(
        choice === "transfer"
          ? sql`update settings set "depositMode" = ${choice}, "depositIban" = ${iban},
              "depositAccountHolder" = ${holder}, "depositWero" = ${wero || null},
              "depositDelayHours" = ${depositDelay(input.delayHours)} where "companyId" = ${tenant.id}`
          : sql`update settings set "depositMode" = ${choice} where "companyId" = ${tenant.id}`,
      )
      if (online) {
        await tx
          .update(companies)
          .set({ ...online, updatedAt: new Date() })
          .where(eq(companies.id, tenant.id))
      }
    })
  } catch {
    // Jamais le détail de l'erreur : la requête en échec contient l'IBAN.
    console.error("[acompte] enregistrement impossible")
    return { ok: false, error: "Enregistrement impossible. Réessayez." }
  }
  revalidate()
  return { ok: true }
}

/* ---------------------------- Mode vacances ---------------------------- */

export async function saveVacationMode(input: {
  vacationMode: boolean
  vacationMessage: string
}): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  await ensureSettingsRow(tenant.id)
  await db
    .update(settings)
    .set({
      vacationMode: input.vacationMode,
      vacationMessage: input.vacationMessage.trim() || null,
      updatedAt: new Date(),
    })
    .where(eq(settings.companyId, tenant.id))
  revalidate()
  return { ok: true }
}

/* --------------------------- Horaires (semaine) --------------------------- */

export async function saveBusinessHours(
  days: Array<{
    dayOfWeek: number
    isOpen: boolean
    openTime: string
    closeTime: string
    fixedStartTimes?: string[]
  }>,
): Promise<ActionResult> {
  // companyId UNIQUEMENT depuis la session : jamais du client.
  const { tenant } = await requireCompanyMember()

  // Validation complète avant toute écriture.
  const prepared: Array<{
    dayOfWeek: number
    isOpen: boolean
    openTime: string
    closeTime: string
    fixedStartTimes: string | null
  }> = []
  for (const d of days) {
    if (!isValidDayOfWeek(d.dayOfWeek)) return { ok: false, error: "Jour invalide." }
    const fixed = normalizeFixedStarts(d.fixedStartTimes)
    if (!fixed.ok) return { ok: false, error: fixed.error }
    prepared.push({
      dayOfWeek: d.dayOfWeek,
      isOpen: d.isOpen,
      openTime: d.openTime,
      closeTime: d.closeTime,
      fixedStartTimes: fixed.value,
    })
  }

  for (const d of prepared) {
    const existing = await db
      .select({ id: businessHours.id })
      .from(businessHours)
      .where(and(eq(businessHours.companyId, tenant.id), eq(businessHours.dayOfWeek, d.dayOfWeek)))
      .limit(1)
    // Colonnes historiques seulement : fonctionne même avant la migration L75.
    const values = {
      companyId: tenant.id,
      dayOfWeek: d.dayOfWeek,
      isOpen: d.isOpen,
      openTime: d.openTime,
      closeTime: d.closeTime,
    }
    if (existing.length) {
      await db
        .update(businessHours)
        .set(values)
        .where(and(eq(businessHours.id, existing[0].id), eq(businessHours.companyId, tenant.id)))
    } else {
      await db.insert(businessHours).values(values)
    }
  }

  // Heures fixes : écriture séparée, filtrée par pro + jour, tolérante à la colonne absente.
  let fixedUnavailable = false
  try {
    for (const d of prepared) {
      await db
        .update(businessHoursFixedStarts)
        .set({ fixedStartTimes: d.fixedStartTimes })
        .where(
          and(
            eq(businessHoursFixedStarts.companyId, tenant.id),
            eq(businessHoursFixedStarts.dayOfWeek, d.dayOfWeek),
          ),
        )
    }
  } catch (err) {
    if (!isUndefinedColumnError(err)) throw err
    fixedUnavailable = prepared.some((d) => d.fixedStartTimes !== null)
  }
  revalidate()
  if (fixedUnavailable) {
    // Les horaires sont bien enregistrés : succès avec avertissement (affiché en orange).
    return {
      ok: true,
      warning:
        "Horaires enregistrés, mais les heures de début fixes ne sont pas encore disponibles. Réessayez plus tard.",
    }
  }
  return { ok: true }
}

/* ------------------------ Congés / indisponibilités ------------------------ */

// Statuts de réservation qui occupent réellement un créneau (à protéger).
const BLOCKING_BOOKING_STATUSES = ["pending_deposit", "confirmed", "completed"]

export async function addTimeOff(input: {
  startDate: string
  endDate: string
  reason: string
  // Plage horaire optionnelle "HH:MM"–"HH:MM". Absente = journée entière.
  startTime?: string | null
  endTime?: string | null
  publicLabel?: "Complet" | "Indisponible" | null
}): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  if (!input.startDate || !input.endDate) return { ok: false, error: "Dates requises." }
  if (input.endDate < input.startDate) {
    return { ok: false, error: "La date de fin doit suivre la date de début." }
  }

  const hasRange = Boolean(input.startTime && input.endTime)
  if (hasRange && (input.endTime as string) <= (input.startTime as string)) {
    return { ok: false, error: "L'heure de fin doit suivre l'heure de début." }
  }

  // Protection des réservations existantes : ne jamais recouvrir un RDV actif.
  const existing = await db
    .select({ date: bookings.date, startTime: bookings.startTime, endTime: bookings.endTime })
    .from(bookings)
    .where(
      and(
        eq(bookings.companyId, tenant.id),
        gte(bookings.date, input.startDate),
        lte(bookings.date, input.endDate),
        inArray(bookings.status, BLOCKING_BOOKING_STATUSES),
      ),
    )
  const conflict = existing.some((b) =>
    hasRange ? b.startTime < (input.endTime as string) && b.endTime > (input.startTime as string) : true,
  )
  if (conflict) {
    return {
      ok: false,
      error: "Une réservation existe déjà sur cette période. Elle est protégée : déplacez-la ou annulez-la d'abord.",
    }
  }

  await db.insert(timeOff).values({
    companyId: tenant.id,
    startDate: input.startDate,
    endDate: input.endDate,
    startTime: hasRange ? input.startTime : null,
    endTime: hasRange ? input.endTime : null,
    publicLabel: input.publicLabel === "Complet" ? "Complet" : "Indisponible",
    reason: input.reason.trim() || null,
  })
  revalidate()
  return { ok: true }
}

export async function deleteTimeOff(id: number): Promise<ActionResult> {
  const { tenant } = await requireCompanyMember()
  // Scopé entreprise : impossible de supprimer le congé d'une autre entreprise.
  await db.delete(timeOff).where(and(eq(timeOff.id, id), eq(timeOff.companyId, tenant.id)))
  revalidate()
  return { ok: true }
}
