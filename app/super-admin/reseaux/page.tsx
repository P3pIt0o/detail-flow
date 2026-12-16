import { cookies } from "next/headers"
import { requireSuperAdmin } from "@/lib/admin"
import { isSocialPublishingConfigured } from "@/lib/flow/social/config"
import { openPickFor } from "@/lib/flow/social/pick"
import { ACCOUNT_MISMATCH, failureMessage, PLATFORM_SLOTS, PLATFORM_TIMEZONE, isSlot } from "@/lib/platform-social/model"
import * as store from "@/lib/platform-social/store"
import { SocialPlanner, type PlannerData } from "@/components/super-admin/social-planner"

export const dynamic = "force-dynamic"

const CONNECT_ERRORS: Record<string, string> = {
  denied: "Connexion annulée chez Instagram. Relancez-la si besoin.",
  state: "La demande de connexion a expiré. Relancez-la.",
  company: "La demande de connexion ne correspond pas à votre session. Relancez-la.",
  provider: "Instagram a refusé la connexion. Vérifiez qu'il s'agit d'un compte professionnel.",
  no_account: "Aucun compte Instagram n'est relié à cette connexion.",
  account_mismatch: ACCOUNT_MISMATCH,
  unavailable: "La connexion Instagram n'est pas configurée sur ce serveur.",
}

/** Jour civil « AAAA-MM-JJ » à Zurich. */
const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: PLATFORM_TIMEZONE }).format(d)
const format = (d: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("fr-CH", { timeZone: PLATFORM_TIMEZONE, ...options }).format(d)
/** Midi UTC : le jour ne change pas en passant à Zurich. */
const noon = (key: string, offset = 0) => new Date(Date.parse(`${key}T12:00:00Z`) + offset * 86_400_000)

/** « Semaine du 14 au 20 décembre » ; les deux mois seulement quand la semaine est à cheval. */
function weekLabel(monday: string) {
  const sunday = noon(monday, 6)
  const sameMonth = monday.slice(5, 7) === dayKey(sunday).slice(5, 7)
  const day = (d: Date, withMonth: boolean) =>
    format(d, { day: "numeric", month: withMonth ? "long" : undefined }).replace(/^1\b/, "1er")
  return `Semaine du ${day(noon(monday), !sameMonth)} au ${day(sunday, true)}`
}

export default async function SuperAdminSocialPage({
  searchParams,
}: {
  searchParams: Promise<{ semaine?: string; erreur?: string; choisir?: string }>
}) {
  const admin = await requireSuperAdmin()
  const params = await searchParams
  const now = new Date()
  const [{ available, accounts }, posts] = await Promise.all([store.listAccounts(), store.listPosts()])

  const asked = /^\d{4}-\d{2}-\d{2}$/.test(params.semaine ?? "") ? noon(params.semaine!) : now
  const base = Number.isNaN(asked.getTime()) ? now : asked
  const today = dayKey(base)
  const monday = dayKey(noon(today, -((noon(today).getUTCDay() + 6) % 7)))

  let pick: PlannerData["pick"] = null
  if (isSlot(params.choisir)) {
    const cookie = (await cookies()).get(`platform_social_pick_${params.choisir}`)?.value
    const pending = openPickFor(cookie, { companyId: 0, userId: admin.id }, now)
    if (pending) pick = { slot: params.choisir, accounts: pending.accounts }
  }

  const rows: PlannerData["posts"] = posts.map((p) => ({
    id: p.id,
    slot: p.slot,
    kind: p.kind,
    status: p.status,
    caption: p.caption.slice(0, 80),
    day: dayKey(p.scheduledAt),
    time: format(p.scheduledAt, { hour: "2-digit", minute: "2-digit" }),
    when: format(p.scheduledAt, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
    link: p.permalink,
    failure: p.status === "failed" ? failureMessage(p.lastErrorCode) : null,
    canRetry: p.status === "failed" && p.lastErrorCode !== "check_instagram",
  }))

  return (
    <SocialPlanner
      data={{
        available,
        configured: isSocialPublishingConfigured(),
        error: CONNECT_ERRORS[params.erreur ?? ""] ?? null,
        pick,
        accounts: PLATFORM_SLOTS.map((slot) => ({ slot, username: accounts.find((a) => a.slot === slot)?.username ?? null })),
        week: {
          label: weekLabel(monday),
          previous: dayKey(noon(monday, -7)),
          next: dayKey(noon(monday, 7)),
          days: Array.from({ length: 7 }, (_, i) => ({
            key: dayKey(noon(monday, i)),
            label: format(noon(monday, i), { weekday: "short", day: "numeric" }),
          })),
        },
        posts: rows,
        // Demain : le 18 h 30 proposé n'est jamais déjà passé.
        defaultDate: dayKey(noon(dayKey(now), 1)),
      }}
    />
  )
}
