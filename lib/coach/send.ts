import "server-only"

/**
 * L110 — conseil du jour côté serveur : choix (carte et envoi partagent le
 * même conseil), carte « Aujourd'hui » et passe d'envoi du matin.
 *
 * Passe (dans /api/cron/notifications, même garde NOTIFICATIONS_ENABLED) :
 *  - seulement les personnes qui ont CHOISI un envoi, encore membres ;
 *  - dans les 3 heures qui suivent l'heure choisie, heure de l'entreprise ;
 *  - envoi réservé en base AVANT l'envoi : jamais deux fois le même jour ;
 *  - notification sur LES appareils de la personne, sinon repli e-mail.
 * Chaque personne est isolée : une erreur n'arrête pas les autres.
 * Migration absente → rien n'est fait, rien n'est affiché.
 */
import { notificationsRuntimeEnabled, isValidNotificationEmail, resolvePublicBaseUrl } from "@/lib/notifications/runtime"
import { localHourInTz, todayInTz } from "@/lib/flow/automation/rules"
import { sendEmail } from "@/lib/email/send"
import { listUserRecipients, removeSubscriptionById } from "@/lib/push/store"
import { getVapidConfig, sendWebPush, type PushTarget, type VapidConfig } from "@/lib/push/web-push"
import { canUseFeature } from "@/lib/licensing/enforce"
import { isAdminRouteHidden } from "@/lib/admin/custom-site-admin-profile"
import { findCategoryByTab } from "@/lib/admin/settings-nav"
import { resolveDashboardIntent } from "@/lib/onboarding/intent"
import { relanceExpectedToday } from "@/lib/relances/run"
import { findTip, getCoachLibrary } from "./library"
import { buildCoachEmail, buildCoachPush, unsubscribeHeaders } from "./messages"
import { addDaysYmd, NO_SIGNALS, selectTip } from "./select"
import { loadPlace, loadSignals } from "./signals"
import {
  claimSend,
  coachSchemaReady,
  getDayEntry,
  getMemberRole,
  getPreferences,
  getSettingsVisibility,
  insertDayEntry,
  listHistory,
  listSendRecipients,
  setSentChannel,
  type CoachHistoryRow,
} from "./store"
import { buildCoachUnsubscribeUrl } from "./unsubscribe"
import {
  COACH_THEME_LABELS,
  DEFAULT_COACH_PREFERENCES,
  SEND_WINDOW_HOURS,
  type CoachCardView,
  type CoachPreferences,
  type CoachTip,
} from "./types"

const HISTORY_DAYS = 400
export const SPIRIT_SITE_KEY = "spirit-acs"

export type DailyTip = { entry: CoachHistoryRow | null; tip: CoachTip }

/** « Mes produits » hors formule, page ou onglet masqué : le bouton (carte et e-mail) mène aux prestations. */
async function withAllowedAction(companyId: number, tip: CoachTip): Promise<CoachTip> {
  const [path, tab] = tip.action.split("?tab=")
  const fallback = { ...tip, action: "/admin/prestations", actionLabel: "Voir mes prestations" }
  if (path === "/admin/produits") {
    return (await canUseFeature(companyId, "expense_management").catch(() => false)) ? tip : fallback
  }
  const { customSiteKey, onboardingIntent } = await getSettingsVisibility(companyId)
  if (isAdminRouteHidden(customSiteKey, path)) return fallback
  if (path !== "/admin/parametres") return tip
  const intent = resolveDashboardIntent({ persisted: onboardingIntent, customSiteKey })
  return findCategoryByTab(tab, customSiteKey, intent) ? tip : fallback
}

/**
 * Conseil du jour de la personne : celui déjà enregistré, sinon un nouveau
 * choix. `write: false` (consultation super-admin) : calculé, jamais enregistré.
 */
export async function ensureDailyTip(input: {
  companyId: number
  userId: string
  role: string
  prefs: CoachPreferences
  timezone: string
  now: Date
  write: boolean
}): Promise<DailyTip | null> {
  const { companyId, userId } = input
  const today = todayInTz(input.now, input.timezone)
  const existing = await getDayEntry(companyId, userId, today)
  if (existing) {
    // Thème coupé depuis l'enregistrement : respect immédiat, rien d'autre avant demain.
    if (input.prefs.disabledThemes.includes(existing.theme)) return null
    const tip = findTip(existing.tipId)
    return tip ? { entry: existing, tip: await withAllowedAction(companyId, tip) } : null
  }
  const isEmployee = input.role === "EMPLOYEE"
  const [history, signals, place] = await Promise.all([
    listHistory(companyId, userId, addDaysYmd(today, -HISTORY_DAYS)),
    isEmployee ? Promise.resolve({ ...NO_SIGNALS }) : loadSignals(companyId, today),
    loadPlace(companyId),
  ])
  const selection = selectTip({
    tips: getCoachLibrary(),
    today,
    level: input.prefs.level,
    disabledThemes: input.prefs.disabledThemes,
    isEmployee,
    signals,
    place,
    history,
  })
  if (!selection) return null
  if (!input.write) return { entry: null, tip: await withAllowedAction(companyId, selection.tip) }
  const entry = await insertDayEntry(companyId, userId, {
    day: today,
    tipId: selection.tip.id,
    theme: selection.tip.theme,
    reason: selection.reason,
  })
  if (!entry) return null
  return { entry, tip: await withAllowedAction(companyId, findTip(entry.tipId) ?? selection.tip) }
}

/* ------------------------------ Carte du jour ------------------------------ */

/**
 * Vue de la carte « Aujourd'hui », ou null (Spirit, migration absente, coach
 * arrêté, aucun conseil). Ne lève jamais.
 */
export async function getCoachCard(input: {
  companyId: number
  userId: string
  role: string
  timezone: string
  customSiteKey: string | null
  href: (path: string) => string
  now?: Date
}): Promise<CoachCardView | null> {
  try {
    if (input.customSiteKey === SPIRIT_SITE_KEY) return null
    if (!(await coachSchemaReady())) return null
    // Membre réel uniquement : un super-admin en consultation ne laisse aucune trace.
    const memberRole = await getMemberRole(input.companyId, input.userId)
    const canWrite = memberRole !== null
    const prefs = canWrite ? await getPreferences(input.companyId, input.userId) : { ...DEFAULT_COACH_PREFERENCES }
    if (!prefs.enabled) return null
    const daily = await ensureDailyTip({
      companyId: input.companyId,
      userId: input.userId,
      role: memberRole ?? input.role,
      prefs,
      timezone: input.timezone,
      now: input.now ?? new Date(),
      write: canWrite,
    })
    if (!daily) return null
    return {
      historyId: daily.entry?.id ?? null,
      tip: {
        id: daily.tip.id,
        title: daily.tip.title,
        lines: daily.tip.lines,
        actionLabel: daily.tip.actionLabel,
        themeLabel: COACH_THEME_LABELS[daily.tip.theme],
        href: input.href(daily.tip.action),
      },
      answered: Boolean(daily.entry?.feedback),
      askLevel: canWrite && prefs.level === null,
      canWrite: canWrite && daily.entry !== null,
      settingsHref: input.href("/admin/parametres?tab=conseils"),
      canConfigure: canWrite,
    }
  } catch (e) {
    void e
    console.error("[coach] card_error", { companyId: input.companyId })
    return null
  }
}

/* ------------------------------ Envoi du matin ----------------------------- */

export type CoachSendDeps = {
  vapid: () => VapidConfig | null
  sendPush: (target: PushTarget, payload: unknown, vapid: VapidConfig) => Promise<{ status: number }>
  sendEmail: typeof sendEmail
}

const defaultDeps: CoachSendDeps = {
  vapid: () => getVapidConfig(),
  sendPush: (target, payload, vapid) => sendWebPush(target, payload, vapid),
  sendEmail: (args) => sendEmail(args),
}

export type CoachPassResult = { ran: boolean; reason?: string; due?: number; sent?: number; capped?: boolean }

/**
 * Envois tentés au plus par passage du cron (toutes les 30 min, fenêtre de 3 h :
 * 6 passages par personne). Les personnes au-delà, non réservées, sont servies
 * au passage suivant ; le cron reste court.
 */
export const COACH_MAX_SENDS_PER_PASS = 200

/** Dans la fenêtre [heure choisie, heure choisie + 3 h) de l'entreprise. */
export function isSendTime(now: Date, timezone: string, hour: number): boolean {
  const h = localHourInTz(now, timezone)
  return h >= hour && h < hour + SEND_WINDOW_HOURS
}

export async function runCoachPass(
  now: Date,
  deps: CoachSendDeps = defaultDeps,
  opts: { maxSends?: number } = {},
): Promise<CoachPassResult> {
  if (!notificationsRuntimeEnabled()) return { ran: false, reason: "disabled" }
  if (!(await coachSchemaReady())) return { ran: false, reason: "migration_pending" }
  const maxSends = opts.maxSends ?? COACH_MAX_SENDS_PER_PASS
  const recipients = await listSendRecipients()
  let due = 0
  let sent = 0
  let attempts = 0
  let capped = false
  for (const r of recipients) {
    try {
      if (!isSendTime(now, r.timezone, r.hour)) continue
      due++
      const prefs: CoachPreferences = { enabled: true, level: r.level, channel: r.channel, hour: r.hour, disabledThemes: r.disabledThemes }
      const daily = await ensureDailyTip({ companyId: r.companyId, userId: r.userId, role: r.role, prefs, timezone: r.timezone, now, write: true })
      if (!daily?.entry || daily.entry.sentAt || daily.entry.feedback) continue
      const entry = daily.entry
      // L168 : le jour d'une relance, le conseil passe en notification seule, jamais en e-mail.
      // Seul le gérant reçoit les relances : les employés gardent leur conseil.
      const relanceDay = r.role === "OWNER" && (await relanceExpectedToday(r.companyId, now).catch(() => false))
      if (relanceDay && r.channel === "email") continue
      if (attempts >= maxSends) {
        capped = true
        break
      }
      attempts++
      if (!(await claimSend(r.companyId, r.userId, entry.id, r.channel === "email" ? "email" : "push"))) continue

      let via: "push" | "email" | null = null
      if (r.channel === "push_or_email") {
        const vapid = deps.vapid()
        const devices = vapid ? await listUserRecipients(r.companyId, r.userId) : []
        if (vapid && devices.length > 0) {
          const message = buildCoachPush(daily.tip, entry.day)
          const results = await Promise.allSettled(
            devices.map(async (d) => {
              const { status } = await deps.sendPush({ endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth }, message, vapid)
              if (status === 404 || status === 410) await removeSubscriptionById(r.companyId, d.id)
              return status >= 200 && status < 300
            }),
          )
          if (results.some((x) => x.status === "fulfilled" && x.value)) via = "push"
        }
      }
      if (!via && !relanceDay) {
        const unsubscribeUrl = buildCoachUnsubscribeUrl(r.companyId, r.userId)
        const base = resolvePublicBaseUrl()
        if (unsubscribeUrl && base && isValidNotificationEmail(r.email)) {
          const mail = buildCoachEmail(daily.tip, {
            appUrl: `${base}${daily.tip.action.startsWith("/") ? daily.tip.action : "/admin"}`,
            unsubscribeUrl,
            actionLabel: daily.tip.actionLabel,
          })
          const res = await deps.sendEmail({
            to: r.email.trim(),
            subject: mail.subject,
            html: mail.html,
            text: mail.text,
            fromName: "DetailFlow",
            headers: unsubscribeHeaders(unsubscribeUrl),
          })
          if (res.ok) via = "email"
        }
      }
      if (via === "email" && r.channel === "push_or_email") await setSentChannel(r.companyId, r.userId, entry.id, "email")
      if (!via) await setSentChannel(r.companyId, r.userId, entry.id, "failed")
      else sent++
    } catch (e) {
      void e
      console.error("[coach] send_error", { companyId: r.companyId })
    }
  }
  return capped ? { ran: true, due, sent, capped } : { ran: true, due, sent }
}
