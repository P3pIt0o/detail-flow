import "server-only"

/** L156 — « Bilan de la semaine dernière » des clients pros : vrais comptes, filtrés par `companyId`. */
import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { rowsOf } from "@/lib/flow/automation/store"
import { addDaysYmd, todayInTz } from "@/lib/flow/automation/rules"
import { getAgentPack } from "@/lib/flow/agent/pack"

/** Premier e-mail de prospection, prêt à copier (aucun envoi). */
export function outreachToCopy(input: { business: string; city: string | null }): string {
  const pack = getAgentPack()
  const pitch = pack.angles.find((a) => a.pitch)?.pitch ?? ""
  const mail = pack.outreach({ ...input, pitch, followUp: false })
  return [`Objet : ${mail.subject}`, ...mail.lines].join("\n")
}

export type LastWeek ={ messages: number; replies: number; meetings: number }

/** Lundi et lundi suivant (exclu) de la semaine précédente, au fuseau de l'entreprise. */
export function lastWeekRange(now: Date, timezone: string): { from: string; to: string } {
  const today = todayInTz(now, timezone)
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay()
  const monday = addDaysYmd(today, -((weekday + 6) % 7))
  return { from: addDaysYmd(monday, -7), to: monday }
}

/** null : rien à raconter (tout à zéro), le bloc est masqué. */
export function lastWeekSentence(w: LastWeek): string | null {
  if (w.messages + w.replies + w.meetings === 0) return null
  const n = (v: number, one: string, many: string) => `${v} ${v > 1 ? many : one}`
  return `${n(w.messages, "message envoyé", "messages envoyés")}, ${n(w.replies, "réponse", "réponses")}, ${n(w.meetings, "rendez-vous", "rendez-vous")}.`
}

const count = async (q: ReturnType<typeof sql>): Promise<number> => {
  try {
    return Number(rowsOf<{ n: number }>(await db.execute(q))[0]?.n ?? 0)
  } catch {
    return 0
  }
}

export async function loadLastWeek(companyId: number, timezone: string, now: Date = new Date()): Promise<LastWeek> {
  const { from, to } = lastWeekRange(now, timezone)
  const [messages, replies, meetings] = await Promise.all([
    count(sql`
      SELECT count(*)::int AS n FROM flow_outreach WHERE "companyId" = ${companyId} AND status = 'sent'
        AND (sent_at AT TIME ZONE 'UTC' AT TIME ZONE ${timezone})::date >= ${from}::date AND (sent_at AT TIME ZONE 'UTC' AT TIME ZONE ${timezone})::date < ${to}::date`),
    count(sql`
      SELECT count(*)::int AS n FROM flow_outreach WHERE "companyId" = ${companyId}
        AND (replied_at AT TIME ZONE 'UTC' AT TIME ZONE ${timezone})::date >= ${from}::date AND (replied_at AT TIME ZONE 'UTC' AT TIME ZONE ${timezone})::date < ${to}::date`),
    count(sql`
      SELECT count(*)::int AS n FROM leads l WHERE l."companyId" = ${companyId}
        AND (l."appointmentBookedAt" AT TIME ZONE 'UTC' AT TIME ZONE ${timezone})::date >= ${from}::date AND (l."appointmentBookedAt" AT TIME ZONE 'UTC' AT TIME ZONE ${timezone})::date < ${to}::date
        AND EXISTS (SELECT 1 FROM flow_outreach o WHERE o."companyId" = ${companyId} AND o."leadId" = l.id AND o.sent_at IS NOT NULL)`),
  ])
  return { messages, replies, meetings }
}
