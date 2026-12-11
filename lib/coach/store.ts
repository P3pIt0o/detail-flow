import "server-only"

/**
 * L110 — accès base du conseil du jour. Requêtes SQL paramétrées, TOUTES
 * filtrées par `companyId` ET `userId` (fournis par le serveur, jamais par le
 * navigateur). Tolérant à l'absence de la migration (`coachSchemaReady`).
 * Logs : identifiants seulement.
 */
import { sql } from "drizzle-orm"
import { db } from "@/lib/db"
import type { CoachHistoryEntry } from "./select"
import {
  DEFAULT_COACH_PREFERENCES,
  isCoachChannel,
  isCoachHour,
  isCoachLevel,
  normalizeThemes,
  type CoachChannel,
  type CoachFeedback,
  type CoachLevel,
  type CoachPreferences,
  type CoachReason,
  type CoachTheme,
} from "./types"

export function rowsOf<T = Record<string, unknown>>(result: unknown): T[] {
  return ((result as { rows?: T[] }).rows ?? []) as T[]
}

const COACH_TABLES = ["coach_preferences", "coach_history"]

/** Les 2 tables existent-elles ? Erreur de lecture = non (fail-closed). */
export async function coachSchemaReady(): Promise<boolean> {
  try {
    const res = await db.execute(sql`
      SELECT count(*)::int AS n FROM information_schema.tables
      WHERE table_schema = current_schema() AND table_name IN (${sql.join(COACH_TABLES.map((t) => sql`${t}`), sql`, `)})`)
    return Number(rowsOf<{ n: number }>(res)[0]?.n ?? 0) === COACH_TABLES.length
  } catch {
    return false
  }
}

/** Rôle de la personne dans l'entreprise, ou null si elle n'en est pas (ou plus) membre. */
export async function getMemberRole(companyId: number, userId: string): Promise<string | null> {
  const res = await db.execute(sql`
    SELECT role FROM company_members WHERE "companyId" = ${companyId} AND "userId" = ${userId} LIMIT 1`)
  return rowsOf<{ role: string }>(res)[0]?.role ?? null
}

/** Ce qui décide des onglets de paramètres masqués pour cette entreprise. */
export async function getSettingsVisibility(companyId: number): Promise<{ customSiteKey: string | null; onboardingIntent: string | null }> {
  const res = await db.execute(sql`SELECT "customSiteKey", "onboardingIntent" FROM companies WHERE id = ${companyId} LIMIT 1`)
  return rowsOf<{ customSiteKey: string | null; onboardingIntent: string | null }>(res)[0] ?? { customSiteKey: null, onboardingIntent: null }
}

/* --------------------------------- Réglages -------------------------------- */

type PrefRow = { enabled: boolean; level: string | null; channel: string | null; send_hour: number; disabled_themes: unknown }

function toPreferences(r: PrefRow | undefined): CoachPreferences {
  if (!r) return { ...DEFAULT_COACH_PREFERENCES, disabledThemes: [] }
  const themes = typeof r.disabled_themes === "string" ? JSON.parse(r.disabled_themes) : r.disabled_themes
  return {
    enabled: r.enabled !== false,
    level: isCoachLevel(r.level) ? r.level : null,
    channel: isCoachChannel(r.channel) ? r.channel : null,
    hour: isCoachHour(Number(r.send_hour)) ? Number(r.send_hour) : DEFAULT_COACH_PREFERENCES.hour,
    disabledThemes: normalizeThemes(themes),
  }
}

export async function getPreferences(companyId: number, userId: string): Promise<CoachPreferences> {
  const res = await db.execute(sql`
    SELECT enabled, level, channel, send_hour, disabled_themes FROM coach_preferences
    WHERE "companyId" = ${companyId} AND "userId" = ${userId} LIMIT 1`)
  return toPreferences(rowsOf<PrefRow>(res)[0])
}

export async function savePreferences(companyId: number, userId: string, p: CoachPreferences): Promise<void> {
  await db.execute(sql`
    INSERT INTO coach_preferences ("companyId", "userId", enabled, level, channel, send_hour, disabled_themes)
    VALUES (${companyId}, ${userId}, ${p.enabled}, ${p.level}, ${p.channel}, ${p.hour}, ${JSON.stringify(p.disabledThemes)}::jsonb)
    ON CONFLICT ("companyId", "userId") DO UPDATE SET
      enabled = EXCLUDED.enabled, level = EXCLUDED.level, channel = EXCLUDED.channel,
      send_hour = EXCLUDED.send_hour, disabled_themes = EXCLUDED.disabled_themes, updated_at = now()`)
}

/** Réponse à une question de la carte (niveau ou canal), sans toucher au reste. */
export async function patchPreferences(
  companyId: number,
  userId: string,
  patch: { level?: CoachLevel; channel?: CoachChannel },
): Promise<void> {
  const current = await getPreferences(companyId, userId)
  await savePreferences(companyId, userId, { ...current, ...patch })
}

/* -------------------------------- Historique ------------------------------- */

export type CoachHistoryRow = CoachHistoryEntry & { id: number; sentAt: Date | null }

type HistRow = { id: number; day: unknown; tip_id: string; theme: string; reason: string; feedback: string | null; sent_at: unknown }

function ymd(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  return String(v).slice(0, 10)
}

function toHistory(r: HistRow): CoachHistoryRow {
  return {
    id: Number(r.id),
    day: ymd(r.day),
    tipId: r.tip_id,
    theme: r.theme as CoachTheme,
    reason: r.reason as CoachReason,
    feedback: (r.feedback as CoachFeedback | null) ?? null,
    sentAt: r.sent_at ? new Date(String(r.sent_at)) : null,
  }
}

/** Historique de la personne dans CETTE entreprise depuis `sinceDay`, plus tous ses « Pas pour moi » (définitifs). */
export async function listHistory(companyId: number, userId: string, sinceDay: string): Promise<CoachHistoryRow[]> {
  const res = await db.execute(sql`
    SELECT id, day::text AS day, tip_id, theme, reason, feedback, sent_at FROM coach_history
    WHERE "companyId" = ${companyId} AND "userId" = ${userId}
      AND (day >= ${sinceDay}::date OR feedback = 'pas_pour_moi')
    ORDER BY day DESC`)
  return rowsOf<HistRow>(res).map(toHistory)
}

export async function getDayEntry(companyId: number, userId: string, day: string): Promise<CoachHistoryRow | null> {
  const res = await db.execute(sql`
    SELECT id, day::text AS day, tip_id, theme, reason, feedback, sent_at FROM coach_history
    WHERE "companyId" = ${companyId} AND "userId" = ${userId} AND day = ${day}::date LIMIT 1`)
  const r = rowsOf<HistRow>(res)[0]
  return r ? toHistory(r) : null
}

/** Conseil du jour : un seul par personne et par jour (le premier enregistré gagne). */
export async function insertDayEntry(
  companyId: number,
  userId: string,
  e: { day: string; tipId: string; theme: CoachTheme; reason: CoachReason },
): Promise<CoachHistoryRow | null> {
  await db.execute(sql`
    INSERT INTO coach_history ("companyId", "userId", day, tip_id, theme, reason)
    VALUES (${companyId}, ${userId}, ${e.day}::date, ${e.tipId}, ${e.theme}, ${e.reason})
    ON CONFLICT ("companyId", "userId", day) DO NOTHING`)
  return getDayEntry(companyId, userId, e.day)
}

/** Réponse au conseil du jour : seulement le sien, seulement aujourd'hui, une seule fois. */
export async function recordFeedback(
  companyId: number,
  userId: string,
  historyId: number,
  day: string,
  feedback: CoachFeedback,
): Promise<boolean> {
  const res = await db.execute(sql`
    UPDATE coach_history SET feedback = ${feedback}, feedback_at = now()
    WHERE id = ${historyId} AND "companyId" = ${companyId} AND "userId" = ${userId}
      AND day = ${day}::date AND feedback IS NULL
    RETURNING id`)
  return rowsOf(res).length > 0
}

/** Réserve l'envoi du jour AVANT d'envoyer : un cron rejoué n'envoie jamais deux fois. */
export async function claimSend(companyId: number, userId: string, historyId: number, channel: string): Promise<boolean> {
  const res = await db.execute(sql`
    UPDATE coach_history SET sent_at = now(), sent_channel = ${channel}
    WHERE id = ${historyId} AND "companyId" = ${companyId} AND "userId" = ${userId} AND sent_at IS NULL
    RETURNING id`)
  return rowsOf(res).length > 0
}

/** Canal réellement utilisé (repli e-mail après une notification impossible). */
export async function setSentChannel(companyId: number, userId: string, historyId: number, channel: string): Promise<void> {
  await db.execute(sql`
    UPDATE coach_history SET sent_channel = ${channel}
    WHERE id = ${historyId} AND "companyId" = ${companyId} AND "userId" = ${userId}`)
}

/* --------------------------------- Envois ---------------------------------- */

export type CoachRecipient = {
  companyId: number
  userId: string
  role: string
  email: string
  timezone: string
  hour: number
  channel: CoachChannel
  level: CoachLevel | null
  disabledThemes: CoachTheme[]
}

/**
 * Personnes qui ont CHOISI un envoi du matin, encore membres de l'entreprise,
 * entreprise active, hors site sur mesure Spirit (décision 10).
 */
export async function listSendRecipients(): Promise<CoachRecipient[]> {
  const res = await db.execute(sql`
    SELECT p."companyId", p."userId", m.role, CASE WHEN m.role IN ('OWNER', 'ADMIN') THEN coalesce(nullif(trim(s."businessEmail"), ''), u.email) ELSE u.email END AS email, c.timezone, p.send_hour, p.channel, p.level, p.disabled_themes
    FROM coach_preferences p
    JOIN companies c ON c.id = p."companyId"
    JOIN company_members m ON m."companyId" = p."companyId" AND m."userId" = p."userId"
    JOIN "user" u ON u.id = p."userId"
    LEFT JOIN settings s ON s."companyId" = p."companyId"
    WHERE p.enabled = true AND p.channel IN ('push_or_email', 'email')
      AND c.status IN ('BETA', 'ACTIVE')
      AND (c."customSiteKey" IS NULL OR c."customSiteKey" <> 'spirit-acs')
    ORDER BY p."companyId", p."userId"`)
  return rowsOf<{
    companyId: number
    userId: string
    role: string
    email: string
    timezone: string
    send_hour: number
    channel: string
    level: string | null
    disabled_themes: unknown
  }>(res).map((r) => {
    const prefs = toPreferences({ enabled: true, level: r.level, channel: r.channel, send_hour: r.send_hour, disabled_themes: r.disabled_themes })
    return {
      companyId: Number(r.companyId),
      userId: r.userId,
      role: r.role,
      email: r.email,
      timezone: r.timezone || "Europe/Paris",
      hour: prefs.hour,
      channel: prefs.channel as CoachChannel,
      level: prefs.level,
      disabledThemes: prefs.disabledThemes,
    }
  })
}

/**
 * Désinscription des envois du matin (lien de l'e-mail) : la carte reste.
 * Personne ou entreprise supprimée depuis l'envoi : rien à enregistrer (plus
 * aucun envoi possible), la désinscription est simplement confirmée.
 */
export async function stopMorningSend(companyId: number, userId: string): Promise<void> {
  await db.execute(sql`
    INSERT INTO coach_preferences ("companyId", "userId", channel)
    SELECT ${companyId}::int, ${userId}::text, 'none'
    WHERE EXISTS (SELECT 1 FROM "user" WHERE id = ${userId}::text)
      AND EXISTS (SELECT 1 FROM companies WHERE id = ${companyId}::int)
    ON CONFLICT ("companyId", "userId") DO UPDATE SET channel = 'none', updated_at = now()`)
}
