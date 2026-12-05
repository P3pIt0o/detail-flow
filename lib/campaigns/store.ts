/**
 * L100 — Campagnes pub : accès base. TOUTES les requêtes filtrent par
 * `companyId` (reçu du serveur : `requireCompanyMember()` côté admin, tenant
 * public résolu par l'hôte côté site). Tout identifiant venu du navigateur
 * (prestation, photos, campagne, code) est revérifié pour ce tenant.
 */

import { randomBytes } from "node:crypto"
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import {
  adCampaignBookings,
  adCampaigns,
  adCampaignStats,
  bookings,
  companies,
  photoGallery,
  publicPageConfig,
  servicePrices,
  services,
  settings,
  vehicleTypes,
} from "@/lib/db/schema"
import { businessToday } from "@/lib/analytics/periods"
import { isMissingRelationError } from "@/lib/leads/server"
import { servicePriceRange } from "@/lib/booking/v2"
import type { PriceMap, ServiceRow } from "@/components/booking/shared"
import {
  CAMPAIGN_MAX_RADIUS_KM,
  CAMPAIGN_PHOTO_COUNT,
  buildCampaignWeeks,
  campaignCodeFromBytes,
  cleanAdText,
  countsAsCampaignBooking,
  isValidCents,
  readCampaignCode,
  safeAccent,
  weekIndexOf,
  weekRange,
  weeklyAdvice,
  type CampaignWeek,
  type CampaignZone,
} from "./model"

export class CampaignsSchemaNotReadyError extends Error {
  constructor() {
    super("CAMPAIGNS_SCHEMA_NOT_READY")
  }
}

/** Convertit « table absente » (migration non appliquée) en erreur dédiée. */
async function read<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (err) {
    if (isMissingRelationError(err)) throw new CampaignsSchemaNotReadyError()
    throw err
  }
}

/* ------------------------------ Préparation ------------------------------- */

export type SetupService = { id: number; name: string; fromPriceCents: number }
export type SetupPhoto = { id: number; url: string; alt: string }

/** D10 — prix « dès » réel de chaque prestation visible du tenant (minimum des gabarits). */
export async function loadServicesWithFromPrice(companyId: number): Promise<SetupService[]> {
  const rows = await db
    .select()
    .from(services)
    .where(and(eq(services.companyId, companyId), eq(services.visible, true)))
    .orderBy(asc(services.sortOrder), asc(services.id))
  if (!rows.length) return []
  const types = await db
    .select({ id: vehicleTypes.id })
    .from(vehicleTypes)
    .where(and(eq(vehicleTypes.companyId, companyId), eq(vehicleTypes.active, true)))
  const prices = await db
    .select()
    .from(servicePrices)
    .where(inArray(servicePrices.serviceId, rows.map((r) => r.id)))
  const typeIds = new Set(types.map((t) => t.id))
  const priceMap: PriceMap = {}
  for (const p of prices) {
    if (typeIds.has(p.vehicleTypeId)) priceMap[`${p.serviceId}-${p.vehicleTypeId}`] = { priceCents: p.priceCents, durationMin: p.durationMin }
  }
  const list = rows as unknown as ServiceRow[]
  // Sans prix « dès » réel, la pub annoncerait « dès 0 € » : prestation écartée.
  return list
    .map((s) => ({ id: s.id, name: s.name, fromPriceCents: servicePriceRange(s, types, list, priceMap).minCents }))
    .filter((s) => s.fromPriceCents > 0)
}

/** Photos PUBLIÉES de la galerie du tenant, dans l'ordre d'affichage. */
export async function loadPublishedPhotos(companyId: number): Promise<SetupPhoto[]> {
  const rows = await db
    .select({ id: photoGallery.id, url: photoGallery.imageUrl, alt: photoGallery.altText, title: photoGallery.title })
    .from(photoGallery)
    .where(and(eq(photoGallery.companyId, companyId), eq(photoGallery.published, true)))
    .orderBy(asc(photoGallery.sortOrder), asc(photoGallery.id))
  return rows.map((r) => ({ id: r.id, url: r.url, alt: r.alt ?? r.title ?? "" }))
}

export type CampaignSetup = {
  services: SetupService[]
  photos: SetupPhoto[]
  defaultRadiusKm: number
  defaultCenter: string
  accent: string
}

/** Données des 4 écrans : prestations, photos, zone reprise du lieu d'intervention, couleur de la page. */
export async function loadCampaignSetup(companyId: number): Promise<CampaignSetup> {
  const [svc, photos, [s], [c], accent] = await Promise.all([
    loadServicesWithFromPrice(companyId),
    loadPublishedPhotos(companyId),
    db.select({ maxDistanceKm: settings.maxDistanceKm }).from(settings).where(eq(settings.companyId, companyId)).limit(1),
    db.select({ city: companies.city }).from(companies).where(eq(companies.id, companyId)).limit(1),
    loadCampaignAccent(companyId),
  ])
  const km = Math.round(Number(s?.maxDistanceKm ?? 0))
  return {
    services: svc,
    photos,
    // 0 = aucun rayon configuré : le champ reste vide.
    defaultRadiusKm: Number.isFinite(km) && km >= 1 ? Math.min(km, CAMPAIGN_MAX_RADIUS_KM) : 0,
    defaultCenter: c?.city?.trim() ?? "",
    accent,
  }
}

/** Couleur principale de la page du tenant (repli sûr si absente ou invalide). */
export async function loadCampaignAccent(companyId: number): Promise<string> {
  const [page] = await db
    .select({ accent: publicPageConfig.accentPrimary })
    .from(publicPageConfig)
    .where(eq(publicPageConfig.companyId, companyId))
    .limit(1)
  return safeAccent(page?.accent)
}

/* -------------------------------- Création -------------------------------- */

export type CreateCampaignInput = {
  serviceId: number
  marginCents: number
  zone: CampaignZone
  photoIds: number[]
  adText: string
}

export type CreateCampaignResult = { ok: true; id: number } | { ok: false; error: string }

export async function createCampaign(companyId: number, input: CreateCampaignInput): Promise<CreateCampaignResult> {
  if (!isValidCents(input.marginCents) || input.marginCents === 0) {
    return { ok: false, error: "Indiquez ce qu'une réservation vous rapporte, en euros." }
  }
  const adText = cleanAdText(input.adText)
  if (!adText) return { ok: false, error: "Le texte de la publicité est vide ou trop long." }

  // Prestation : revérifiée pour CE tenant ; prix « dès » recalculé et figé ici.
  const service = (await loadServicesWithFromPrice(companyId)).find((s) => s.id === input.serviceId)
  if (!service) return { ok: false, error: "Prestation introuvable." }

  // Photos : exactement 3, distinctes, publiées, appartenant au tenant.
  const ids = [...new Set(input.photoIds)].filter((id) => Number.isInteger(id) && id > 0)
  if (ids.length !== CAMPAIGN_PHOTO_COUNT || input.photoIds.length !== CAMPAIGN_PHOTO_COUNT) {
    return { ok: false, error: "Choisissez 3 photos." }
  }
  const owned = await db
    .select({ id: photoGallery.id, url: photoGallery.imageUrl })
    .from(photoGallery)
    .where(and(eq(photoGallery.companyId, companyId), eq(photoGallery.published, true), inArray(photoGallery.id, ids)))
  if (owned.length !== CAMPAIGN_PHOTO_COUNT) return { ok: false, error: "Photos introuvables." }
  const photoUrls = ids.map((id) => owned.find((p) => p.id === id)!.url)

  return read(async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = campaignCodeFromBytes(randomBytes(8))
      const [row] = await db
        .insert(adCampaigns)
        .values({
          companyId,
          code,
          serviceId: service.id,
          serviceName: service.name,
          fromPriceCents: service.fromPriceCents,
          zoneMode: input.zone.mode,
          radiusKm: input.zone.mode === "radius" ? input.zone.radiusKm : null,
          zoneCenter: input.zone.mode === "radius" ? input.zone.center : null,
          communes: input.zone.mode === "communes" ? input.zone.communes : null,
          photoUrls,
          adText,
          marginCents: input.marginCents,
        })
        .onConflictDoNothing()
        .returning({ id: adCampaigns.id })
      if (row) return { ok: true as const, id: row.id }
    }
    return { ok: false as const, error: "Création impossible, merci de réessayer." }
  })
}

/* --------------------------------- Lecture -------------------------------- */

export type CampaignRow = typeof adCampaigns.$inferSelect

export function zoneOf(c: Pick<CampaignRow, "zoneMode" | "radiusKm" | "zoneCenter" | "communes">): CampaignZone {
  return c.zoneMode === "radius"
    ? { mode: "radius", radiusKm: c.radiusKm ?? 0, center: c.zoneCenter ?? "" }
    : { mode: "communes", communes: c.communes ?? "" }
}

export type CampaignListItem = CampaignRow & { bookings: number }

export async function listCampaigns(companyId: number): Promise<CampaignListItem[]> {
  return read(async () => {
    const rows = await db
      .select()
      .from(adCampaigns)
      .where(eq(adCampaigns.companyId, companyId))
      .orderBy(desc(adCampaigns.createdAt), desc(adCampaigns.id))
    if (!rows.length) return []
    const counted = await db
      .select({ campaignId: adCampaignBookings.campaignId, status: bookings.status })
      .from(adCampaignBookings)
      .innerJoin(bookings, and(eq(bookings.id, adCampaignBookings.bookingId), eq(bookings.companyId, companyId)))
      .where(eq(adCampaignBookings.companyId, companyId))
    return rows.map((r) => ({
      ...r,
      bookings: counted.filter((b) => b.campaignId === r.id && countsAsCampaignBooking(b.status)).length,
    }))
  })
}

export async function getCampaign(companyId: number, id: number): Promise<CampaignRow | null> {
  if (!Number.isInteger(id) || id <= 0) return null
  return read(async () => {
    const [row] = await db
      .select()
      .from(adCampaigns)
      .where(and(eq(adCampaigns.id, id), eq(adCampaigns.companyId, companyId)))
      .limit(1)
    return row ?? null
  })
}

/* -------------------------------- Mutations ------------------------------- */

/**
 * « J'ai lancé ma campagne » : fixe le jour 1 de la mesure (une seule fois).
 * Clic tardif : le jour 1 remonte à la première ouverture ou réservation déjà
 * reçue par le lien, pour qu'aucune ne sorte des semaines ni du coût.
 */
export async function markCampaignLaunched(companyId: number, id: number, now = new Date()): Promise<boolean> {
  const [[click], [booking]] = await Promise.all([
    db
      .select({ day: adCampaignStats.day })
      .from(adCampaignStats)
      .where(and(eq(adCampaignStats.campaignId, id), eq(adCampaignStats.companyId, companyId)))
      .orderBy(asc(adCampaignStats.day))
      .limit(1),
    db
      .select({ createdAt: adCampaignBookings.createdAt })
      .from(adCampaignBookings)
      .where(and(eq(adCampaignBookings.campaignId, id), eq(adCampaignBookings.companyId, companyId)))
      .orderBy(asc(adCampaignBookings.createdAt))
      .limit(1),
  ])
  // Midi UTC : même jour calendaire dans le fuseau du pro (métropole et Antilles).
  const starts = [now, click ? new Date(`${click.day}T12:00:00Z`) : null, booking?.createdAt ?? null]
  const start = new Date(Math.min(...starts.filter((d): d is Date => d != null).map((d) => d.getTime())))
  const rows = await db
    .update(adCampaigns)
    .set({ launchedAt: sql`COALESCE(${adCampaigns.launchedAt}, ${start.toISOString()}::timestamp)`, updatedAt: now })
    .where(and(eq(adCampaigns.id, id), eq(adCampaigns.companyId, companyId)))
    .returning({ id: adCampaigns.id })
  return rows.length > 0
}

/**
 * Budget dépensé d'une semaine (porté par la ligne du 1er jour de la semaine).
 * Par défaut la semaine EN COURS ; une semaine terminée peut être corrigée (`week` de 1 à la
 * semaine en cours) pour que le conseil, calculé sur les semaines terminées, parte du bon montant.
 */
export async function saveWeekSpend(
  companyId: number,
  id: number,
  spendCents: number,
  timeZone: string,
  now = new Date(),
  week?: number,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidCents(spendCents)) return { ok: false, error: "Montant invalide." }
  const campaign = await getCampaign(companyId, id)
  if (!campaign) return { ok: false, error: "Campagne introuvable." }
  if (!campaign.launchedAt) return { ok: false, error: "Indiquez d'abord que la campagne est lancée." }
  const launchYmd = businessToday(campaign.launchedAt, timeZone)
  const currentWeek = Math.max(1, weekIndexOf(launchYmd, businessToday(now, timeZone)))
  const target = week ?? currentWeek
  if (!Number.isInteger(target) || target < 1 || target > currentWeek) return { ok: false, error: "Semaine invalide." }
  const day = weekRange(launchYmd, target).start
  await db
    .insert(adCampaignStats)
    .values({ companyId, campaignId: campaign.id, day, clicks: 0, weekSpendCents: spendCents })
    .onConflictDoUpdate({
      target: [adCampaignStats.campaignId, adCampaignStats.day],
      set: { weekSpendCents: spendCents, updatedAt: now },
      where: eq(adCampaignStats.companyId, companyId),
    })
  return { ok: true }
}

export async function deleteCampaign(companyId: number, id: number): Promise<boolean> {
  const rows = await db
    .delete(adCampaigns)
    .where(and(eq(adCampaigns.id, id), eq(adCampaigns.companyId, companyId)))
    .returning({ id: adCampaigns.id })
  return rows.length > 0
}

/* --------------------------------- Mesure --------------------------------- */

export type CampaignMeasure = {
  weeks: CampaignWeek[]
  current: CampaignWeek
  /** `week` = semaine terminée sur laquelle porte le conseil (null : pas encore de semaine complète). */
  advice: { kind: string; text: string; week: number | null }
}

export async function getCampaignMeasure(
  companyId: number,
  campaign: CampaignRow,
  timeZone: string,
  now = new Date(),
): Promise<CampaignMeasure | null> {
  if (!campaign.launchedAt || campaign.companyId !== companyId) return null
  const [days, attributed] = await Promise.all([
    db
      .select({ day: adCampaignStats.day, clicks: adCampaignStats.clicks, weekSpendCents: adCampaignStats.weekSpendCents })
      .from(adCampaignStats)
      .where(and(eq(adCampaignStats.campaignId, campaign.id), eq(adCampaignStats.companyId, companyId))),
    db
      .select({ createdAt: adCampaignBookings.createdAt, status: bookings.status })
      .from(adCampaignBookings)
      .innerJoin(bookings, and(eq(bookings.id, adCampaignBookings.bookingId), eq(bookings.companyId, companyId)))
      .where(and(eq(adCampaignBookings.campaignId, campaign.id), eq(adCampaignBookings.companyId, companyId))),
  ])
  const weeks = buildCampaignWeeks({
    launchYmd: businessToday(campaign.launchedAt, timeZone),
    todayYmd: businessToday(now, timeZone),
    days,
    bookingDays: attributed.filter((b) => countsAsCampaignBooking(b.status)).map((b) => businessToday(b.createdAt, timeZone)),
  })
  const current = weeks[weeks.length - 1]
  return { weeks, current, advice: weeklyAdvice(weeks, campaign.marginCents) }
}

/* ------------------------- Écritures publiques (site) ---------------------- */

/**
 * D7 — ouverture du lien suivi : +1 clic sur le jour local. Le code n'est
 * accepté que s'il appartient au tenant de la page (un code du tenant A sur la
 * page du tenant B ne compte rien). Jamais d'erreur remontée au visiteur.
 */
export async function recordCampaignClick(companyId: number, rawCode: unknown, timeZone: string, now = new Date()): Promise<boolean> {
  const code = readCampaignCode(rawCode)
  if (!code) return false
  try {
    const [campaign] = await db
      .select({ id: adCampaigns.id })
      .from(adCampaigns)
      .where(and(eq(adCampaigns.code, code), eq(adCampaigns.companyId, companyId)))
      .limit(1)
    if (!campaign) return false
    await db
      .insert(adCampaignStats)
      .values({ companyId, campaignId: campaign.id, day: businessToday(now, timeZone), clicks: 1 })
      .onConflictDoUpdate({
        target: [adCampaignStats.campaignId, adCampaignStats.day],
        set: { clicks: sql`${adCampaignStats.clicks} + 1`, updatedAt: now },
        where: eq(adCampaignStats.companyId, companyId),
      })
    return true
  } catch (err) {
    if (isMissingRelationError(err)) return false
    throw err
  }
}

/**
 * D5 — attribution d'une réservation envoyée depuis la page ouverte par le lien
 * suivi. Ne lève JAMAIS : sans migration, code inconnu ou autre tenant, la
 * réservation reste valide et rien n'est attribué.
 */
export async function recordCampaignBooking(companyId: number, bookingId: number, rawCode: unknown): Promise<boolean> {
  const code = readCampaignCode(rawCode)
  if (!code) return false
  try {
    const [campaign] = await db
      .select({ id: adCampaigns.id })
      .from(adCampaigns)
      .where(and(eq(adCampaigns.code, code), eq(adCampaigns.companyId, companyId)))
      .limit(1)
    if (!campaign) return false
    const [booking] = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.id, bookingId), eq(bookings.companyId, companyId)))
      .limit(1)
    if (!booking) return false
    const rows = await db
      .insert(adCampaignBookings)
      .values({ companyId, campaignId: campaign.id, bookingId })
      .onConflictDoNothing()
      .returning({ id: adCampaignBookings.id })
    return rows.length > 0
  } catch (err) {
    // La réservation ne doit jamais échouer ; on garde une trace hors « migration absente ».
    if (!isMissingRelationError(err)) console.error("[campagnes] attribution de réservation perdue", { companyId, bookingId })
    return false
  }
}
